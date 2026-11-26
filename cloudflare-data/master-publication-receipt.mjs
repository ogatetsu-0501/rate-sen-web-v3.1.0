import { PublicationRequestError } from "./publication-api.mjs";
import { readPublicationHead } from "./publication-store.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 下書きトークンは任意です。旧管理画面のリクエストにも対応します。 */
export function masterDraftContext(input, targetId) {
  const token = input["draft-token"];
  if (token === undefined) return {};
  if (typeof token !== "string" || !UUID.test(token)) {
    throw new PublicationRequestError("一時保存トークンが不正です。");
  }
  return { "draft-token": token, "draft-target-id": targetId };
}

/** 自分の同一トークン・対象・基準版の確定済み候補または配信記録だけを返します。 */
export async function findMasterPublicationReceipt(bucket, admin, input, context) {
  const token = context["draft-token"];
  if (!token) return undefined;
  const head = await readPublicationHead(bucket);
  const record = head.record;
  const expectedRevision = input["expected-revision"] + 1;
  const matches = item => item?.revision === expectedRevision && item["draft-token"] === token
    && item["draft-target-id"] === context["draft-target-id"];
  if (record?.["scoped-publisher-uid"] === admin.uid && matches(record)) {
    return { revision: head.revision, status: head.status, "published-revision": record["published-revision"] };
  }
  const receipts = record?.["published-draft-receipts"] ?? {};
  const receipt = Object.hasOwn(receipts, admin.uid) ? receipts[admin.uid] : undefined;
  if (matches(receipt) && receipt.revision <= record["published-revision"]) {
    return { revision: receipt.revision, status: "published", "published-revision": receipt.revision };
  }
  return undefined;
}
