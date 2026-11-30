import { createInitialRatingState } from "../packages/shared/src/initial-rating-state.mjs";
import { PublicationRequestError, PublicationConflictError } from "./publication-errors.mjs";
import { validStates } from "./rating-history-validation.mjs";
import { validateBrowserStatisticsInput } from "./snapshot-catalog.mjs";

function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** 計算値はそのまま使用し、レート状態に無関係なフィールドは公開しません。 */
export function selectStates(players) {
  return Object.fromEntries(Object.entries(players).map(([id, state]) => {
    const next = {
      rating: state.rating, deviation: state.deviation,
      volatility: state.volatility, "absence-count": state["absence-count"],
    };
    if (typeof state["last-participated-on"] === "string") {
      next["last-participated-on"] = state["last-participated-on"];
    }
    return [id, next];
  }));
}

/** 数式・計算値は検証しません。対象IDと保存形式のみを確認します。 */
export function readRatingUpdates(input, scope) {
  const updates = input?.["rating-updates"];
  const keys = scope["checkpoint-event-keys"];
  const expected = new Set(scope["recalculated-tournament-ids"]);
  const players = new Set(scope["calculation-players"].map(player => player["management-id"]));
  // 追加リビジョンが計算開始より後の選手だけを、旧計算の対象外とします。
  const addedRevisions = scope["storage-base"].playerAddedRevisions;
  const inputRevision = input?.["expected-revision"];
  const latePlayers = new Set([...players].filter(id => {
    const revision = Object.hasOwn(addedRevisions, id) ? addedRevisions[id] : 0;
    return Number.isSafeInteger(revision) && revision > inputRevision && revision <= scope.revision;
  }));
  const calculatedPlayers = new Set([...players].filter(id => !latePlayers.has(id)));
  const hasLateParticipant = scope.bundles.some(bundle =>
    bundle.tournament["participant-ids"].some(id => latePlayers.has(id)));
  if (hasLateParticipant) throw new PublicationConflictError();
  const checkpoints = input?.checkpoints;
  const ratingState = input?.["rating-state"];
  const statistics = input?.statistics;
  const hasValidShape = Array.isArray(updates) && updates.length === expected.size
    && Array.isArray(checkpoints) && checkpoints.length === keys.length
    && ratingState?.version === 1 && validStates(ratingState.players)
    && Object.keys(ratingState.players).length === calculatedPlayers.size
    && Object.keys(ratingState.players).every(id => calculatedPlayers.has(id))
    && isRecord(statistics) && Array.isArray(statistics.tournaments)
    && Array.isArray(statistics.months) && isRecord(statistics.cumulative);
  if (!hasValidShape) throw new PublicationRequestError("計算結果の保存形式が不正です。");

  const nextCheckpoints = checkpoints.map((checkpoint, index) => {
    const isValid = checkpoint?.["event-key"] === keys[index] && validStates(checkpoint.players)
      && Object.keys(checkpoint.players).every(id => calculatedPlayers.has(id));
    if (!isValid) throw new PublicationRequestError("更新対象のチェックポイントが不正です。");
    return { "event-key": keys[index], players: selectStates(checkpoint.players) };
  });
  const byId = new Map();
  const bundles = new Map(scope.bundles.map(bundle => [bundle.tournament["tournament-id"], bundle]));
  for (const update of updates) {
    const id = update?.["tournament-id"];
    const ratings = update?.["public-ratings"];
    const changes = update?.["rating-changes-by-match"];
    const bundle = bundles.get(id);
    const hasValidTarget = expected.has(id) && !byId.has(id) && !!bundle
      && Array.isArray(ratings);
    if (!hasValidTarget) throw new PublicationRequestError("レートの更新対象大会が不正です。");
    const participants = new Set(bundle.tournament["participant-ids"]);
    const matchIds = new Set(bundle.matches.map(match => match["match-id"]));
    const hasValidRatings = ratings.every(rating => participants.has(rating?.["player-id"])
      && Number.isFinite(rating.rating) && Number.isFinite(rating["rating-change"]))
      && new Set(ratings.map(rating => rating["player-id"])).size === ratings.length;
    const hasValidChanges = isRecord(changes) && Object.entries(changes).every(([matchId, values]) =>
      matchIds.has(matchId) && isRecord(values) && Object.entries(values).every(([playerId, value]) =>
        participants.has(playerId) && Number.isFinite(value)));
    // 計算の正しさではなく、参加者IDと数値フィールドの形式だけを確認します。
    const basis = update["match-rating-basis"];
    const basisFields = ["rating-before", "deviation-before", "rating-after", "contribution-deviation"];
    const hasBasis = Object.hasOwn(update, "match-rating-basis");
    const hasValidBasis = isRecord(basis)
      && Object.keys(basis).length === participants.size
      && Object.entries(basis).every(([playerId, value]) => participants.has(playerId)
        && isRecord(value) && basisFields.every(field => Number.isFinite(value[field]))
        && value["deviation-before"] > 0 && value["contribution-deviation"] > 0);
    // 旧管理画面の送信形式も移行期間中は受け付けます。新形式がある場合はそちらだけを採用します。
    const hasValidRatingData = hasBasis ? hasValidBasis : hasValidChanges;
    const hasPreparedAsset = Object.hasOwn(update, "prepared-asset");
    const isValidPreparedAsset = !hasPreparedAsset
      || (typeof update["prepared-asset"] === "string" && !!update["prepared-asset"]);
    if (!hasValidRatings || !hasValidRatingData || !isValidPreparedAsset) throw new PublicationRequestError("大会別レートの保存形式が不正です。");
    byId.set(id, {
      ...(hasPreparedAsset ? { "prepared-asset": update["prepared-asset"] } : {}),
      "public-ratings": ratings.map(rating => ({
        "player-id": rating["player-id"], rating: rating.rating, "rating-change": rating["rating-change"],
      })),
      ...(hasBasis
        ? { "match-rating-basis": Object.fromEntries(Object.entries(basis).map(([id, value]) => [id, Object.fromEntries(basisFields.map(field => [field, value[field]]))])) }
        : { "rating-changes-by-match": changes }),
    });
  }
  // 過去のチェックポイントを改変せず、最新状態にだけ追加選手の初期値を合流します。
  const mergedPlayers = selectStates(ratingState.players);
  for (const id of latePlayers) {
    Object.defineProperty(mergedPlayers, id, { value: createInitialRatingState(), enumerable: true });
  }
  return { byId, nextCheckpoints, ratingState: { ...ratingState, players: mergedPlayers }, statistics };
}

/** 通常APIでは端末生成の新形式を必須にします。旧形式にフォールバックしません。 */
export function assertBrowserCommit(input) {
  const updates = input?.["rating-updates"];
  const isValid = Array.isArray(updates) && !!updates.length
    && updates.every(update => isRecord(update?.["match-rating-basis"])
      && typeof update["prepared-asset"] === "string" && !!update["prepared-asset"]
      && !Object.hasOwn(update, "rating-changes-by-match"))
    && Array.isArray(input["statistics-input-updates"])
    && ["full-v1", "delta-v1"].includes(input["statistics-mode"]);
  if (!isValid) throw new PublicationRequestError("新管理画面で計算結果を生成し直してください。");
}

/** 統計入力の数式は実行せず、必要な大会だけが提出されていることを検証します。 */
export function readBrowserStatisticsInputs(input, scope) {
  const provided = input["statistics-input-updates"];
  if (provided === undefined) return undefined;
  if (input["expected-revision"] !== scope.revision) throw new PublicationConflictError();
  const expected = scope["storage-base"].isCompact
    ? scope.bundles.filter(bundle => bundle.tournament["tournament-id"] === scope.tournamentId)
    : scope.bundles;
  if (!Array.isArray(provided) || provided.length !== expected.length) {
    throw new PublicationRequestError("大会別統計入力の更新対象が不正です。");
  }
  const byId = new Map(provided.map(item => [item?.["tournament-id"], item]));
  if (byId.size !== expected.length || !expected.every(bundle =>
    validateBrowserStatisticsInput(byId.get(bundle.tournament["tournament-id"]), bundle))) {
    throw new PublicationRequestError("大会別統計入力が原本と一致しません。");
  }
  return byId;
}

