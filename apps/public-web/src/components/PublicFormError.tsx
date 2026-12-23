/** フォームの入力と操作に関するエラーを読み上げます。 */
export function PublicFormError({ message }: { message: string }) {
  return message ? <p className="form-error" role="alert">{message}</p> : null;
}
