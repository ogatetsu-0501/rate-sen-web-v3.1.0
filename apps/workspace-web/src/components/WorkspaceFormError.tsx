/** 入力フォームで共通のエラー通知。表示する場所は呼び出し元が決めます。 */
export function WorkspaceFormError({ message }: { message: string }) {
  return message ? <p className="form-error" role="alert">{message}</p> : null;
}
