import { PUBLICATION_DOMAINS, PUBLICATION_RESERVATION_MS, PublicationBusyError, PublicationConflictError, activePublicationDomainLocks, activePublicationReservation, assertPublicationReservation, readDomainRevisions, readPublicationHead, updatePublicationState } from "../publication-store.mjs";
import { requiredPublicationDomains } from "./publication-domain-policy.mjs";

const MAX_ATTEMPTS = 4;

/** 複数系統の依存ロックも一つのETag更新で取得します。 */
export function planDomainLock(head, domains, owner, token, expiresAt) {
  if (!Array.isArray(domains) || !domains.length || domains.some(domain => !PUBLICATION_DOMAINS.includes(domain))
    || typeof owner !== "string" || !owner || typeof token !== "string" || !token) {
    throw new Error("公開ロックの指定が不正です。");
  }
  const locks = activePublicationDomainLocks(head);
  const revisions = readDomainRevisions(head);
  const next = { ...locks };
  for (const domain of new Set(domains)) {
    if (Object.hasOwn(locks, domain)) throw new PublicationConflictError();
    next[domain] = { owner, token, revision: revisions[domain], ...(expiresAt ? { "expires-at": expiresAt } : {}) };
  }
  return next;
}

/** 古い処理や別管理者はロックを解除できません。 */
export function planDomainRelease(head, owner, token) {
  const locks = head.record?.["domain-locks"] ?? {};
  return Object.fromEntries(Object.entries(locks).filter(([, lock]) =>
    lock.owner !== owner || lock.token !== token));
}

/** 独立した系統のETag競合だけを再試行し、基準公開番号は変更しません。 */
export async function acquireDomainLocks(bucket, domains, owner, token, expectedRevision, reservationToken) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const head = await readPublicationHead(bucket);
    const isPublished = head.status === "published" && head.record?.["published-revision"] === head.revision;
    const hasExpectedRevision = expectedRevision === undefined || head.revision === expectedRevision;
    if (!isPublished || !hasExpectedRevision) throw new PublicationConflictError();
    assertPublicationReservation(head, owner, reservationToken);
    // 公開処理は先着1件に統一します。独立系統でも後続は待機案内にします。
    const now = Date.now();
    if (Object.keys(activePublicationDomainLocks(head, now)).length) throw new PublicationBusyError();
    const expiresAt = activePublicationReservation(head, now)?.["expires-at"] ?? now + PUBLICATION_RESERVATION_MS;
    const locks = planDomainLock(head, domains, owner, token, expiresAt);
    try {
      return await updatePublicationState(bucket, head, { "domain-locks": locks });
    } catch (error) {
      if (!(error instanceof PublicationConflictError)) throw error;
    }
  }
  throw new PublicationConflictError();
}

/** 自分の申請に対応するロックだけを解除します。確定済みなら書き込み不要です。 */
export async function releaseDomainLocks(bucket, owner, token) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const head = await readPublicationHead(bucket);
    const current = head.record?.["domain-locks"] ?? {};
    const locks = planDomainRelease(head, owner, token);
    if (Object.keys(current).length === Object.keys(locks).length) return head;
    try {
      return await updatePublicationState(bucket, head, { "domain-locks": locks });
    } catch (error) {
      if (!(error instanceof PublicationConflictError)) throw error;
    }
  }
  throw new PublicationConflictError();
}

/**
 * サーバー処理の間だけロックを保持します。
 * 同じ申請の同時再送も別トークンにして、他リクエストの解除を防ぎます。
 */
export async function withPublicationDomainLock(bucket, operation, owner, expectedRevision, callback, reservationToken) {
  const token = crypto.randomUUID();
  const domains = requiredPublicationDomains(operation);
  await acquireDomainLocks(bucket, domains, owner, token, expectedRevision, reservationToken);
  try {
    return await callback({ owner, token, domains, reservationToken });
  } finally {
    // 成功時は候補切替と同時に解除済み。失敗時だけ残った自分のロックを除去します。
    await releaseDomainLocks(bucket, owner, token);
  }
}
