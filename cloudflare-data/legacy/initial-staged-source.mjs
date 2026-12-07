import { activePublicationReservation, activePublicationDomainLocks } from "./publication-store.mjs";

/** 公開履歴のない初回候補だけを対象にし、配信途中や更新中の候補は使用しません。 */
export function isInitialStagedHead(head) {
  const record = head.record;
  return head.revision === 1 && head.status === "staged" && record?.["published-revision"] === 0
    && !!head.candidateKey && !record["published-candidate-key"] && !record["prepared-version"]
    && !record["version-id"] && !record["deployment-id"] && !record.phase
    && !activePublicationReservation(head) && !Object.keys(activePublicationDomainLocks(head)).length;
}
