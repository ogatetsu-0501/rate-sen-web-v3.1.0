import { PublicationConflictError, readDomainRevisions } from "../publication-store.mjs";

// 公開対象と計算依存のロックを区別します。操作種別はサーバー側で決定します。
const POLICIES = Object.freeze({
  "tournament-update": ["tournament-rating"],
  "rating-reset": ["tournament-rating"],
  "player-add": ["players"],
  "player-display-update": ["players"],
  "player-rating-update": ["players", "tournament-rating"],
  "player-delete": ["players", "tournament-rating"],
  "part-add": ["parts"],
  "part-update": ["parts", "tournament-rating"],
  "part-delete": ["parts", "tournament-rating"],
  "notice-update": ["notices"],
});

/** 未定義の操作を独立更新として扱わないようにします。 */
export function requiredPublicationDomains(operation) {
  if (!Object.hasOwn(POLICIES, operation)) throw new Error("公開操作の種別が不正です。");
  return POLICIES[operation].slice();
}

/** 確定直前に所有者・申請トークン・依存版を照合します。 */
export function assertPublicationDomains(head, operation, owner, token) {
  const domains = requiredPublicationDomains(operation);
  const revisions = readDomainRevisions(head);
  const locks = head.record?.["domain-locks"] ?? {};
  const hasLocks = domains.every(domain => {
    const lock = locks[domain];
    return !!lock && lock.owner === owner && lock.token === token && lock.revision === revisions[domain];
  });
  if (!hasLocks) throw new PublicationConflictError();
}
