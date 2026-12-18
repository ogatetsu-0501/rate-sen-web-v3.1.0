import { MAX_SUBMISSION_EVENTS, MIN_SUBMISSION_EVENTS } from "@shared/battle-analysis-count.mjs";
import { PAGE_LABELS } from "@public/constants";
import { useEffect, useMemo, useState } from "react";
import { createBeyAssemblyChecker } from "@core/beyAssembly";
import type { BattleAnalysisDraft, BattleAnalysisViewProps, BattleSide, FinishType } from "./types";
import {
  DEFAULT_TARGET_POINTS,
  calculateFinishDistribution,
  swapAnalysisSides,
  MAX_TARGET_POINTS,
  calculateFirstToNWinRate,
  compareBattleFeatures,
  createBattleFeatureMatcher,
  isValidBattleEvent,
  validateAnalysisBey,
} from "./battleAnalysis";
import { useBattleAnalysisSubmission } from "./useBattleAnalysisSubmission";
import { useBattleAnalysisBatches } from "./useBattleAnalysisBatches";
import "./battle-analysis.css";
import { ThreeBeyOrderView } from "./ThreeBeyOrderView";
import { BattleAnalysisBatchList } from "./BattleAnalysisBatchList";
import { BattleDraftHistory } from "./BattleDraftHistory";
import { BattleLocalFinishDistribution } from "./BattleFinishDistribution";
import { BattlePredictionPanel } from "./BattlePredictionPanel";
import { BattleSideEditor } from "./BattleSideEditor";
import { ALL_PART_TYPES, compatibleBattlePartOptions } from "./battleAnalysisPartOptions";
import { SIDE_LABELS } from "./battleAnalysisDisplay";

const STORAGE_PREFIX = "beyrate-battle-analysis-draft-v1:";
const SIDES: BattleSide[] = ["left", "right"];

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
export function BattleAnalysisView(props: BattleAnalysisViewProps) {
  // 所有者の切替と画面状態の初期化を同じ描画で行い、古い入力や送信結果を移しません。
  return <BattleAnalysisWorkspace key={props.user?.uid ?? "guest"} {...props} />;
}

function BattleAnalysisWorkspace({ user, parts, onOpenLogin }: BattleAnalysisViewProps) {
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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) {
      localStorage.setItem(STORAGE_PREFIX + user.uid, JSON.stringify(draft));
    }
  }, [draft, user?.uid]);

  const { batches, loadState, retryLoad, rememberSubmittedBatch } = useBattleAnalysisBatches(user?.uid);
  const { isSubmitting, submit } = useBattleAnalysisSubmission((saved, eventCount) => {
    rememberSubmittedBatch(saved);
    setDraft((current) => ({ ...current, events: [] }));
    setMessage(`${eventCount}件を送信しました。大会データには反映されません。`);
  }, setError);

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
    const candidates = compatibleBattlePartOptions(
      parts.parts, selectedTypeId, part => assembly.canAdd(draft[field], part),
    );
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
    setDraft(swapAnalysisSides);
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
      `【対戦データ登録時の注意】\n\n記録できるのは、人間対人間の実際の対戦結果だけです。\n1人で2つのベイを打つ「1人2回打ち」の結果は、データが歪むため登録しないでください。\n\nこの${MIN_SUBMISSION_EVENTS}件以上の記録がすべて人間対人間の対戦であることを確認しましたか？`,
    );
    if (!hasConfirmedHumanBattle) {
      return;
    }
    await submit(user.uid, draft);
  }

  if (!user) {
    return (
      <section className="page-section battle-analysis" aria-labelledby="guest-battle-title">
        <header className="page-heading"><div><p>ADVANCED BATTLE ANALYSIS</p><h1 id="guest-battle-title">{PAGE_LABELS["battle-analysis"]}</h1></div></header>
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
        <div><p>ADVANCED BATTLE ANALYSIS</p><h1 id="battle-analysis-title">{PAGE_LABELS["battle-analysis"]}</h1></div>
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
          const candidates = compatibleBattlePartOptions(
            parts.parts, categoryBySide[side], part => assembly.canAdd(bey, part),
          );
          const dataListId = `analysis-parts-${side}`;
          return <BattleSideEditor
            key={side}
            label={SIDE_LABELS[side]}
            dataListId={dataListId}
            selectedParts={bey.parts.map(id => ({ id, name: assembly.partById(id)?.name ?? id }))}
            candidates={candidates}
            categories={categories}
            categoryId={categoryBySide[side]}
            partSearch={partSearchBySide[side]}
            isLocked={isLocked}
            canRecord={canRecord}
            onRemovePart={partId => removePart(side, partId)}
            onChangeCategory={categoryId => changeCategory(side, categoryId)}
            onSearch={nextSearch => updatePartSearch(side, nextSearch)}
            onAddPart={() => addPart(side)}
            onRecordResult={finish => recordResult(side, finish)}
          />;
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
        loadState={loadState}
        onRetry={retryLoad}
      />

      <BattlePredictionPanel
        leftBeyLabel={leftBey.parts.map(id => assembly.partById(id)?.name ?? id).join(" / ")}
        rightBeyLabel={rightBey.parts.map(id => assembly.partById(id)?.name ?? id).join(" / ")}
        targetPointsInput={targetPointsInput} setTargetPointsInput={setTargetPointsInput}
        hasValidTarget={hasValidTarget} ownWinRate={ownWinRate}
        serverFinishDistribution={serverFinishDistribution} comparisons={comparisons}
        serverStatus={loadState.status}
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
