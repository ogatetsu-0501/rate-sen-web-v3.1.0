import { PublicFormError } from "@public/components/PublicFormError";
import { useMemo, useState } from "react";
import type { PartsData } from "@shared/types";
import type { BattleAnalysisBatch, BattleBatchLoadState } from "./types";
import {
  calculateFinishDistribution,
  calculateFirstToNWinRate,
  FINISH_LABELS,
  FINISH_POINTS,
  MAX_TARGET_POINTS,
} from "./battleAnalysis";
import { BattleFinishDistributionTable } from "./BattleFinishDistribution";
import { BattleWinRatePair } from "./BattleWinRatePair";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

const PAGE_SIZE = 12;

/** JSON・Firestoreを統合した投稿は、投稿者を問わずカードで閲覧できます。 */
interface BattleAnalysisBatchListProps {
  batches: BattleAnalysisBatch[];
  parts: PartsData;
  targetPoints: number | null;
  loadState: BattleBatchLoadState;
  onRetry: () => void;
}

/**
 * 送信済みの各50〜500件を1枚のカードとして表示します。
 * 選択したカードの記録だけで期待勝率・決まり手割合を計算します。
 */
export function BattleAnalysisBatchList({
  batches,
  parts,
  targetPoints,
  loadState,
  onRetry,
}: BattleAnalysisBatchListProps) {
  const [selectedId, setSelectedId] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // パーツIDを名称に変換し、カスタムを再入力せずに表示します。
  const partNames = useMemo(
    () => new Map(parts.parts.map((part) => [part["part-id"], part.name])),
    [parts.parts],
  );

  // 投稿者によるフィルタは行いません。新しい投稿が上に来るよう並べます。
  const entries = useMemo(
    () => batches.map((batch, index) => ({
      id: batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}:${index}`,
      batch,
      leftName: batch["left-bey"].parts.map((id) => partNames.get(id) ?? id).join(" / "),
      rightName: batch["right-bey"].parts.map((id) => partNames.get(id) ?? id).join(" / "),
    })).sort((left, right) => right.batch["created-at"].localeCompare(left.batch["created-at"])
      || left.id.localeCompare(right.id)),
    [batches, partNames],
  );

  const selectedEntry = entries.find((entry) => entry.id === selectedId);
  const selectedBatch = selectedEntry?.batch;
  const expectedLeftRate = useMemo(
    () => calculateFirstToNWinRate(selectedBatch?.events ?? [], targetPoints ?? 0),
    [selectedBatch, targetPoints],
  );
  const distribution = useMemo(
    () => calculateFinishDistribution(selectedBatch?.events ?? []),
    [selectedBatch],
  );
  const visibleEntries = entries.slice(0, visibleCount);
  const hasMore = visibleCount < entries.length;

  return (
    <section className="data-panel battle-analysis__sent-history" aria-label="登録データ一覧">
      <h2>登録データ一覧{entries.length || loadState.status === "ready" ? `（${entries.length}件）` : ""}</h2>
      <p>自分や他のユーザーが送信した対戦記録です。カードを押すと、その投稿の期待勝率とフィニッシュ割合を確認できます。</p>
      {loadState.status === "loading" && <p role="status">登録データを読み込んでいます…</p>}
      {loadState.status === "unavailable" && (
        <>
          <PublicFormError message={loadState.error} />
          <button type="button" className="secondary-button" onClick={onRetry}>登録データを再読み込み</button>
        </>
      )}
      {loadState.status === "ready" && !entries.length && <p>登録済みの対戦記録はありません。</p>}

      {/* カードは投稿単位。別の投稿の勝敗は混ぜずに表示します。 */}
      {!!visibleEntries.length && (
        <div className="battle-analysis__batch-cards" role="list">
          {visibleEntries.map((entry) => {
            const isSelected = entry.id === selectedId;
            return (
              <div role="listitem" key={entry.id}>
                <button
                  type="button"
                  className="battle-analysis__batch-card"
                  aria-label={`対戦カード：${entry.leftName} vs ${entry.rightName}`}
                  aria-expanded={isSelected}
                  aria-controls="battle-analysis-batch-detail"
                  onClick={() => setSelectedId(isSelected ? "" : entry.id)}
                >
                  <strong>{entry.leftName} <span>vs</span> {entry.rightName}</strong>
                  <small>登録日：{entry.batch["created-at"].slice(0, 10)}　記録数：{entry.batch.events.length}件</small>
                </button>
              </div>
            );
          })}
        </div>
      )}
      {hasMore && (
        <button
          type="button"
          className="battle-analysis__more"
          onClick={() => setVisibleCount((current) => current + PAGE_SIZE)}
        >さらに12件表示</button>
      )}

      {/* 詳細は選択したカードのイベントだけで集計します。 */}
      {selectedEntry && selectedBatch && (
        <article
          className="battle-analysis__batch-detail"
          id="battle-analysis-batch-detail"
          aria-label="対戦分析の詳細"
        >
          <h3>{selectedEntry.leftName} vs {selectedEntry.rightName}</h3>
          <p>登録日：{selectedBatch["created-at"].slice(0, 10)} / 記録数：{selectedBatch.events.length}件</p>

          <h4>{targetPoints ? `${targetPoints}ポイント先取の期待勝率` : "期待勝率"}</h4>
          <BattleWinRatePair leftWinRate={expectedLeftRate} />
          {!targetPoints && <small>期待勝率を表示するには、先取ポイントを1〜{MAX_TARGET_POINTS}に設定してください。</small>}

          <h4>フィニッシュ割合（全{selectedBatch.events.length}件）</h4>
          <BattleFinishDistributionTable rows={distribution} percentLabel="割合" />
          <small>割合の分母は、このカードに登録された全シュート数です。</small>

          {/* 元の50件以上も順番どおりに確認できるようにします。 */}
          <details className="battle-analysis__batch-events">
            <summary>{selectedBatch.events.length}件の対戦記録を表示</summary>
            <ol className="battle-analysis__event-list">
              {selectedBatch.events.map((event, index) => (
                <li key={index}>
                  <span>#{index + 1}</span>
                  <strong>{SIDE_LABELS[event.side]} 勝利</strong>
                  <span>{FINISH_LABELS[event.finish]} +{FINISH_POINTS[event.finish]}pt</span>
                </li>
              ))}
            </ol>
          </details>
        </article>
      )}
    </section>
  );
}
