export { validStates, ratingHistoryEventKeys, validateRatingHistory } from "../rating/rating-history-validation.mjs";
import { PublicationConflictError, readPublicationHead } from "./publication-store.mjs";

/** 最新の保存候補ではなく、要求された配信済みリビジョンに対応する履歴を返します。 */
export async function loadPublishedRatingHistory(bucket, revision) {
  const head = await readPublicationHead(bucket);
  const publishedRevision = head.record?.["published-revision"] ?? 0;
  if (revision !== publishedRevision || head.status === "activation-uncertain" || head.status === "publishing") {
    throw new PublicationConflictError();
  }
  // revision 0は未配信です。旧形式は通常の取得APIから返しません。
  if (!revision) throw new PublicationConflictError();
  const key = head.record?.["published-candidate-key"] ?? (head.status === "published" ? head.candidateKey : null);
  if (!key) throw new Error("配信済み候補の参照が不足しています。");
  const object = await bucket.get(key);
  if (!object) throw new Error("配信済み候補が不足しています。");
  const candidate = await object.json();
  if (candidate.revision !== revision || !candidate["rating-replay-history"]) {
    throw new Error("配信済みレート履歴が不足しています。");
  }
  return { revision, history: candidate["rating-replay-history"] };
}
