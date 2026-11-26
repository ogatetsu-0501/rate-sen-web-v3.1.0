import { PublicationBusyError, PublicationConflictError, activePublicationReservation, readPublicationHead, updatePublicationState } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";

// ブラウザが異常終了しても、永久に公開できなくなることを防ぎます。
export const PUBLICATION_RESERVATION_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function validateToken(token) {
  if (typeof token !== "string" || !UUID.test(token)) throw new PublicationRequestError("公開予約トークンが不正です。");
}

/** 先着のETag更新だけを成功させます。同じ処理の明示的な再送は期限内のみ許可します。 */
export async function reservePublication(bucket, owner, input, now = Date.now()) {
  const token = input?.token;
  const revision = input?.["expected-revision"];
  validateToken(token);
  if (!Number.isSafeInteger(revision) || revision < 1) throw new PublicationRequestError("公開基準が不正です。");
  const head = await readPublicationHead(bucket);
  const current = activePublicationReservation(head, now);
  if (head.status !== "published" || head.record?.["published-revision"] !== head.revision
    || Object.keys(head.record?.["domain-locks"] ?? {}).length) throw new PublicationBusyError();
  if (current) {
    if (current.owner !== owner || current.token !== token) throw new PublicationBusyError();
    if (head.revision !== revision) throw new PublicationConflictError();
    return { token, "expires-at": current["expires-at"] };
  }
  if (head.revision !== revision) throw new PublicationConflictError();
  const reservation = { owner, token, "expires-at": now + PUBLICATION_RESERVATION_MS };
  try {
    await updatePublicationState(bucket, head, { "publication-reservation": reservation });
  } catch (error) {
    if (error instanceof PublicationConflictError) throw new PublicationBusyError();
    throw error;
  }
  return { token, "expires-at": reservation["expires-at"] };
}

/** 所有者とトークンが一致する予約だけを解除します。確定後は既に解除済みです。 */
export async function releasePublicationReservation(bucket, owner, token) {
  validateToken(token);
  const head = await readPublicationHead(bucket);
  const current = head.record?.["publication-reservation"];
  if (current?.owner !== owner || current.token !== token) return;
  await updatePublicationState(bucket, head, { "publication-reservation": null });
}
