interface PublicErrorNoticeProps {
  message: string;
  retry?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
}

export function PublicErrorNotice({ message, retry }: PublicErrorNoticeProps) {
  return (
    <>
      <p className="global-error" role="alert">{message}</p>
      {retry && (
        <button className="secondary-button" type="button" disabled={retry.disabled} onClick={retry.onClick}>
          {retry.label}
        </button>
      )}
    </>
  );
}
