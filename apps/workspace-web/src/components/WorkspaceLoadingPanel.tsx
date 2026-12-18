interface WorkspaceLoadingPanelProps {
  message: string;
  as?: "main" | "div";
}

export function WorkspaceLoadingPanel({ message, as: Tag = "div" }: WorkspaceLoadingPanelProps) {
  return <Tag className="workspace-loading" role="status">{message}</Tag>;
}
