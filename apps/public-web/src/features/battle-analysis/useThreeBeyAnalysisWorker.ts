import { useCallback, useEffect, useRef, useState } from "react";
import type { PartsData } from "@shared/types";
import type {
  BattleAnalysisBatch,
  ThreeBeyDecks,
  ThreeBeyStrategyComparison,
} from "./types";
import type { ThreeBeyDisplayAnalysis } from "./threeBeyRowTransfer";
import type { ThreeBeyWorkerResponse } from "./threeBeyWorkerTypes";

interface ThreeBeyWorkerState {
  analysis: ThreeBeyDisplayAnalysis | null;
  basis: ThreeBeyStrategyComparison | null;
  comparison: ThreeBeyStrategyComparison | null;
  "is-calculating": boolean;
  error: string;
}

const EMPTY_STATE: ThreeBeyWorkerState = {
  analysis: null,
  basis: null,
  comparison: null,
  "is-calculating": false,
  error: "",
};

const WORKER_ERROR = "計算Workerでエラーが発生しました。構成を変更して再試行してください。";

/**
 * Workerの生成・終了と計算結果の状態を管理するReactフックです。
 * ベイの構成や集計データが変わったら古いWorkerを終了し、結果の混入を防ぎます。
 * 上位mの変更は同じWorkerに送り、キャッシュ済みの均衡を再利用します。
 */
export function useThreeBeyAnalysisWorker(
  decks: ThreeBeyDecks,
  parts: PartsData,
  batches: BattleAnalysisBatch[],
  targetPoints: number | null,
  canCalculate: boolean,
  opponentTopCount: number,
): ThreeBeyWorkerState {
  const [state, setState] = useState<ThreeBeyWorkerState>(EMPTY_STATE);
  const workerRef = useRef<Worker | null>(null);
  const basisWorkerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const stopWorker = useCallback((worker: Worker) => {
    if (workerRef.current !== worker) return;
    workerRef.current = null;
    basisWorkerRef.current = null;
    worker.terminate();
  }, []);

  useEffect(() => {
    if (!canCalculate || targetPoints === null) {
      setState(EMPTY_STATE);
      return;
    }

    let worker: Worker;
    try {
      // Viteのmodule workerはビルド時に別JSとして出力されます。
      worker = new Worker(new URL("./threeBeyAnalysis.worker.ts", import.meta.url), { type: "module" });
    } catch {
      setState({ ...EMPTY_STATE, error: WORKER_ERROR });
      return;
    }
    workerRef.current = worker;
    requestIdRef.current += 1;
    setState({ ...EMPTY_STATE, "is-calculating": true });

    worker.onmessage = (event: MessageEvent<ThreeBeyWorkerResponse>) => {
      if (workerRef.current !== worker) {
        return;
      }
      const response = event.data;
      if (response.type === "calculation-error") {
        setState({ ...EMPTY_STATE, error: response.message });
        return;
      }
      if (response.type === "calculated") {
        basisWorkerRef.current = worker;
        setState({
          analysis: response.analysis,
          basis: response.comparison,
          comparison: response.comparison,
          "is-calculating": false,
          error: "",
        });
        return;
      }
      if (response["request-id"] === requestIdRef.current) {
        setState((current) => ({
          ...current,
          comparison: response.comparison,
        }));
      }
    };

    const reportFailure = () => {
      if (workerRef.current !== worker) return;
      stopWorker(worker);
      setState({ ...EMPTY_STATE, error: WORKER_ERROR });
    };
    worker.onerror = reportFailure;

    try {
      worker.postMessage({
        type: "calculate",
        decks,
        parts,
        batches,
        "target-points": targetPoints,
      });
    } catch {
      reportFailure();
    }

    // 中断時は実行中の計算も止めます。古いWorkerの応答は採用しません。
    return () => stopWorker(worker);
  }, [batches, canCalculate, decks, parts, stopWorker, targetPoints]);

  useEffect(() => {
    const worker = workerRef.current;
    // 同じ描画で構成とmが変わっても、古い均衡を新しいWorkerの判断に使わない。
    if (!worker || worker !== basisWorkerRef.current || !state.basis) {
      return;
    }
    const maxCount = state.basis["opponent-nash-orders"].length;
    const isValidCount = Number.isInteger(opponentTopCount)
      && opponentTopCount >= 1
      && opponentTopCount <= maxCount;
    // 同じWorker内に前のm件リクエストが残っていても、応答を採用しないようにします。
    requestIdRef.current += 1;
    if (!isValidCount) {
      setState((current) => ({ ...current, comparison: null }));
      return;
    }
    if (opponentTopCount === 1) {
      setState((current) => ({ ...current, comparison: current.basis }));
      return;
    }

    try {
      worker.postMessage({
        type: "change-top-count",
        "request-id": requestIdRef.current,
        count: opponentTopCount,
      });
    } catch {
      stopWorker(worker);
      setState({ ...EMPTY_STATE, error: WORKER_ERROR });
    }
  }, [opponentTopCount, state.basis, stopWorker]);

  return state;
}


