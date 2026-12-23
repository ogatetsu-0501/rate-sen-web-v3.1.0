import { PublicFormError } from "@public/components/PublicFormError";
import { useMemo, useState } from "react";
import { createBeyAssemblyChecker } from "@core/beyAssembly";
import { canDuplicatePartAcrossBeys } from "@core/parts";
import type { BeyDefinition } from "@shared/types";
import type { ThreeBeyDecks, ThreeBeyOrderViewProps } from "./types";
import { generateThreeBeyOrders } from "./threeBeyPrediction";
import {
  isSupportedThreeBeyTarget,
  maxThreeBeyMatchCount,
  MAX_THREE_BEY_TARGET_POINTS,
  MIN_THREE_BEY_TARGET_POINTS,
  THREE_BEY_DECK_SIZE,
  THREE_BEY_MATCHUP_COUNT,
  THREE_BEY_PLAYER_SIDES,
} from "./threeBeyRules";
import { useThreeBeyAnalysisWorker } from "./useThreeBeyAnalysisWorker";
import { ThreeBeyOrderResults } from "./ThreeBeyOrderResults";

type PlayerSide = (typeof THREE_BEY_PLAYER_SIDES)[number];

function blankDecks(): ThreeBeyDecks {
  return {
    own: Array.from({ length: THREE_BEY_DECK_SIZE }, () => ({ parts: [] })),
    opponent: Array.from({ length: THREE_BEY_DECK_SIZE }, () => ({ parts: [] })),
  };
}

/**
 * 自分・相手各3ベイを構築し、分析専用サーバー記録から9つの対戦分布を収集します。
 * 各カードの6事象が揃った場合だけ、1〜4pt先取の全出し順を計算します。
 */
export function ThreeBeyOrderView({ parts, batches, userUid, targetPoints }: ThreeBeyOrderViewProps) {
  const [decks, setDecks] = useState<ThreeBeyDecks>(blankDecks);
  const [partSearch, setPartSearch] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [opponentTopCountInput, setOpponentTopCountInput] = useState("1");

  const assembly = useMemo(() => createBeyAssemblyChecker(parts.parts), [parts.parts]);
  const isDeckComplete = THREE_BEY_PLAYER_SIDES.every((side) => {
    const beys = decks[side];
    return beys.length === THREE_BEY_DECK_SIZE && beys.every((bey) => {
      return assembly.isComplete(bey);
    });
  });

  // 1〜4pt先取を計算し、2N-1試合で出し順を打ち切ります。
  const hasValidTarget = isSupportedThreeBeyTarget(targetPoints);
  const canCalculate = isDeckComplete && hasValidTarget;
  const ownOrderCount = hasValidTarget ? generateThreeBeyOrders(targetPoints).length : 0;
  const combinationCount = ownOrderCount ** THREE_BEY_PLAYER_SIDES.length;


  function candidateAvailable(side: PlayerSide, index: number, partId: string): boolean {
    const candidate = assembly.partById(partId);
    if (!candidate || !assembly.canAdd(decks[side][index], candidate)) {
      return false;
    }
    const isUsedByOtherBey = decks[side].some((bey, beyIndex) => {
      return beyIndex !== index && bey.parts.includes(partId);
    });
    return !isUsedByOtherBey || canDuplicatePartAcrossBeys(candidate);
  }

  function addPart(side: PlayerSide, index: number) {
    const field = `${side}-${index}`;
    const name = (partSearch[field] ?? "").trim();
    const candidate = parts.parts.find((part) => {
      const isNameMatched = part.name === name || part["part-id"] === name;
      return isNameMatched && candidateAvailable(side, index, part["part-id"]);
    });
    if (!candidate) {
      setError("このパーツは選択できません。候補と3ベイ内の重複を確認してください。");
      return;
    }
    setDecks((current) => ({
      ...current,
      [side]: current[side].map((bey, beyIndex) => {
        if (beyIndex !== index) {
          return bey;
        }
        return { parts: [...bey.parts, candidate["part-id"]] };
      }),
    }));
    setPartSearch((current) => ({ ...current, [field]: "" }));
    setError("");
  }

  function removePart(side: PlayerSide, index: number, partId: string) {
    setDecks((current) => ({
      ...current,
      [side]: current[side].map((bey, beyIndex) => {
        if (beyIndex !== index) {
          return bey;
        }
        return { parts: bey.parts.filter((id) => id !== partId) };
      }),
    }));
  }

  function beyText(bey: BeyDefinition): string {
    return bey.parts.map((id) => assembly.partById(id)?.name ?? id).join(" / ");
  }

  const opponentTopCount = Number(opponentTopCountInput);
  const {
    analysis,
    basis: nashBasis,
    comparison: strategyComparison,
    "is-calculating": isCalculating,
    error: calculationError,
  } = useThreeBeyAnalysisWorker(
    decks, parts, batches, targetPoints, canCalculate, opponentTopCount,
  );

  return (
    <div className="battle-analysis__three-bey-content">
      <p>自分の3ベイと相手の3ベイを設定してください。各ベイのデータは詳細対戦分析に投稿された<strong>人間対人間の記録だけ</strong>を使用します。大会データは使用しません。</p>
      <div className="battle-analysis__deck-grid">
        {THREE_BEY_PLAYER_SIDES.map((side) => (
          <section key={side} className="battle-analysis__deck">
            <h3>{side === "own" ? "自分の3ベイ（1～3）" : "相手の3ベイ（4～6）"}</h3>
            {decks[side].map((bey, index) => {
              const field = `${side}-${index}`;
              const number = index + (side === "own" ? 1 : THREE_BEY_DECK_SIZE + 1);
              const candidates = parts.parts.filter((part) => {
                return candidateAvailable(side, index, part["part-id"]);
              });
              return (
                <article className="battle-analysis__deck-item" key={field}>
                  <h4>ベイ{number}</h4>
                  <div className="battle-analysis__parts">
                    {bey.parts.map((partId) => (
                      <button
                        key={partId}
                        type="button"
                        title="押すとパーツを外します"
                        onClick={() => removePart(side, index, partId)}
                      >{assembly.partById(partId)?.name ?? partId} ×</button>
                    ))}
                    {!bey.parts.length && <small>未登録</small>}
                  </div>
                  <div className="battle-analysis__deck-search">
                    <input
                      aria-label={`ベイ${number}のパーツ名`}
                      list={`three-bey-parts-${field}`}
                      placeholder="パーツ名を検索"
                      value={partSearch[field] ?? ""}
                      onChange={(event) => setPartSearch((current) => ({
                        ...current, [field]: event.target.value,
                      }))}
                    />
                    <datalist id={`three-bey-parts-${field}`}>
                      {candidates.map((part) => (
                        <option key={part["part-id"]} value={part.name}>{part["part-id"]}</option>
                      ))}
                    </datalist>
                    <button
                      type="button"
                      disabled={!(partSearch[field] ?? "").trim()}
                      onClick={() => addPart(side, index)}
                    >追加</button>
                  </div>
                  <small>{assembly.isComplete(bey) ? "構成完成" : "構成未完成"}</small>
                </article>
              );
            })}
          </section>
        ))}
      </div>
      <PublicFormError message={error} />
      {isCalculating && (
        <p role="status" className="battle-analysis__hint">
          出し順と得点パターンを計算中です。画面操作はそのまま続けられます。
        </p>
      )}
      <PublicFormError message={calculationError} />

      {!hasValidTarget && (
        <p className="battle-analysis__hint" role="status">
          3ベイ全探索は{MIN_THREE_BEY_TARGET_POINTS}〜{MAX_THREE_BEY_TARGET_POINTS}pt先取に対応します。
          上の「先取ポイント」を範囲内に設定してください。
        </p>
      )}
      {hasValidTarget && (
        <p className="battle-analysis__hint">
          {targetPoints}pt先取は最大{maxThreeBeyMatchCount(targetPoints)}試合、
          自分と相手が各{ownOrderCount}通り、合計{combinationCount.toLocaleString("ja-JP")}通りを計算します。
        </p>
      )}
      {!isDeckComplete && <p className="battle-analysis__hint">{THREE_BEY_DECK_SIZE * THREE_BEY_PLAYER_SIDES.length}ベイすべての構成が完成すると、{THREE_BEY_MATCHUP_COUNT}通りの対戦分布を表示します。</p>}

      <ThreeBeyOrderResults
        analysis={analysis} nashBasis={nashBasis} strategyComparison={strategyComparison}
        decks={decks} beyText={beyText} ownOrderCount={ownOrderCount} combinationCount={combinationCount}
        opponentTopCount={opponentTopCount} opponentTopCountInput={opponentTopCountInput}
        setOpponentTopCountInput={setOpponentTopCountInput}
      />

      <small>
        分析者: {userUid ? "ログイン中" : "未ログイン"}。
        予測は実測された各シュートの決まり手が独立に再現すると仮定した確率モデルです。
        各試合の6つの得点結果を漏れなく評価し、どちらかが目標点に到達した枝はその時点で終了します。同じ得点状態の枝は確率を合算します。相手の出し順は等確率で選ばれると仮定した平均であり、相手が最適に選ぶことを保証するものではありません。
      </small>
    </div>
  );
}
