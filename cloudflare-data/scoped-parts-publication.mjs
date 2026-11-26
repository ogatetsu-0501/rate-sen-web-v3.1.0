import { masterDraftContext, findMasterPublicationReceipt } from "./master-publication-receipt.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "./publication-api.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const PARTS_PATH = "/data/parts.json";
const INDEX_PATH = "/data/tournaments/index.json";
const TYPE_ID = /^[a-zA-Z0-9_-]{1,32}$/;
const NAME_ID = /^\d{4,10}$/;
const MAX_ADDITIONS = 100;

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

/** 既存種類への追加だけを受け付けます。IDは現在の採番状態からサーバーで確定します。 */
export function appendParts(previous, additions) {
  if (!Array.isArray(additions) || !additions.length || additions.length > MAX_ADDITIONS) {
    throw new PublicationRequestError("追加パーツが不正です。");
  }
  if (!Array.isArray(previous?.categories) || !Array.isArray(previous?.parts)) {
    throw new PublicationRequestError("確定パーツマスターが不正です。", 503);
  }
  const categories = new Map(previous.categories.map(category => [category["type-id"], { ...category }]));
  const parts = previous.parts.slice();
  const ids = new Set(parts.map(part => part["part-id"]));
  const names = new Set(parts.map(part => JSON.stringify([part["type-id"], part.name])));
  const newIds = new Set();
  for (const addition of additions) {
    const typeId = addition?.["type-id"];
    const name = typeof addition?.name === "string" ? addition.name.trim() : "";
    const hasFields = !!addition && typeof addition === "object" && !Array.isArray(addition)
      && Object.keys(addition).length === 2 && Object.hasOwn(addition, "type-id") && Object.hasOwn(addition, "name");
    const category = categories.get(typeId);
    const nameKey = JSON.stringify([typeId, name]);
    const isValid = hasFields && typeof typeId === "string" && TYPE_ID.test(typeId)
      && !!category && !!name && name.length <= 200 && !names.has(nameKey);
    if (!isValid) throw new PublicationRequestError("既存種類または新規パーツ名を確認してください。");

    // 削除済みIDを再利用しないよう、採番カウンターと既存最大値の両方を使用します。
    const largest = parts.filter(part => part["type-id"] === typeId).reduce((max, part) => {
      const number = Number(part["part-name-id"]);
      if (!NAME_ID.test(part["part-name-id"]) || !Number.isSafeInteger(number)) {
        throw new PublicationRequestError("確定パーツIDが不正です。", 503);
      }
      return Math.max(max, number);
    }, 0);
    const counter = category["next-part-number"] ?? 1;
    const next = Math.max(counter, largest + 1);
    if (!Number.isSafeInteger(counter) || counter < 1 || !Number.isSafeInteger(next) || next >= 10 ** 10) {
      throw new PublicationRequestError("パーツ採番状態が不正です。", 503);
    }
    const nameId = String(next).padStart(4, "0");
    const partId = typeId + "-" + nameId;
    if (ids.has(partId)) throw new PublicationRequestError("パーツIDが重複しています。", 409);
    category["next-part-number"] = next + 1;
    parts.push({ "part-id": partId, "type-id": typeId, "part-name-id": nameId, name, enabled: true });
    ids.add(partId);
    names.add(nameKey);
    newIds.add(partId);
  }
  return { categories: [...categories.values()], parts, newIds };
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
