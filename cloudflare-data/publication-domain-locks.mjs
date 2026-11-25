import { PUBLICATION_DOMAINS, PublicationConflictError, readDomainRevisions, readPublicationHead, updatePublicationState } from "./publication-store.mjs";

/** 複数系統の依存ロックも一つのETag更新で取得します。 */
export function planDomainLock(head, domains, owner, token) {
  if (!Array.isArray(domains) || !domains.length || domains.some(domain => !PUBLICATION_DOMAINS.includes(domain))
    || typeof owner !== "string" || !owner || typeof token !== "string" || !token) {
    throw new Error("公開ロックの指定が不正です。");
  }
  const locks = head.record?.["domain-locks"] ?? {};
  const revisions = readDomainRevisions(head);
  const next = { ...locks };
  for (const domain of new Set(domains)) {
    if (Object.hasOwn(locks, domain)) throw new PublicationConflictError();
    next[domain] = { owner, token, revision: revisions[domain] };
  }
  return next;
}

/** 古い処理や別管理者はロックを解除できません。 */
export function planDomainRelease(head, owner, token) {
  const locks = head.record?.["domain-locks"] ?? {};
  return Object.fromEntries(Object.entries(locks).filter(([, lock]) =>
    lock.owner !== owner || lock.token !== token));
}

/** 現在の公開管理レコードを使用し、別のロック取得との競合を防ぎます。 */
export async function acquireDomainLocks(bucket, domains, owner, token) {
  const head = await readPublicationHead(bucket);
  const locks = planDomainLock(head, domains, owner, token);
  return updatePublicationState(bucket, head, { "domain-locks": locks });
}

/** 自分の申請に対応するロックだけを解除します。 */
export async function releaseDomainLocks(bucket, owner, token) {
  const head = await readPublicationHead(bucket);
  const locks = planDomainRelease(head, owner, token);
  return updatePublicationState(bucket, head, { "domain-locks": locks });
}
