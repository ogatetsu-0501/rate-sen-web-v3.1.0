import type {
  PublicationRecoveryAssessment,
  PublicationRecoveryCheck,
} from "./types/publicationType";

/**
 * Hostingのリリース確認後、Firestoreの公開済み状態を確定してよいか判定します。
 * この関数自体は外部データを書き換えず、復旧の判断を一か所にまとめます。
 */
export function assessPublicationRecovery(
  input: PublicationRecoveryCheck,
): PublicationRecoveryAssessment {
  // 同一の操作IDであり、公開切替直前のステータスであることが必須です。
  const hasMatchingOperation = !!input.requestedOperationId
    && input.requestedOperationId === input.lockedOperationId
    && input.requestedOperationId === input.recordedOperationId
    && input.operationStatus === "releasing";
  if (!hasMatchingOperation) {
    return "operation-mismatch";
  }

  // Hostingの現行リリースと操作で準備したVersionが同じ場合だけ確定できます。
  const isExpectedRelease = !!input.expectedVersion
    && input.liveVersion === input.expectedVersion;
  if (!isExpectedRelease) {
    return "release-mismatch";
  }

  // 公開操作が保存した大会とFirestoreの最新原稿が同じ版か確認します。
  const isSavedRevisionCurrent = Number.isSafeInteger(input.expectedRevision)
    && input.expectedRevision > 0
    && input.expectedRevision === input.savedRevision;
  if (!isSavedRevisionCurrent) {
    return "revision-mismatch";
  }

  return "ready";
}
