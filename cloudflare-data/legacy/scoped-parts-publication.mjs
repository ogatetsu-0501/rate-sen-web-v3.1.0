import { appendParts, MAX_ADDITIONS } from "../masters/part-additions.mjs";
export { appendParts } from "../masters/part-additions.mjs";
import { masterDraftContext, findMasterPublicationReceipt } from "./master-publication-receipt.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "./publication-api.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const PARTS_PATH = "/data/parts.json";
const INDEX_PATH = "/data/tournaments/index.json";
/** 新規IDが既存大会に現れていないことを原本から確認します。 */
async function assertUnusedPartIds(bucket, snapshotIds, newIds) {
  for (const id of snapshotIds) {
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) {
      throw new PublicationRequestError("大会原本参照が不正です。", 503);
    }
    const object = await bucket.get("preview/snapshots/" + id + ".json");
    if (!object) throw new PublicationRequestError("大会原本が不足しています。", 503);
    const { snapshot } = await object.json();
    if (!snapshot?.tournament) throw new PublicationRequestError("大会原本が不正です。", 503);
    // 未登録IDを後から有効化すると既存統計が変わるため、独立追加の対象外です。
    for (const beys of Object.values(snapshot.tournament["bey-entries"] ?? {})) {
      if (!Array.isArray(beys)) throw new PublicationRequestError("ベイ登録の形式が不正です。", 503);
      for (const bey of beys) {
        if (!Array.isArray(bey?.parts)) throw new PublicationRequestError("ベイ登録の形式が不正です。", 503);
        if (bey.parts.some(partId => newIds.has(partId))) {
          throw new PublicationRequestError("既存大会で使用されたIDの追加には統計の更新が必要です。", 409);
        }
      }
    }
  }
}

/** パーツ追加のみ確定します。大会原本・レート・統計の書き換えは行いません。 */
export async function stagePartAdditions(bucket, admin, input) {
  assertGlobalPublisher(admin);
  const expected = input?.["expected-revision"];
  const additions = input?.additions;
  const isValid = Number.isSafeInteger(expected) && expected >= 1
    && Array.isArray(additions) && !!additions.length && additions.length <= MAX_ADDITIONS;
  if (!isValid) throw new PublicationRequestError("追加パーツまたは基準公開番号が不正です。");

  const draftContext = masterDraftContext(input, "master");
  const receipt = await findMasterPublicationReceipt(bucket, admin, input, draftContext);
  if (receipt) return receipt;

  return withPublicationDomainLock(bucket, "part-add", admin.uid, expected, async lock => {
    const head = await readPublicationHead(bucket);
    if (head.revision !== expected || head.status !== "published") throw new PublicationConflictError();
    const object = await bucket.get(head.candidateKey);
    if (!object) throw new PublicationRequestError("配信済み候補が不足しています。", 503);
    const candidate = await hydrateDomainCandidate(bucket, await object.json());
    const index = JSON.parse(candidate.files[INDEX_PATH]);
    const ids = candidate["snapshot-ids"];
    const hasValidBase = candidate.revision === expected && index["publish-revision"] === expected
      && Array.isArray(index.tournaments) && Array.isArray(ids)
      && ids.length === index.tournaments.length && new Set(ids).size === ids.length;
    if (!hasValidBase) throw new PublicationRequestError("配信済み候補の形式が不正です。", 503);

    const previous = JSON.parse(candidate.files[PARTS_PATH]);
    const { categories, parts, newIds } = appendParts(previous, additions);
    await assertUnusedPartIds(bucket, ids, newIds);
    const timestamp = new Date().toISOString();
    const files = {
      ...candidate.files,
      [PARTS_PATH]: JSON.stringify({ version: 1, "updated-at": timestamp, categories, parts }),
      [INDEX_PATH]: JSON.stringify({ ...index, "publish-revision": expected + 1, "generated-at": timestamp }),
    };
    return stagePublication(bucket, expected, files, ids, {
      "calculation-players": candidate["calculation-players"],
      "rating-replay-history": candidate["rating-replay-history"],
      "updated-domains": ["parts"],
      "parts-additions-only": true,
      "publication-lock": lock,
      "scoped-publisher-uid": admin.uid,
      ...draftContext,
    });
  }, input["reservation-token"]);
}
