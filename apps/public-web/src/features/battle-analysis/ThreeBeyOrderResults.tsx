import { THREE_BEY_DECK_SIZE, THREE_BEY_MATCHUP_COUNT } from "./threeBeyRules";
import { PublicFormError } from "@public/components/PublicFormError";
import { formatPercentValue } from "@shared/numberDisplay";
import { useState } from "react";
import type { BeyDefinition } from "@shared/types";
import { readThreeBeyRowsPage } from "./threeBeyRowTransfer";
import type { ThreeBeyDecks } from "./types";
import type { useThreeBeyAnalysisWorker } from "./useThreeBeyAnalysisWorker";

type ThreeBeyWorkerState = ReturnType<typeof useThreeBeyAnalysisWorker>;
const RANKING_PAGE_SIZE = 10;
const NASH_PREVIEW_COUNT = 10;
const ROWS_PER_PAGE = 100;

function formatOrder(order: readonly number[], offset: number): string {
  const labels = order.map((index) => String(index + offset + 1));
  const rounds: string[] = [];
  for (let start = 0; start < labels.length; start += THREE_BEY_DECK_SIZE) {
    rounds.push(labels.slice(start, start + THREE_BEY_DECK_SIZE).join("→"));
  }
  return rounds.join(" ｜ ");
}

interface ThreeBeyOrderResultsProps {
  analysis: ThreeBeyWorkerState["analysis"];
  nashBasis: ThreeBeyWorkerState["basis"];
  strategyComparison: ThreeBeyWorkerState["comparison"];
  decks: ThreeBeyDecks;
  beyText: (bey: BeyDefinition) => string;
  ownOrderCount: number;
  combinationCount: number;
  opponentTopCount: number;
  opponentTopCountInput: string;
  setOpponentTopCountInput: (value: string) => void;
}

/** Workerの結果を勝率・順位・全組み合わせとして表示します。 */
export function ThreeBeyOrderResults({
  analysis, nashBasis, strategyComparison, decks, beyText, ownOrderCount, combinationCount,
  opponentTopCount, opponentTopCountInput, setOpponentTopCountInput,
}: ThreeBeyOrderResultsProps) {
  const [rankingLimit, setRankingLimit] = useState(RANKING_PAGE_SIZE);
  const [showAllCombinations, setShowAllCombinations] = useState(false);
  const [combinationPage, setCombinationPage] = useState(0);
  const [showAllNashOrders, setShowAllNashOrders] = useState(false);

  const opponentSupportCount = nashBasis?.["opponent-nash-orders"].length ?? 0;
  const hasValidOpponentTopCount = !!opponentTopCountInput.trim()
    && Number.isInteger(opponentTopCount)
    && opponentTopCount >= 1
    && opponentTopCount <= opponentSupportCount;

  const maxPage = Math.max(1, Math.ceil((analysis?.["all-rows"]["win-rates"].length ?? 0) / ROWS_PER_PAGE));
  const shownRows = analysis && showAllCombinations
    ? readThreeBeyRowsPage(analysis["all-rows"], combinationPage * ROWS_PER_PAGE, ROWS_PER_PAGE)
    : [];

  if (!analysis) return null;

  return (
    <>
      <section className="battle-analysis__matrix">
        <h3>{THREE_BEY_MATCHUP_COUNT}通りの対戦ごとの得点分布</h3>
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
                      {entry.probabilities ? formatPercentValue(entry.probabilities[index] * 100) : "—"}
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
                    <strong>{formatPercentValue(nashBasis.equilibrium["own-win-rate"])}</strong>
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
              <PublicFormError message={`相手の上位パターン数は1〜${opponentSupportCount}の整数で指定してください。`} />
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
                        <td>{formatPercentValue(strategyComparison["own-nash-vs-random"]["own-win-rate"])}</td>
                      </tr>
                      <tr>
                        <th scope="row">自分：完全ランダム／相手：ナッシュ均衡</th>
                        <td>全{ownOrderCount}通りを均等抽選</td>
                        <td>相手の均衡混合戦略</td>
                        <td>{formatPercentValue(strategyComparison["random-vs-opponent-nash"]["own-win-rate"])}</td>
                      </tr>
                      <tr>
                        <th scope="row">自分：最適応答／相手：均衡上位{strategyComparison["own-best-response-vs-opponent-top"]["opponent-count"]}通り</th>
                        <td>{formatOrder(strategyComparison["own-best-response-vs-opponent-top"]["own-order"], 0)}</td>
                        <td>上位{strategyComparison["own-best-response-vs-opponent-top"]["opponent-count"]}通りを均衡確率の比率で選択</td>
                        <td>{formatPercentValue(strategyComparison["own-best-response-vs-opponent-top"]["own-win-rate"])}</td>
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
                        .slice(0, showAllNashOrders ? undefined : NASH_PREVIEW_COUNT)
                        .map((entry) => (
                          <tr key={`own-${entry.order.join("-")}`}>
                            <th scope="row">自分</th>
                            <td>{formatOrder(entry.order, 0)}</td>
                            <td>{formatPercentValue(entry.probability * 100)}</td>
                          </tr>
                        ))}
                      {strategyComparison["opponent-nash-orders"]
                        .slice(0, showAllNashOrders ? undefined : NASH_PREVIEW_COUNT)
                        .map((entry) => (
                          <tr key={`opponent-${entry.order.join("-")}`}>
                            <th scope="row">相手</th>
                            <td>{formatOrder(entry.order, 3)}</td>
                            <td>{formatPercentValue(entry.probability * 100)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {(strategyComparison["own-nash-orders"].length > NASH_PREVIEW_COUNT
                  || strategyComparison["opponent-nash-orders"].length > NASH_PREVIEW_COUNT) && (
                  <button
                    type="button"
                    className="battle-analysis__more"
                    onClick={() => setShowAllNashOrders((current) => !current)}
                  >
                    {showAllNashOrders ? `均衡出し順を上位${NASH_PREVIEW_COUNT}件に戻す` : "均衡出し順をすべて表示"}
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
                      <td>{formatPercentValue(row["average-win-rate"])}</td>
                      <td>{formatPercentValue(row["worst-win-rate"])}</td>
                      <td>{formatPercentValue(row["best-win-rate"])}</td>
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
                onClick={() => setRankingLimit((current) => Math.min(current + RANKING_PAGE_SIZE, ownOrderCount))}
              >さらに{RANKING_PAGE_SIZE}通り表示（残り{ownOrderCount - rankingLimit}通り）</button>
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
                          <td>{formatPercentValue(row["own-win-rate"])}</td>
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
  );
}

