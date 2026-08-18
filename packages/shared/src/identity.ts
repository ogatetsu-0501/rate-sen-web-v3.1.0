import { PSEUDO_EMAIL_DOMAIN } from "./constants";

/** 画面入力用IDをFirebase内部用の疑似メールへ変換します。 */
export function userIdToEmail(userId: string): string {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error("ログインIDを入力してください。");
  }
  return `${normalizedUserId}@${PSEUDO_EMAIL_DOMAIN}`;
}

/** 疑似メールから画面表示用のID部分を復元します。 */
export function userIdFromEmail(email: string | null): string {
  return email?.split("@").at(0) || "ログイン中";
}
