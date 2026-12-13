import { useEffect, useMemo, useRef, useState } from "react";
import { createBeyAssemblyChecker } from "@core/beyAssembly";
import type { BattleAnalysisDraft, BattleAnalysisViewProps, BattleSide, FinishType, BattleAnalysisBatch, BattleBatchLoadState } from "./types";
import {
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
  createBattleFeatureMatcher,
  isValidBattleEvent,
  validateAnalysisBey,
} from "./battleAnalysis";
import { loadBattleAnalysisBatches, submitBattleAnalysisBatch } from "./battleAnalysisStore";
import "./battle-analysis.css";
import { ThreeBeyOrderView } from "./ThreeBeyOrderView";
import { BattleAnalysisBatchList } from "./BattleAnalysisBatchList";
import { BattleDraftHistory } from "./BattleDraftHistory";
import { BattleLocalFinishDistribution } from "./BattleFinishDistribution";
import { BattlePredictionPanel } from "./BattlePredictionPanel";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

const STORAGE_PREFIX = "beyrate-battle-analysis-draft-v1:";
const SIDES: BattleSide[] = ["left", "right"];
const ALL_PART_TYPES = "all-parts";
const FINISHES: FinishType[] = ["spin", "over", "burst", "extreme"];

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

/**
 * 左右それぞれのベイを組み立て、勝った側の決まり手をタップして記録します。
 * 50件以上になるまでは端末内の下書きに保存し、送信後は専用データストアに追記します。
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
  const confirmedDuringLoad = useRef<Map<string, BattleAnalysisBatch> | null>(null);
  const [batchLoadState, setBatchLoadState] = useState<BattleBatchLoadState>(
    () => ({ status: user ? "loading" : "ready" }),
  );
  const [batchLoadAttempt, setBatchLoadAttempt] = useState(0);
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

  useEffect(() => {
    if (!user) {
      setBatches([]);
      setBatchLoadState({ status: "ready" });
      return;
    }
    let active = true;
    const confirmed = new Map<string, BattleAnalysisBatch>();
    confirmedDuringLoad.current = confirmed;
    setBatchLoadState({ status: "loading" });
    void loadBattleAnalysisBatches()
      .then((items) => {
        if (!active) return;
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
        setBatchLoadState({ status: "ready" });
      })
      .catch((caughtError: unknown) => {
        if (active) {
          setBatchLoadState({
            status: "unavailable",
            error: caughtError instanceof Error && caughtError.message.trim()
              ? caughtError.message
              : "サーバー記録を取得できませんでした。",
          });
        }
      })
      .finally(() => {
        if (active) {
          confirmedDuringLoad.current = null;
        }
      });
    return () => {
      active = false;
      confirmedDuringLoad.current = null;
    };
  }, [user?.uid, batchLoadAttempt]);

  const categories = useMemo(
    () => parts.categories.filter((category) => category.enabled)
      .sort((left, right) => left["sort-order"] - right["sort-order"]),
    [parts.categories],
  );
  const assembly = useMemo(() => createBeyAssemblyChecker(parts.parts), [parts.parts]);

  const isLocked = !!draft.events.length;
  const { "left-bey": leftBey, "right-bey": rightBey } = draft;
  const [isLeftValid, isRightValid] = useMemo(
    () => [validateAnalysisBey(leftBey, parts), validateAnalysisBey(rightBey, parts)],
    [leftBey, rightBey, parts],
  );
  const canRecord = !!user && isLeftValid && isRightValid
    && draft.events.length < MAX_SUBMISSION_EVENTS && !isSubmitting;
  const canSubmit = !!user && isLeftValid && isRightValid
    && draft.events.length >= MIN_SUBMISSION_EVENTS
    && draft.events.length <= MAX_SUBMISSION_EVENTS && !isSubmitting;

  const ownWinRate = useMemo(
    () => calculateFirstToNWinRate(draft.events, targetPoints ?? 0),
    [draft.events, targetPoints],
  );
  const matchServerEvents = useMemo(
    () => createBattleFeatureMatcher(batches, leftBey, rightBey, parts),
    [batches, leftBey, rightBey, parts],
  );
  const comparisons = useMemo(
    () => compareBattleFeatures(ownWinRate, matchServerEvents, targetPoints ?? 0),
    [ownWinRate, matchServerEvents, targetPoints],
  );
  const finishDistribution = useMemo(() => calculateFinishDistribution(draft.events), [draft.events]);
  const serverFinishDistribution = useMemo(() => calculateFinishDistribution(
    matchServerEvents("blade-ratchet-bit"),
  ), [matchServerEvents]);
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
      return part.enabled && isTypeMatched && assembly.canAdd(draft[field], part);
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
    const canAddPart = assembly.canAdd(draft[field], part);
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
      const saved = await submitBattleAnalysisBatch(batch);
      const savedId = saved["batch-id"];
      if (savedId) confirmedDuringLoad.current?.set(savedId, saved);
      setBatches((current) => current.filter(item => item["batch-id"] !== saved["batch-id"]).concat(saved));
      setDraft((current) => ({ ...current, events: [] }));
      setMessage(`${batch.events.length}件を送信しました。大会データには反映されません。`);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "送信に失敗しました。");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!user) {
    return (
      <section className="page-section battle-analysis" aria-labelledby="guest-battle-title">
        <header className="page-heading"><div><p>ADVANCED BATTLE ANALYSIS</p><h1 id="guest-battle-title">詳細対戦分析</h1></div></header>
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
            return part.enabled && isTypeMatched && assembly.canAdd(bey, part);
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
                  >{assembly.partById(partId)?.name ?? partId} <span aria-hidden="true">×</span></button>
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

      <BattleDraftHistory
        eventCount={draft.events.length} sortedHistory={sortedHistory} canSubmit={canSubmit} isSubmitting={isSubmitting}
        message={message} error={error} undoLastResult={undoLastResult} clearDraft={clearDraft} submitResults={submitResults}
      />
      <BattleLocalFinishDistribution eventCount={draft.events.length} rows={finishDistribution} />

      <BattleAnalysisBatchList
        batches={batches}
        parts={parts}
        targetPoints={targetPoints}
        loadState={batchLoadState}
        onRetry={() => setBatchLoadAttempt((attempt) => attempt + 1)}
      />

      <BattlePredictionPanel
        leftBeyLabel={leftBey.parts.map(id => assembly.partById(id)?.name ?? id).join(" / ")}
        rightBeyLabel={rightBey.parts.map(id => assembly.partById(id)?.name ?? id).join(" / ")}
        targetPointsInput={targetPointsInput} setTargetPointsInput={setTargetPointsInput}
        hasValidTarget={hasValidTarget} ownWinRate={ownWinRate}
        serverFinishDistribution={serverFinishDistribution} comparisons={comparisons}
        serverStatus={batchLoadState.status}
        hasServerRecords={batches.length > 0}
      />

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
