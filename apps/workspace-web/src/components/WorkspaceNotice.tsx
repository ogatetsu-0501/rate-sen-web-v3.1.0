interface WorkspaceNoticeProps {
  kind: "error" | "status";
  message: string;
}

/** 管理全体の通知。入力欄のエラーと、操作を停止する復旧カードは各画面が扱う。 */
export function WorkspaceNotice({ kind, message }: WorkspaceNoticeProps) {
  return (
    <p className={kind === "error" ? "workspace-error" : "workspace-status"}
      role={kind === "error" ? "alert" : "status"}>{message}</p>
  );
}
