interface PublicLoadingPanelProps {
  message: string;
}

export function PublicLoadingPanel({ message }: PublicLoadingPanelProps) {
  return <div className="data-panel loading-state" role="status">{message}</div>;
}
