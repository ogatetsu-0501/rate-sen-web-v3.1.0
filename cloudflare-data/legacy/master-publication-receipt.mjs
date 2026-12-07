import { PublicationRequestError } from "../publication-api.mjs";
import { readPublicationHead } from "../publication-store.mjs";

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

/** 固定トークン・対象・本人の一致を優先し、基準更新後も二重確定を防ぎます。 */
export async function findMasterPublicationReceipt(bucket, admin, input, context) {
  const token = context["draft-token"];
  if (!token) return undefined;
  const head = await readPublicationHead(bucket);
  const record = head.record;
  const matches = item => Number.isSafeInteger(item?.revision) && item.revision >= 1
    && item["draft-token"] === token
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
