import { useMemo, useState } from "react";
import { canAddPartToBey, isCompleteBeyAssembly } from "@core/beyAssembly";
import { canDuplicatePartAcrossBeys } from "@core/parts";
import type { BeyDefinition } from "@shared/types";
import type { ThreeBeyDecks, ThreeBeyOrderViewProps } from "./types";
import {
  analyzeThreeBeyOrders,
  buildThreeBeyMatchups,
  generateThreeBeyOrders,
  isSupportedThreeBeyTarget,
  MAX_THREE_BEY_TARGET_POINTS,
} from "./threeBeyPrediction";
import { compareThreeBeyStrategies } from "./threeBeyStrategies";

const PLAYER_SIDES = ["own", "opponent"] as const;
type PlayerSide = (typeof PLAYER_SIDES)[number];
const INITIAL_RANKING_COUNT = 10;
const ROWS_PER_PAGE = 100;

function blankDecks(): ThreeBeyDecks {
  return {
    own: Array.from({ length: 3 }, () => ({ parts: [] })),
    opponent: Array.from({ length: 3 }, () => ({ parts: [] })),
  };
}

function percentage(value: number): string {
  return `${value.toFixed(1)}%`;
}

function formatOrder(order: readonly number[], offset: number): string {
  const labels = order.map((index) => String(index + offset + 1));
  const rounds: string[] = [];
  for (let start = 0; start < labels.length; start += 3) {
    rounds.push(labels.slice(start, start + 3).join("→"));
  }
  return rounds.join(" ｜ ");
}

/**
 * 自分・相手各3ベイを構築し、分析専用サーバー記録から9つの対戦分布を収集します。
 * 各カードの6事象が揃った場合だけ、1〜4pt先取の全出し順を計算します。
 */
export function ThreeBeyOrderView({ parts, batches, userUid, targetPoints }: ThreeBeyOrderViewProps) {
  const [decks, setDecks] = useState<ThreeBeyDecks>(blankDecks);
  const [partSearch, setPartSearch] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [rankingLimit, setRankingLimit] = useState(INITIAL_RANKING_COUNT);
  const [showAllCombinations, setShowAllCombinations] = useState(false);
  const [combinationPage, setCombinationPage] = useState(0);
  const [opponentTopCountInput, setOpponentTopCountInput] = useState("1");
  const [showAllNashOrders, setShowAllNashOrders] = useState(false);

  const partById = useMemo(
    () => new Map(parts.parts.map((part) => [part["part-id"], part])),
    [parts.parts],
  );
  const isDeckComplete = PLAYER_SIDES.every((side) => {
    const beys = decks[side];
    return beys.length === 3 && beys.every((bey) => {
      return isCompleteBeyAssembly(bey, parts.parts);
    });
  });

  // 1〜4pt先取を計算し、2N-1試合で出し順を打ち切ります。
  const hasValidTarget = isSupportedThreeBeyTarget(targetPoints);
  const canCalculate = isDeckComplete && hasValidTarget;
  const ownOrderCount = hasValidTarget ? generateThreeBeyOrders(targetPoints).length : 0;
  const combinationCount = ownOrderCount ** 2;
  const analysis = useMemo(() => {
    if (!canCalculate) {
      return null;
    }
    const matchups = buildThreeBeyMatchups(decks.own, decks.opponent, batches, parts);
    return analyzeThreeBeyOrders(matchups, targetPoints ?? 0);
  }, [batches, canCalculate, decks, parts, targetPoints]);

  function candidateAvailable(side: PlayerSide, index: number, partId: string): boolean {
    const candidate = partById.get(partId);
    if (!candidate || !canAddPartToBey(decks[side][index], candidate, parts.parts)) {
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
    return bey.parts.map((id) => partById.get(id)?.name ?? id).join(" / ");
  }

  // 出し順表が変わった場合だけ、双方のナッシュ均衡を求めます。
  const nashBasis = useMemo(() => {
    if (!analysis) {
      return null;
    }
    return compareThreeBeyStrategies(analysis, 1);
  }, [analysis]);

  const opponentSupportCount = nashBasis?.["opponent-nash-orders"].length ?? 0;
  const opponentTopCount = Number(opponentTopCountInput);
  const hasValidOpponentTopCount = !!opponentTopCountInput.trim()
    && Number.isInteger(opponentTopCount)
    && opponentTopCount >= 1
    && opponentTopCount <= opponentSupportCount;
  const strategyComparison = useMemo(() => {
    if (!analysis || !hasValidOpponentTopCount) {
      return null;
    }
    if (opponentTopCount === 1) {
      return nashBasis;
    }
    return compareThreeBeyStrategies(analysis, opponentTopCount);
  }, [analysis, hasValidOpponentTopCount, nashBasis, opponentTopCount]);

  const maxPage = Math.max(1, Math.ceil((analysis?.["all-rows"].length ?? 0) / ROWS_PER_PAGE));
  const shownRows = analysis?.["all-rows"].slice(
    combinationPage * ROWS_PER_PAGE, (combinationPage + 1) * ROWS_PER_PAGE,
  ) ?? [];

  return (
    <div className="battle-analysis__three-bey-content">
      <p>自分の3ベイと相手の3ベイを設定してください。各ベイのデータは詳細対戦分析に投稿された<strong>人間対人間の記録だけ</strong>を使用します。大会データは使用しません。</p>
      <div className="battle-analysis__deck-grid">
        {PLAYER_SIDES.map((side) => (
          <section key={side} className="battle-analysis__deck">
            <h3>{side === "own" ? "自分の3ベイ（1～3）" : "相手の3ベイ（4～6）"}</h3>
            {decks[side].map((bey, index) => {
              const field = `${side}-${index}`;
              const number = index + (side === "own" ? 1 : 4);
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
                      >{partById.get(partId)?.name ?? partId} ×</button>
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
                  <small>{isCompleteBeyAssembly(bey, parts.parts) ? "構成完成" : "構成未完成"}</small>
                </article>
              );
            })}
          </section>
        ))}
      </div>
      {!!error && <p className="form-error" role="alert">{error}</p>}

      {!hasValidTarget && (
        <p className="battle-analysis__hint" role="status">
          3ベイ全探索は1〜{MAX_THREE_BEY_TARGET_POINTS}pt先取に対応します。
          上の「先取ポイント」を範囲内に設定してください。
        </p>
      )}
      {hasValidTarget && (
        <p className="battle-analysis__hint">
          {targetPoints}pt先取は最大{targetPoints * 2 - 1}試合、
          自分と相手が各{ownOrderCount}通り、合計{combinationCount.toLocaleString("ja-JP")}通りを計算します。
        </p>
      )}
      {!isDeckComplete && <p className="battle-analysis__hint">6ベイすべての構成が完成すると、9通りの対戦分布を表示します。</p>}

      {!!analysis && (
        <>
          <section className="battle-analysis__matrix">
            <h3>9通りの対戦ごとの得点分布</h3>
            <p>各列は1シュートで得点する確率です。2点はオーバーとバーストの合計です。分母は該当する2ベイの投稿済みシュート数です。</p>
            <div className="table-scroll">
              <table className="ranking-table">
                <thead>
                  <tr><th>対戦</th><th>自分+1</th><th>自分+2</th><th>自分+3</th><th>相手+1</th><th>相手+2</th><th>相手+3</th><th>件数</th></tr>
                </thead>
                <tbody>
                  {analysis.matchups.map((entry) => (
                    <tr key={`${entry["own-index"]}-${entry["opponent-index"]}`}>
                      <th scope="row">
                        {entry["own-index"] + 1} vs {entry["opponent-index"] + 4}
                        <small> {beyText(decks.own[entry["own-index"]])} / {beyText(decks.opponent[entry["opponent-index"]])}</small>
                      </th>
                      {Array.from({ length: 6 }, (_, index) => (
                        <td key={index}>
                          {entry.probabilities ? percentage(entry.probabilities[index] * 100) : "—"}
                        </td>
                      ))}
                      <td>{entry["sample-count"]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!!analysis["missing-pair-count"] && (
              <p role="status" className="battle-analysis__hint">
                {analysis["missing-pair-count"]}組の実測データがありません。
                予測を捏造しないため、9組すべての投稿が揃うまで出し順勝率の計算は行いません。
              </p>
            )}
          </section>

          {!!analysis["own-rankings"].length && (
            <>
              <section className="battle-analysis__strategy-comparison">
                <h3>ナッシュ均衡・完全ランダム・最適応答の比較</h3>
                <p>
                  「最適」は、双方が相手に出し順を読まれても一方的に勝率を改善されない
                  <strong>混合戦略のナッシュ均衡</strong>です。
                  各ベイ順を何％で採用するかの確率として表示します。
                </p>

                {!!nashBasis && (
                  <>
                    <div className="battle-analysis__prediction">
                      <div>
                        <small>双方ナッシュ均衡時の自分の勝率</small>
                        <strong>{percentage(nashBasis.equilibrium["own-win-rate"])}</strong>
                      </div>
                      <div>
                        <small>ナッシュ均衡の搾取可能性（誤差）</small>
                        <strong>{nashBasis.equilibrium["exploitability-points"].toFixed(6)}pt</strong>
                      </div>
                    </div>
                    <p>
                      自分の均衡採用候補：{nashBasis["own-nash-orders"].length}通り ／
                      相手の均衡採用候補：{opponentSupportCount}通り
                    </p>
                  </>
                )}

                {!nashBasis && (
                  <p role="status">
                    均衡の数値検証に失敗したため、根拠のない最適戦略は表示しません。
                  </p>
                )}

                <label className="battle-analysis__strategy-count">
                  相手のナッシュ均衡 上位mパターン
                  <input
                    type="number"
                    min={1}
                    max={opponentSupportCount}
                    value={opponentTopCountInput}
                    onChange={(event) => setOpponentTopCountInput(event.target.value)}
                    aria-label="相手の上位パターン数"
                    disabled={!nashBasis}
                  />
                  <small>採用確率の高い順に1〜{opponentSupportCount}通り</small>
                </label>
                {!hasValidOpponentTopCount && !!nashBasis && (
                  <p className="form-error" role="alert">
                    相手の上位パターン数は1〜{opponentSupportCount}の整数で指定してください。
                  </p>
                )}

                {!!strategyComparison && (
                  <>
                    <div className="table-scroll">
                      <table className="ranking-table">
                        <thead>
                          <tr>
                            <th>比較条件</th>
                            <th>自分の出し方</th>
                            <th>相手の出し方</th>
                            <th>自分の勝率</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <th scope="row">自分：ナッシュ均衡／相手：完全ランダム</th>
                            <td>自分の均衡混合戦略</td>
                            <td>全{ownOrderCount}通りを均等抽選</td>
                            <td>{percentage(strategyComparison["own-nash-vs-random"]["own-win-rate"])}</td>
                          </tr>
                          <tr>
                            <th scope="row">自分：完全ランダム／相手：ナッシュ均衡</th>
                            <td>全{ownOrderCount}通りを均等抽選</td>
                            <td>相手の均衡混合戦略</td>
                            <td>{percentage(strategyComparison["random-vs-opponent-nash"]["own-win-rate"])}</td>
                          </tr>
                          <tr>
                            <th scope="row">自分：最適応答／相手：均衡上位{strategyComparison["own-best-response-vs-opponent-top"]["opponent-count"]}通り</th>
                            <td>{formatOrder(strategyComparison["own-best-response-vs-opponent-top"]["own-order"], 0)}</td>
                            <td>上位{strategyComparison["own-best-response-vs-opponent-top"]["opponent-count"]}通りを均衡確率の比率で選択</td>
                            <td>{percentage(strategyComparison["own-best-response-vs-opponent-top"]["own-win-rate"])}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p>
                      上位mパターンは相手の<strong>ナッシュ均衡における採用確率が高い順</strong>です。
                      そのm件の確率を再正規化し、自分の期待勝率が最大になる出し順を最適応答として求めます。
                      この最適応答は、双方のナッシュ均衡と区別して表示します。
                    </p>

                    <div className="table-scroll">
                      <table className="ranking-table">
                        <thead>
                          <tr><th>プレイヤー</th><th>均衡出し順</th><th>採用確率</th></tr>
                        </thead>
                        <tbody>
                          {strategyComparison["own-nash-orders"]
                            .slice(0, showAllNashOrders ? undefined : 10)
                            .map((entry) => (
                              <tr key={`own-${entry.order.join("-")}`}>
                                <th scope="row">自分</th>
                                <td>{formatOrder(entry.order, 0)}</td>
                                <td>{percentage(entry.probability * 100)}</td>
                              </tr>
                            ))}
                          {strategyComparison["opponent-nash-orders"]
                            .slice(0, showAllNashOrders ? undefined : 10)
                            .map((entry) => (
                              <tr key={`opponent-${entry.order.join("-")}`}>
                                <th scope="row">相手</th>
                                <td>{formatOrder(entry.order, 3)}</td>
                                <td>{percentage(entry.probability * 100)}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                    {(strategyComparison["own-nash-orders"].length > 10
                      || strategyComparison["opponent-nash-orders"].length > 10) && (
                      <button
                        type="button"
                        className="battle-analysis__more"
                        onClick={() => setShowAllNashOrders((current) => !current)}
                      >
                        {showAllNashOrders ? "均衡出し順を上位10件に戻す" : "均衡出し順をすべて表示"}
                      </button>
                    )}
                  </>
                )}
              </section>
              <section className="battle-analysis__order-results">
                <h3>相手ランダム時の自分の出し順ランキング（{ownOrderCount}通り）</h3>
                <p>
                  相手の{ownOrderCount}通りを同じ重みで平均した勝率の高い順です。ナッシュ均衡ではありません。
                  最悪・最良は相手の出し順による変動幅を表します。
                  並び順は3ベイを一度ずつ使う各巡を「｜」で区切って示します。
                </p>
                <div className="table-scroll">
                  <table className="ranking-table">
                    <thead>
                      <tr><th>順位</th><th>自分の出し順</th><th>平均勝率</th><th>最低勝率</th><th>最高勝率</th><th>最低となる相手順</th><th>最高となる相手順</th></tr>
                    </thead>
                    <tbody>
                      {analysis["own-rankings"].slice(0, rankingLimit).map((row, index) => (
                        <tr key={row["own-order"].join("-")}>
                          <td>{index + 1}</td>
                          <th scope="row">{formatOrder(row["own-order"], 0)}</th>
                          <td>{percentage(row["average-win-rate"])}</td>
                          <td>{percentage(row["worst-win-rate"])}</td>
                          <td>{percentage(row["best-win-rate"])}</td>
                          <td>{formatOrder(row["worst-opponent-order"], 3)}</td>
                          <td>{formatOrder(row["best-opponent-order"], 3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {rankingLimit < analysis["own-rankings"].length && (
                  <button
                    type="button"
                    className="battle-analysis__more"
                    onClick={() => setRankingLimit((current) => Math.min(current + 10, ownOrderCount))}
                  >さらに10通り表示（残り{ownOrderCount - rankingLimit}通り）</button>
                )}
              </section>

              <section className="battle-analysis__order-results">
                <button
                  type="button"
                  className="battle-analysis__option-toggle"
                  aria-expanded={showAllCombinations}
                  onClick={() => setShowAllCombinations((current) => !current)}
                >
                  <span aria-hidden="true">{showAllCombinations ? "−" : "+"}</span>
                  <strong>全{combinationCount.toLocaleString("ja-JP")}通りの対戦順を表示</strong>
                </button>
                {showAllCombinations && (
                  <>
                    <p>自分{ownOrderCount}通り×相手{ownOrderCount}通りを全件計算し、自分の勝率が高い順に表示します。1ページ{ROWS_PER_PAGE}通りです。</p>
                    <div className="table-scroll">
                      <table className="ranking-table">
                        <thead><tr><th>順位</th><th>自分の出し順</th><th>相手の出し順</th><th>自分の勝率</th></tr></thead>
                        <tbody>
                          {shownRows.map((row, index) => (
                            <tr key={`${row["own-order"].join("")}-${row["opponent-order"].join("")}`}>
                              <td>{combinationPage * ROWS_PER_PAGE + index + 1}</td>
                              <td>{formatOrder(row["own-order"], 0)}</td>
                              <td>{formatOrder(row["opponent-order"], 3)}</td>
                              <td>{percentage(row["own-win-rate"])}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="battle-analysis__pager">
                      <button type="button" disabled={!combinationPage} onClick={() => setCombinationPage((current) => current - 1)}>前へ</button>
                      <span>{combinationPage + 1} / {maxPage}ページ</span>
                      <button type="button" disabled={combinationPage + 1 >= maxPage} onClick={() => setCombinationPage((current) => current + 1)}>次へ</button>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}

      <small>
        分析者: {userUid ? "ログイン中" : "未ログイン"}。
        予測は実測された各シュートの決まり手が独立に再現すると仮定した確率モデルです。
        各試合の6つの得点結果を漏れなく評価し、どちらかが目標点に到達した枝はその時点で終了します。同じ得点状態の枝は確率を合算します。相手の出し順は等確率で選ばれると仮定した平均であり、相手が最適に選ぶことを保証するものではありません。
      </small>
    </div>
  );
}
