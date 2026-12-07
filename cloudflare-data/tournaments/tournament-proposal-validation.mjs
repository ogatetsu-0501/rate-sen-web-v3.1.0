import { PublicationRequestError, PublicationConflictError } from "../publication/publication-errors.mjs";
import { ratingHistoryEventKeys } from "../rating/rating-history-validation.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const OWNERSHIP_FIELDS = ["created-by-uid", "owner-uid", "manager-uids"];

/** 保存済み申請でも、使用直前に現在の所有者・共同管理者を確認します。 */
export function mergeProposal(originals, proposal, admin) {
  const source = proposal.tournament;
  const tournamentId = source?.["tournament-id"];
  if (typeof tournamentId !== "string" || !ID.test(tournamentId)) {
    throw new PublicationRequestError("大会IDが不正です。");
  }
  const original = originals.get(tournamentId)?.snapshot.tournament;
  const expectedRevision = original?.revision ?? 0;
  if (proposal["expected-tournament-revision"] !== expectedRevision || source.revision !== expectedRevision + 1) {
    throw new PublicationConflictError();
  }
  if (original) {
    const owner = original["owner-uid"] || original["created-by-uid"];
    const isOwner = !!owner && owner === admin.uid;
    const managers = original["manager-uids"];
    const isCoManager = Array.isArray(managers) && managers.includes(admin.uid);
    if (!isOwner && !isCoManager && admin.role !== "super-admin") {
      throw new PublicationRequestError("現在の大会編集権限がありません。", 403);
    }
  }
  const tournament = { ...source };
  delete tournament["public-ratings"];
  for (const field of OWNERSHIP_FIELDS) {
    delete tournament[field];
    if (original && Object.hasOwn(original, field)) tournament[field] = original[field];
  }
  if (original) {
    tournament["created-at"] = original["created-at"];
  } else {
    tournament["created-by-uid"] = admin.uid;
    tournament["owner-uid"] = admin.uid;
    tournament["manager-uids"] = [];
    tournament["created-at"] = proposal["submitted-at"];
  }
  tournament["updated-at"] = proposal["submitted-at"];

  const bundles = [];
  for (const { snapshot } of originals.values()) {
    if (snapshot.tournament["tournament-id"] === tournamentId) continue;
    bundles.push({ tournament: snapshot.tournament, matches: snapshot.matches, ...(snapshot["rating-changes-by-match"] ? { "rating-changes-by-match": snapshot["rating-changes-by-match"] } : {}), ...(snapshot["match-rating-basis"] ? { "match-rating-basis": snapshot["match-rating-basis"] } : {}) });
  }
  bundles.push({ tournament, matches: proposal.matches });
  return { tournamentId, bundles };
}

/** レート履歴と開催順から再計算が必要な最初のイベントを求めます。 */
export function calculationRange(bundles, history) {
  const keys = ratingHistoryEventKeys(bundles, history.resets);
  let start = 0;
  while (start < keys.length && keys[start] === history.checkpoints[start]?.["event-key"]) start++;
  const suffix = keys.slice(start);
  return {
    "recalculation-start-index": start,
    "recalculated-tournament-ids": suffix.map(key => JSON.parse(key))
      .filter(event => event[0] === "tournament").map(event => event[1]),
    "checkpoint-event-keys": suffix,
  };
}

