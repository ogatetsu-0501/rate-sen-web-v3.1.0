/** 入力フォームの操作失敗に理由がなければ、操作ごとの案内を表示します。 */
export function formErrorMessage(caught: unknown, fallback: string): string {
  const message = caught instanceof Error ? caught.message : undefined;
  return typeof message === "string" && message.trim() ? message : fallback;
}
