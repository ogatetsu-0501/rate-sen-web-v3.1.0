import { useEffect, useRef, useState } from "react";
import { loadBattleAnalysisBatches } from "./battleAnalysisStore";
import type { BattleAnalysisBatch, BattleBatchLoadState } from "./types";

/** 一覧の取得、再試行、取得中に送信した記録の整合だけを管理する。 */
export function useBattleAnalysisBatches(userUid: string | undefined) {
  const [batches, setBatches] = useState<BattleAnalysisBatch[]>([]);
  const confirmedDuringLoad = useRef<Map<string, BattleAnalysisBatch> | null>(null);
  const [batchLoadState, setBatchLoadState] = useState<BattleBatchLoadState>(
    () => ({ status: userUid !== undefined ? "loading" : "ready" }),
  );
  const [batchLoadAttempt, setBatchLoadAttempt] = useState(0);

  useEffect(() => {
    if (userUid === undefined) {
      setBatches([]);
      setBatchLoadState({ status: "ready" });
      return;
    }
    let isActive = true;
    const confirmed = new Map<string, BattleAnalysisBatch>();
    confirmedDuringLoad.current = confirmed;
    setBatchLoadState({ status: "loading" });
    let hasUnreadableArchiveRows: true | undefined;
    void loadBattleAnalysisBatches(() => { hasUnreadableArchiveRows = true; })
      .then((items) => {
        if (!isActive) return;
        // 読み込み開始後に成功した投稿は、遅れて届いた一覧で消さない。
        if (!confirmed.size) {
          setBatches(items);
        } else {
          const loadedIds = new Set(items.map(item => item["batch-id"]));
          const merged = [...items];
          for (const [id, item] of confirmed) {
            if (!loadedIds.has(id)) merged.push(item);
          }
          setBatches(merged);
        }
        setBatchLoadState({ status: "ready", ...(hasUnreadableArchiveRows ? { hasUnreadableArchiveRows } : {}) });
      })
      .catch((caughtError: unknown) => {
        if (isActive) {
          setBatchLoadState({
            status: "unavailable",
            error: caughtError instanceof Error && caughtError.message.trim()
              ? caughtError.message
              : "サーバー記録を取得できませんでした。",
          });
        }
      })
      .finally(() => {
        if (isActive) {
          confirmedDuringLoad.current = null;
        }
      });
    return () => {
      isActive = false;
      confirmedDuringLoad.current = null;
    };
  }, [userUid, batchLoadAttempt]);

  function rememberSubmittedBatch(saved: BattleAnalysisBatch): void {
    const savedId = saved["batch-id"];
    if (savedId) confirmedDuringLoad.current?.set(savedId, saved);
    setBatches(current => current.filter(item => item["batch-id"] !== savedId).concat(saved));
  }

  return {
    batches,
    loadState: batchLoadState,
    rememberSubmittedBatch,
    retryLoad: () => setBatchLoadAttempt(attempt => attempt + 1),
  };
}
