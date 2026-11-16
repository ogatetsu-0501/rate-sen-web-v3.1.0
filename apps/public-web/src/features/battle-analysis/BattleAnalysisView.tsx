import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BeyDefinition, PartsData } from "@shared/types";
import { canAddPartToBey } from "@core/beyAssembly";
import type { BattleAnalysisDraft, BattleAnalysisViewProps, BattleSide, FinishType, BattleAnalysisBatch } from "./types";
import {
  ANALYSIS_FEATURE_TYPES,
  BEY_FEATURE_LABELS,
  DEFAULT_TARGET_POINTS,
  FINISH_LABELS,
  calculateFinishDistribution,
  swapAnalysisSides,
  FINISH_POINTS,
  MAX_SUBMISSION_EVENTS,
  MAX_TARGET_POINTS,
  MIN_SUBMISSION_EVENTS,
  calculateFirstToNWinRate,
  compareBattleFeatures,
  getMatchingServerEvents,
  isValidBattleEvent,
  validateAnalysisBey,
} from "./battleAnalysis";
import {
  clearBattleAnalysisKeyCache,
  countUnsentBattleAnalysisSubmissions,
  loadBattleAnalysisBatches,
  readCachedBattleAnalysisBatches,
  retryBattleAnalysisLocalSubmissions,
  submitBattleAnalysisBatch,
} from "./battleAnalysisStore";
import "./battle-analysis.css";
import { ThreeBeyOrderView } from "./ThreeBeyOrderView";
import { BattleAnalysisBatchList } from "./BattleAnalysisBatchList";

const STORAGE_PREFIX = "beyrate-battle-analysis-draft-v1:";
const SIDES: BattleSide[] = ["left", "right"];
const ALL_PART_TYPES = "all-parts";
const FINISHES: FinishType[] = ["spin", "over", "burst", "extreme"];
const SIDE_LABELS: Record<BattleSide, string> = { left: "左ベイ", right: "右ベイ" };

function blankDraft(): BattleAnalysisDraft {
  return { "left-bey": { parts: [] }, "right-bey": { parts: [] }, events: [] };
}

function readDraft(uid: string): BattleAnalysisDraft {
  try {
    const saved = localStorage.getItem(STORAGE_PREFIX + uid);
    if (!saved) {
      return blankDraft();
    }
    const parsed = JSON.parse(saved) as Partial<BattleAnalysisDraft>;
    const hasBeys = Array.isArray(parsed["left-bey"]?.parts)
      && Array.isArray(parsed["right-bey"]?.parts);
    const hasValidEvents = Array.isArray(parsed.events)
      && parsed.events.length <= MAX_SUBMISSION_EVENTS
      && parsed.events.every(isValidBattleEvent);
    if (hasBeys && hasValidEvents) {
      return parsed as BattleAnalysisDraft;
    }
  } catch {
    // 破損した保存データがあっても、入力画面を利用できるようにします。
  }
  return blankDraft();
}

function beyLabel(bey: BeyDefinition, parts: PartsData): string {
  const names = new Map(parts.parts.map((part) => [part["part-id"], part.name]));
  return bey.parts.map((id) => names.get(id) ?? id).join(" / ");
}

function percentage(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

function signedDifference(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}pt`;
}

/**
 * 左右それぞれのベイを組み立て、勝った側の決まり手をタップして記録します。
 * 50件以上になるまでは端末内の下書きに保存し、送信後は専用Firestoreに追記します。
 */
export function BattleAnalysisView({ user, parts, onOpenLogin }: BattleAnalysisViewProps) {
  const [draft, setDraft] = useState<BattleAnalysisDraft>(() => readDraft(user?.uid ?? ""));
  const [categoryBySide, setCategoryBySide] = useState<Record<BattleSide, string>>({ left: ALL_PART_TYPES, right: ALL_PART_TYPES });
  const [partSearchBySide, setPartSearchBySide] = useState<Record<BattleSide, string>>({ left: "", right: "" });
  const [targetPointsInput, setTargetPointsInput] = useState(String(DEFAULT_TARGET_POINTS));
  const [showThreeBeyAnalysis, setShowThreeBeyAnalysis] = useState(false);
  const parsedTarget = Number(targetPointsInput);
  const hasValidTarget = !!targetPointsInput.trim()
    && Number.isInteger(parsedTarget)
    && parsedTarget >= 1
    && parsedTarget <= MAX_TARGET_POINTS;
  const targetPoints = hasValidTarget ? parsedTarget : null;
  const [batches, setBatches] = useState<BattleAnalysisBatch[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [unsentCount, setUnsentCount] = useState(0);
  const refreshRequestId = useRef(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) {
      setDraft(readDraft(user.uid));
    }
  }, [user?.uid]);

  useEffect(() => {
    if (user) {
      localStorage.setItem(STORAGE_PREFIX + user.uid, JSON.stringify(draft));
    }
  }, [draft, user?.uid]);

  /** 10分キャッシュを使い、手動更新時だけ有効期限を無視してR2を取得します。 */
  const refreshBattleAnalysis = useCallback(async (forceRefresh = false): Promise<void> => {
    if (!user) {
      return;
    }
    const requestId = ++refreshRequestId.current;
    setIsRefreshing(true);
    try {
      const result = await loadBattleAnalysisBatches(forceRefresh);
      if (requestId !== refreshRequestId.current) {
        return;
      }
      setBatches(result.batches);
      setCachedAt(result["cached-at"]);
      setError(result["refresh-error"] ?? "");
      setUnsentCount(await countUnsentBattleAnalysisSubmissions(user.uid));
    } catch (caughtError) {
      if (requestId === refreshRequestId.current) {
        setError(caughtError instanceof Error ? caughtError.message : "詳細対戦分析JSONを取得できませんでした。");
      }
    } finally {
      if (requestId === refreshRequestId.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [user?.uid]);

  /** 画面表示時はまず端末内のキャッシュを出し、その後に期限切れなら最新JSONを取得します。 */
  useEffect(() => {
    if (!user) {
      refreshRequestId.current += 1;
      clearBattleAnalysisKeyCache();
      setBatches([]);
      setCachedAt(null);
      setUnsentCount(0);
      setIsLoading(false);
      return;
    }
    let isActive = true;
    setIsLoading(true);
    setError("");
    void readCachedBattleAnalysisBatches()
      .then((result) => {
        if (isActive) {
          setBatches(result.batches);
          setCachedAt(result["cached-at"]);
        }
      })
      .catch(() => {
        // キャッシュが無い・破損している場合でも、次のR2取得で復旧を試みます。
      })
      .finally(() => {
        if (isActive) {
          void countUnsentBattleAnalysisSubmissions(user.uid)
            .then((count) => { if (isActive) setUnsentCount(count); })
            .catch(() => { /* 次の通信処理でエラーを表示します。 */ });
          void refreshBattleAnalysis();
        }
      });
    return () => {
      isActive = false;
      refreshRequestId.current += 1;
    };
  }, [user?.uid, refreshBattleAnalysis]);

  /** 開いたまま10分経過した場合やタブ復帰時にもキャッシュ期限を検査します。 */
  useEffect(() => {
    if (!user) {
      return;
    }
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible" && !isRefreshing) {
        void refreshBattleAnalysis();
      }
    }, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !isRefreshing) {
        void refreshBattleAnalysis();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [user?.uid, isRefreshing, refreshBattleAnalysis]);

  /** Firestoreへの送信が途中で切れた場合、同じ投稿IDで再送します。 */
  async function retryUnsentBatches(): Promise<void> {
    if (!user || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setError("");
    try {
      const uploaded = await retryBattleAnalysisLocalSubmissions(user.uid);
      setMessage(`${uploaded.length}件の投稿を再送しました。`);
      // 失敗前の投稿と同一の入力だけをクリアし、後から追加した記録は保持します。
      setDraft((current) => {
        const matchesUploaded = uploaded.some((batch) =>
          JSON.stringify({
            "left-bey": batch["left-bey"],
            "right-bey": batch["right-bey"],
            events: batch.events,
          }) === JSON.stringify(current),
        );
        return matchesUploaded ? { ...current, events: [] } : current;
      });
      setUnsentCount(await countUnsentBattleAnalysisSubmissions(user.uid));
      await refreshBattleAnalysis();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "投稿の再送に失敗しました。");
    } finally {
      setIsSubmitting(false);
    }
  }

  const categories = useMemo(
    () => parts.categories.filter((category) => category.enabled)
      .sort((left, right) => left["sort-order"] - right["sort-order"]),
    [parts.categories],
  );
  const names = useMemo(
    () => new Map(parts.parts.map((part) => [part["part-id"], part.name])),
    [parts.parts],
  );

  const isLocked = !!draft.events.length;
  const isLeftValid = validateAnalysisBey(draft["left-bey"], parts);
  const isRightValid = validateAnalysisBey(draft["right-bey"], parts);
  const canRecord = !!user && isLeftValid && isRightValid
    && draft.events.length < MAX_SUBMISSION_EVENTS && !isSubmitting;
  const canSubmit = !!user && isLeftValid && isRightValid
    && draft.events.length >= MIN_SUBMISSION_EVENTS
    && draft.events.length <= MAX_SUBMISSION_EVENTS && !isSubmitting && !unsentCount;

  const ownWinRate = useMemo(
    () => calculateFirstToNWinRate(draft.events, targetPoints ?? 0),
    [draft.events, targetPoints],
  );
  const comparisons = useMemo(
    () => compareBattleFeatures(
      draft.events, batches, draft["left-bey"], draft["right-bey"], parts, targetPoints ?? 0,
    ),
    [batches, draft, parts, targetPoints],
  );
  const finishDistribution = useMemo(() => calculateFinishDistribution(draft.events), [draft.events]);
  const serverFinishDistribution = useMemo(() => calculateFinishDistribution(
    getMatchingServerEvents(batches, draft["left-bey"], draft["right-bey"], parts, "blade-ratchet-bit"),
  ), [batches, draft, parts]);
  const serverFinishCount = serverFinishDistribution.reduce((sum, row) => sum + row.count, 0);
  const sortedHistory = useMemo(
    () => draft.events.map((event, index) => ({ event, number: index + 1 })).reverse(),
    [draft.events],
  );

  function changeCategory(side: BattleSide, categoryId: string) {
    setCategoryBySide((current) => ({ ...current, [side]: categoryId }));
    setPartSearchBySide((current) => ({ ...current, [side]: "" }));
  }

  function updatePartSearch(side: BattleSide, nextSearch: string) {
    // 大会ベイ登録と同じように、候補名からカテゴリを自動判定します。
    setPartSearchBySide((current) => ({ ...current, [side]: nextSearch }));
    const normalizedSearch = nextSearch.trim();
    const selectedPart = parts.parts.find((part) => {
      const isSearchMatch = part.name === normalizedSearch || part["part-id"] === normalizedSearch;
      return part.enabled && isSearchMatch;
    });
    if (selectedPart) {
      setCategoryBySide((current) => ({ ...current, [side]: selectedPart["type-id"] }));
    }
  }

  function addPart(side: BattleSide) {
    if (isLocked) {
      return;
    }
    const field = side === "left" ? "left-bey" : "right-bey";
    const selectedTypeId = categoryBySide[side];
    const normalizedSearch = partSearchBySide[side].trim();
    const candidates = parts.parts.filter((part) => {
      const isTypeMatched = selectedTypeId === ALL_PART_TYPES || part["type-id"] === selectedTypeId;
      return part.enabled && isTypeMatched && canAddPartToBey(draft[field], part, parts.parts);
    });
    const part = candidates.find((candidate) => {
      return candidate["part-id"] === normalizedSearch || candidate.name === normalizedSearch;
    });
    if (!part) {
      setError("候補からパーツ名を選択してください。");
      return;
    }
    const partId = part["part-id"];
    // 大会登録と共通のルールにより、異なるブレードセットや役割重複を拒否します。
    const canAddPart = canAddPartToBey(draft[field], part, parts.parts);
    if (!canAddPart) {
      setError("このパーツは現在の構成と組み合わせられません。選択済みパーツを確認してください。");
      return;
    }
    const nextBey = { parts: [...draft[field].parts, partId] };
    setDraft((current) => ({
      ...current,
      [field]: nextBey,
    }));
    setCategoryBySide((current) => ({ ...current, [side]: ALL_PART_TYPES }));
    setPartSearchBySide((current) => ({ ...current, [side]: "" }));
    setError("");
  }

  function removePart(side: BattleSide, partId: string) {
    if (isLocked) {
      return;
    }
    const field = side === "left" ? "left-bey" : "right-bey";
    setDraft((current) => ({
      ...current,
      [field]: { parts: current[field].parts.filter((id) => id !== partId) },
    }));
  }

  function swapSides() {
    // 入力済みの勝敗はベイと一緒に反転します。既に記録した勝敗を変えません。
    setDraft((current) => swapAnalysisSides(current));
    setCategoryBySide((current) => ({ left: current.right, right: current.left }));
    setPartSearchBySide((current) => ({ left: current.right, right: current.left }));
    setMessage("");
  }

  function recordResult(side: BattleSide, finish: FinishType) {
    if (!canRecord) {
      return;
    }
    setDraft((current) => ({
      ...current,
      events: [...current.events, { side, finish }],
    }));
    setMessage("");
    setError("");
  }

  function undoLastResult() {
    setDraft((current) => ({ ...current, events: current.events.slice(0, -1) }));
    setMessage("");
  }

  function clearDraft() {
    if (!window.confirm("未送信の対戦結果と選択中の2ベイをすべて削除しますか？")) {
      return;
    }
    setDraft(blankDraft());
    setMessage("");
    setError("");
  }

  async function submitResults() {
    if (!canSubmit || !user) {
      return;
    }
    // 送信前に、測定条件を満たす人間同士の実戦データであることを必ず確認します。
    const hasConfirmedHumanBattle = window.confirm(
      "【対戦データ登録時の注意】\n\n記録できるのは、人間対人間の実際の対戦結果だけです。\n1人で2つのベイを打つ「1人2回打ち」の結果は、データが歪むため登録しないでください。\n\nこの50件以上の記録がすべて人間対人間の対戦であることを確認しましたか？",
    );
    if (!hasConfirmedHumanBattle) {
      return;
    }
    setIsSubmitting(true);
    setError("");
    const batch: BattleAnalysisBatch = {
      version: 1,
      "owner-id": user.uid,
      "left-bey": draft["left-bey"],
      "right-bey": draft["right-bey"],
      events: draft.events,
      "created-at": new Date().toISOString(),
    };
    try {
      const submittedBatch = await submitBattleAnalysisBatch(batch);
      setBatches((current) => {
        const hasBatch = current.some((item) => item["batch-id"] === submittedBatch["batch-id"]);
        return hasBatch ? current : [...current, submittedBatch];
      });
      setDraft((current) => ({ ...current, events: [] }));
      setMessage(`${batch.events.length}件を送信しました。大会データには反映されません。`);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "送信に失敗しました。");
      void countUnsentBattleAnalysisSubmissions(user.uid).then(setUnsentCount).catch(() => {});
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!user) {
    return (
      <section className="page-section battle-analysis">
        <header className="page-heading"><div><p>ADVANCED BATTLE ANALYSIS</p><h1>詳細対戦分析</h1></div></header>
        <div className="data-panel battle-analysis__login">
          <p>この機能はログインユーザー専用です。大会結果とは別に検証データを記録します。</p>
          <button className="primary-button" type="button" onClick={onOpenLogin}>ログインへ</button>
        </div>
      </section>
    );
  }

  return (
    <section className="page-section battle-analysis" aria-labelledby="battle-analysis-title">
      <header className="page-heading">
        <div><p>ADVANCED BATTLE ANALYSIS</p><h1 id="battle-analysis-title">詳細対戦分析</h1></div>
        <p className="page-lead">2ベイの決まり手を記録し、Nポイント先取の予測勝率を比較します。大会戦績には加算しません。</p>
      </header>

      <div className="battle-analysis__status">
        <strong>{draft.events.length} / {MIN_SUBMISSION_EVENTS} 件</strong>
        <span>{draft.events.length >= MIN_SUBMISSION_EVENTS ? "送信できます" : `送信まであと${MIN_SUBMISSION_EVENTS - draft.events.length}件`}</span>
        {isLocked && <small>記録中はベイの構成を固定しています。</small>}
      </div>

      <div className="battle-analysis__swap">
        <button type="button" disabled={isSubmitting} onClick={swapSides}>左右のカスタムを入れ替える</button>
        <small>入力済みの決まり手も自動的に左右反転します。</small>
      </div>
      <div className="battle-analysis__sides">
        {SIDES.map((side) => {
          const field = side === "left" ? "left-bey" : "right-bey";
          const bey = draft[field];
          const candidates = parts.parts.filter((part) => {
            const isTypeMatched = categoryBySide[side] === ALL_PART_TYPES
              || part["type-id"] === categoryBySide[side];
            return part.enabled && isTypeMatched && canAddPartToBey(bey, part, parts.parts);
          });
          const dataListId = `analysis-parts-${side}`;
          return (
            <article className="data-panel battle-analysis__side" key={side}>
              <h2>{SIDE_LABELS[side]}</h2>
              <div className="battle-analysis__parts">
                {bey.parts.map((partId) => (
                  <button
                    type="button"
                    key={partId}
                    disabled={isLocked}
                    onClick={() => removePart(side, partId)}
                    title="タップするとパーツを外します"
                  >{names.get(partId) ?? partId} <span aria-hidden="true">×</span></button>
                ))}
                {!bey.parts.length && <small>パーツ未選択</small>}
              </div>
              <div className="battle-analysis__pickers">
                <label>
                  <span>種類</span>
                  <select
                    aria-label={`${SIDE_LABELS[side]}のパーツ種類`}
                    disabled={isLocked}
                    value={categoryBySide[side]}
                    onChange={(event) => changeCategory(side, event.target.value)}
                  >
                    <option value={ALL_PART_TYPES}>すべて</option>
                    {categories.map((category) => (
                      <option key={category["type-id"]} value={category["type-id"]}>{category.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>パーツ名</span>
                  <input
                    aria-label={`${SIDE_LABELS[side]}のパーツ名`}
                    disabled={isLocked}
                    list={dataListId}
                    placeholder="パーツ名を検索"
                    value={partSearchBySide[side]}
                    onChange={(event) => updatePartSearch(side, event.target.value)}
                  />
                  <datalist id={dataListId}>
                    {candidates.map((part) => (
                      <option key={part["part-id"]} value={part.name}>{part["part-id"]}</option>
                    ))}
                  </datalist>
                </label>
                <button
                  type="button"
                  className="battle-analysis__add"
                  disabled={isLocked || !partSearchBySide[side].trim()}
                  onClick={() => addPart(side)}
                >パーツを追加</button>
              </div>

              <h3>{SIDE_LABELS[side]}の勝ち方</h3>
              <div className="battle-analysis__finishes">
                {FINISHES.map((finish) => (
                  <button
                    key={finish}
                    type="button"
                    disabled={!canRecord}
                    onClick={() => recordResult(side, finish)}
                    aria-label={`${SIDE_LABELS[side]}の${FINISH_LABELS[finish]}フィニッシュ`}
                  >
                    <strong>{FINISH_LABELS[finish]}</strong>
                    <small>{FINISH_POINTS[finish]}pt</small>
                  </button>
                ))}
              </div>
            </article>
          );
        })}
      </div>
      {(!isLeftValid || !isRightValid) && (
        <p className="battle-analysis__hint">左右それぞれ、ブレード・ラチェット・ビットの役割が揃うと入力できます。一体型ブレード＋通常ビットなどの2パーツ構成にも対応します。</p>
      )}

      <section className="data-panel battle-analysis__history" aria-label="未送信の対戦履歴">
        <div className="battle-analysis__section-head">
          <h2>入力履歴 ({draft.events.length}件)</h2>
          <div>
            <button type="button" disabled={!draft.events.length || isSubmitting} onClick={undoLastResult}>最後の1件を取り消す</button>
            <button type="button" disabled={isSubmitting} onClick={clearDraft}>入力をすべて消去</button>
          </div>
        </div>
        {!draft.events.length && <p>左右の決まり手ボタンから結果を記録してください。</p>}
        {!!sortedHistory.length && (
          <ol className="battle-analysis__event-list">
            {sortedHistory.map(({ event, number }) => (
              <li key={number}>
                <span>#{number}</span>
                <strong>{SIDE_LABELS[event.side]} 勝利</strong>
                <span>{FINISH_LABELS[event.finish]} +{FINISH_POINTS[event.finish]}pt</span>
              </li>
            ))}
          </ol>
        )}
        <button
          type="button"
          className="primary-button battle-analysis__submit"
          disabled={!canSubmit}
          onClick={() => void submitResults()}
        >{isSubmitting ? "送信中…" : `${draft.events.length}件をサーバーへ送信`}</button>
        <small>50件以上で送信可能（1回最大{MAX_SUBMISSION_EVENTS}件）。送信した記録は取り消せません。</small>
        {!!message && <p role="status">{message}</p>}
        {!!error && <p className="form-error" role="alert">{error}</p>}
      </section>

      <section className="data-panel battle-analysis__finish-distribution" aria-label="フィニッシュ内訳">
        <h2>フィニッシュ内訳（全{draft.events.length}件）</h2>
        <div className="table-scroll">
          <table className="ranking-table">
            <thead><tr><th>勝った側</th><th>決まり手</th><th>件数</th><th>全体に占める割合</th></tr></thead>
            <tbody>
              {finishDistribution.map((row) => (
                <tr key={row.side + "-" + row.finish}>
                  <th scope="row">{SIDE_LABELS[row.side]}</th>
                  <td>{FINISH_LABELS[row.finish]}</td>
                  <td>{row.count}件</td>
                  <td>{row["percent-of-all"].toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>左右それぞれの4種類の決まり手を、全シュートを分母として表示します。</small>
      </section>

      <BattleAnalysisBatchList
        batches={batches}
        parts={parts}
        targetPoints={targetPoints}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        cachedAt={cachedAt}
        onRefresh={() => void refreshBattleAnalysis(true)}
      />
      {!!unsentCount && (
        <section className="data-panel" aria-label="未送信の投稿">
          <p>通信が完了していない投稿が{unsentCount}件あります。端末内に保存されています。</p>
          <button type="button" disabled={isSubmitting} onClick={() => void retryUnsentBatches()}>
            {isSubmitting ? "再送中…" : "未送信の投稿を再送"}
          </button>
        </section>
      )}

      <section className="data-panel battle-analysis__comparison">
        <div className="battle-analysis__section-head">
          <h2>Nポイント先取 勝率予測</h2>
          <label>先取ポイント
            <input
              type="number"
              min={1}
              max={MAX_TARGET_POINTS}
              value={targetPointsInput}
              onChange={(event) => setTargetPointsInput(event.target.value)}
            />
          </label>
        </div>
        {!hasValidTarget && <p className="form-error" role="alert">先取ポイントは1～{MAX_TARGET_POINTS}の整数を指定してください。</p>}
        <div className="battle-analysis__prediction">
          <div><small>{SIDE_LABELS.left}の予測勝率</small><strong>{percentage(ownWinRate)}</strong></div>
          <div><small>{SIDE_LABELS.right}の予測勝率</small><strong>{percentage(ownWinRate === null ? null : 100 - ownWinRate)}</strong></div>
        </div>
        <p>各シュートが独立に同じ確率で起こると仮定し、決まり手の得点差を考慮して計算します。標本数が少ない場合は参考値です。</p>
        <h3>同じカスタム同士のフィニッシュ内訳（サーバー全{serverFinishCount}件）</h3>
        <div className="table-scroll">
          <table className="ranking-table">
            <thead><tr><th>勝った側</th><th>決まり手</th><th>件数</th><th>割合</th></tr></thead>
            <tbody>{serverFinishDistribution.map((row) => (
              <tr key={row.side + "-" + row.finish}>
                <th scope="row">{SIDE_LABELS[row.side]}</th>
                <td>{FINISH_LABELS[row.finish]}</td><td>{row.count}件</td>
                <td>{row["percent-of-all"].toFixed(1)}%</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <h3>サーバー記録との比較（左ベイ視点）</h3>
        {isLoading && <p role="status">サーバー記録を取得しています…</p>}
        <div className="table-scroll">
          <table className="ranking-table">
            <thead><tr><th>比較条件（左右とも一致）</th><th>今回</th><th>サーバー</th><th>差</th><th>サーバー件数</th></tr></thead>
            <tbody>
              {comparisons.map((comparison) => (
                <tr key={comparison.type}>
                  <th scope="row">{BEY_FEATURE_LABELS[comparison.type]}</th>
                  <td>{percentage(comparison["local-win-rate"])}</td>
                  <td>{percentage(comparison["server-win-rate"])}</td>
                  <td>{signedDifference(comparison["difference-points"])}</td>
                  <td>{comparison["sample-count"]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>サーバー集計は、この分析機能で送信された結果だけが対象です。双方の構成が比較分類で一致した記録を使用し、左右逆の投稿は補正します。</p>
        <small>現在の選択：{beyLabel(draft["left-bey"], parts) || "未選択"} 対 {beyLabel(draft["right-bey"], parts) || "未選択"} / 比較分類{ANALYSIS_FEATURE_TYPES.length}種</small>
      </section>

      <section className="data-panel battle-analysis__three-bey-option">
        <button
          type="button"
          className="battle-analysis__option-toggle"
          aria-expanded={showThreeBeyAnalysis}
          onClick={() => setShowThreeBeyAnalysis((current) => !current)}
        >
          <span aria-hidden="true">{showThreeBeyAnalysis ? "−" : "+"}</span>
          <strong>オプション：3ベイの出し順・勝率分析</strong>
        </button>
        {showThreeBeyAnalysis && (
          <ThreeBeyOrderView
            parts={parts}
            batches={batches}
            userUid={user.uid}
            targetPoints={targetPoints}
          />
        )}
      </section>
    </section>
  );
}
