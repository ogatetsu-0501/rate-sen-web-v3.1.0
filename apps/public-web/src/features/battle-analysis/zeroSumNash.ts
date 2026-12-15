import type { ZeroSumNashEquilibrium } from "./types";

const SIMPLEX_TOLERANCE = 1e-10;
const MAX_SIMPLEX_PIVOTS = 50_000;
const MAX_NASH_GAP_POINTS = 1e-5;
const PAYOFF_SCALE = 100;
const POSITIVE_PAYOFF_OFFSET = 1;

function chooseLeavingPackingRow(
  tableau: readonly Float64Array[],
  basis: readonly number[],
  enteringColumn: number,
  rightColumn: number,
): number {
  // 比率テストで基底から出す行を決定します。
  let leavingRow = -1;
  let smallestRatio = Infinity;
  for (let row = 0; row < basis.length; row += 1) {
    const coefficient = tableau[row][enteringColumn];
    if (coefficient <= SIMPLEX_TOLERANCE) {
      continue;
    }
    const ratio = tableau[row][rightColumn] / coefficient;
    const isSmallerRatio = ratio < smallestRatio - SIMPLEX_TOLERANCE;
    const isSameRatio = Math.abs(ratio - smallestRatio) <= SIMPLEX_TOLERANCE;
    const hasLowerBasis = leavingRow < 0 || basis[row] < basis[leavingRow];
    if (isSmallerRatio || (isSameRatio && hasLowerBasis)) {
      leavingRow = row;
      smallestRatio = ratio;
    }
  }
  return leavingRow;
}

function applyPackingPivot(
  tableau: readonly Float64Array[],
  leavingRow: number,
  enteringColumn: number,
  rightColumn: number,
): void {
  // ピボット行を1に正規化して、ほかの行から入る変数を消去します。
  const pivotRow = tableau[leavingRow];
  const pivot = pivotRow[enteringColumn];
  for (let column = 0; column <= rightColumn; column += 1) {
    pivotRow[column] /= pivot;
  }
  for (let row = 0; row < tableau.length; row += 1) {
    if (row === leavingRow) {
      continue;
    }
    const targetRow = tableau[row];
    const factor = targetRow[enteringColumn];
    if (Math.abs(factor) <= SIMPLEX_TOLERANCE) {
      continue;
    }
    for (let column = 0; column <= rightColumn; column += 1) {
      targetRow[column] -= factor * pivotRow[column];
    }
  }
}

/**
 * 正の係数からなる線形計画
 *   maximize Σx[j]
 *   subject to Σcoefficients[i][j] * x[j] <= 1, x[j] >= 0
 * をスラック変数付き単体法で解きます。
 *
 * 最初の基底は全スラック変数なので実行可能です。
 * 入る変数は小さい列番号、同率で出る変数も小さい基底番号を優先し、
 * 退化した問題での無限巡回を避けます（Blandの規則）。
 */
function solvePositivePacking(coefficients: readonly (readonly number[])[]): number[] | null {
  const constraintCount = coefficients.length;
  const variableCount = coefficients[0]?.length ?? 0;
  if (!constraintCount || !variableCount) {
    return null;
  }

  const rightColumn = variableCount + constraintCount;
  const objectiveRow = constraintCount;
  const tableau = Array.from(
    { length: constraintCount + 1 },
    () => new Float64Array(rightColumn + 1),
  );
  const basis = Array.from(
    { length: constraintCount },
    (_, index) => variableCount + index,
  );

  // Ax + Is = 1 を初期化し、目的関数行には -Σx を配置します。
  for (let row = 0; row < constraintCount; row += 1) {
    if (coefficients[row].length !== variableCount) {
      return null;
    }
    for (let column = 0; column < variableCount; column += 1) {
      const value = coefficients[row][column];
      if (!Number.isFinite(value) || value <= 0) {
        return null;
      }
      tableau[row][column] = value;
    }
    tableau[row][variableCount + row] = 1;
    tableau[row][rightColumn] = 1;
  }
  for (let column = 0; column < variableCount; column += 1) {
    tableau[objectiveRow][column] = -1;
  }

  let isOptimal = false;
  for (let iteration = 0; iteration < MAX_SIMPLEX_PIVOTS; iteration += 1) {
    // 負の被約費用を持つ最初の列を基底へ入れます。
    let enteringColumn = -1;
    for (let column = 0; column < rightColumn; column += 1) {
      if (tableau[objectiveRow][column] < -SIMPLEX_TOLERANCE) {
        enteringColumn = column;
        break;
      }
    }
    if (enteringColumn < 0) {
      isOptimal = true;
      break;
    }

    const leavingRow = chooseLeavingPackingRow(tableau, basis, enteringColumn, rightColumn);
    if (leavingRow < 0) {
      return null;
    }

    applyPackingPivot(tableau, leavingRow, enteringColumn, rightColumn);
    basis[leavingRow] = enteringColumn;
  }

  // 数値的に解が確定しない場合、均衡を推測して表示しません。
  if (!isOptimal) {
    return null;
  }
  const solution = Array<number>(variableCount).fill(0);
  for (let row = 0; row < constraintCount; row += 1) {
    const variable = basis[row];
    if (variable < variableCount) {
      solution[variable] = Math.max(0, tableau[row][rightColumn]);
    }
  }
  const total = solution.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return null;
  }
  return solution.map((value) => value / total);
}

/**
 * 自分の勝率を利得とする二人ゼロサムゲームの混合ナッシュ均衡を解きます。
 * 相手の確率は (A+1)q <= v を、自分の確率は (101-A)^T p <= u を
 * それぞれ正の係数による線形計画に変換して求めます。
 * 直接利得を検算し、双方の最善応答との差が許容範囲内でなければ結果を返しません。
 */
export function solveZeroSumNash(
  payoffMatrix: readonly (readonly number[])[],
): ZeroSumNashEquilibrium | null {
  const ownCount = payoffMatrix.length;
  const opponentCount = payoffMatrix[0]?.length ?? 0;
  const isRectangular = !!opponentCount && payoffMatrix.every((row) => {
    return row.length === opponentCount && row.every((value) => {
      return Number.isFinite(value) && value >= 0 && value <= PAYOFF_SCALE;
    });
  });
  if (!ownCount || !isRectangular) {
    return null;
  }

  // 相手側の線形計画。相手の選択確率qは自分の勝率を最小化します。
  const opponentCoefficients = payoffMatrix.map((row) => {
    return row.map((payoff) => (payoff + POSITIVE_PAYOFF_OFFSET) / PAYOFF_SCALE);
  });
  const opponentProbabilities = solvePositivePacking(opponentCoefficients);

  // 自分側の線形計画。補集合の利得を使い、自分の選択確率pを求めます。
  const ownCoefficients = Array.from({ length: opponentCount }, (_, column) => {
    return Array.from({ length: ownCount }, (_, row) => {
      return (PAYOFF_SCALE - payoffMatrix[row][column] + POSITIVE_PAYOFF_OFFSET) / PAYOFF_SCALE;
    });
  });
  const ownProbabilities = solvePositivePacking(ownCoefficients);
  const solved = opponentProbabilities && ownProbabilities
    ? verifyEquilibrium(payoffMatrix, ownProbabilities, opponentProbabilities)
    : null;
  if (solved) return solved;

  // 単体法で精度を満たす解が得られなくても、均等戦略そのものが同じ精度基準を満たせば表示できます。
  const uniform = (count: number) => Array<number>(count).fill(1 / count);
  return verifyEquilibrium(payoffMatrix, uniform(ownCount), uniform(opponentCount));
}

function verifyEquilibrium(
  payoffMatrix: readonly (readonly number[])[],
  ownProbabilities: number[],
  opponentProbabilities: number[],
): ZeroSumNashEquilibrium | null {
  const opponentCount = opponentProbabilities.length;
  // 自分・相手がそれぞれ単独で方針を変更した場合の改善余地を検証します。
  const ownAgainstEachOpponent = Array.from({ length: opponentCount }, (_, column) => {
    return payoffMatrix.reduce((sum, row, ownIndex) => {
      return sum + ownProbabilities[ownIndex] * row[column];
    }, 0);
  });
  const eachOwnAgainstOpponent = payoffMatrix.map((row) => {
    return row.reduce((sum, payoff, opponentIndex) => {
      return sum + payoff * opponentProbabilities[opponentIndex];
    }, 0);
  });
  const ownGuaranteedRate = Math.min(...ownAgainstEachOpponent);
  const opponentGuaranteedRate = Math.max(...eachOwnAgainstOpponent);
  const exploitabilityPoints = Math.max(0, opponentGuaranteedRate - ownGuaranteedRate);
  const hasValidEquilibrium = Number.isFinite(exploitabilityPoints)
    && exploitabilityPoints <= MAX_NASH_GAP_POINTS;
  if (!hasValidEquilibrium) {
    return null;
  }

  const ownWinRate = eachOwnAgainstOpponent.reduce((sum, payoff, ownIndex) => {
    return sum + payoff * ownProbabilities[ownIndex];
  }, 0);
  return {
    "own-probabilities": ownProbabilities,
    "opponent-probabilities": opponentProbabilities,
    "own-win-rate": ownWinRate,
    "exploitability-points": exploitabilityPoints,
  };
}

