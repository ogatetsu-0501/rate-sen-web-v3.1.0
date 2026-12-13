import type { loadTerminalRestoreSnapshot } from "./loadTerminalRestoreSnapshot";

type TerminalRestoreSnapshot = Awaited<ReturnType<typeof loadTerminalRestoreSnapshot>>;

interface RestoreTerminalWorkspaceOptions {
  isStaticWorkspace: boolean;
  hasActiveDraft: boolean;
  assertCanManageGlobal: () => void;
  confirmRestore: (message: string) => boolean;
  beginRestore: () => () => boolean;
  loadSnapshot: () => Promise<TerminalRestoreSnapshot>;
  applySnapshot: (snapshot: TerminalRestoreSnapshot) => void;
  runBusy: (action: () => Promise<void>, message: string, isCurrent: () => boolean) => Promise<void>;
}

/** 明示的な許可と再取得成功が揃うまで、端末や画面へ復元結果を反映しません。 */
export async function restoreTerminalWorkspace({
  isStaticWorkspace, hasActiveDraft, assertCanManageGlobal, confirmRestore, beginRestore,
  loadSnapshot, applySnapshot, runBusy,
}: RestoreTerminalWorkspaceOptions) {
  assertCanManageGlobal();
  if (isStaticWorkspace && hasActiveDraft) throw new Error("一時保存を確定または破棄してください。");
  const shouldRestore = confirmRestore(
    isStaticWorkspace
      ? "端末内の大会・お知らせ・選手・パーツ下書きを、現在の確定済み静的データで置き換えます。端末だけにある未公開変更は失われます。続けますか？"
      : "端末内の大会・お知らせ・選手・パーツ下書きを、現在公開中の静的JSONとFirestoreの内容で置き換えます。端末だけにある未公開変更は失われます。続けますか？",
  );
  if (!shouldRestore) {
    return;
  }

  const isCurrentRestore = beginRestore();
  await runBusy(async () => {
    const snapshot = await loadSnapshot();
    // 再読み込みやログアウトで古くなった復元は、端末にも画面にも反映しません。
    if (!isCurrentRestore()) return;
    applySnapshot(snapshot);
  }, isStaticWorkspace ? "確定済み静的データから端末保存データを復元しました。" : "静的JSONとFirestoreから端末保存データを復元しました。", isCurrentRestore);
}
