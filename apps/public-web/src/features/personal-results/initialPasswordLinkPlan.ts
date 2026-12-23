import type { InitialPasswordLinkInput, InitialPasswordLinkPlan } from "./types";

/** 現在の認証原本から未紐付け選手だけを選び、既存アカウントを上書きしません。 */
export function planInitialPasswordLinks(input: InitialPasswordLinkInput): InitialPasswordLinkPlan {
  const { loginId, uid, players, account, timestamp } = input;
  const ids = new Set<string>();
  const eligibleIds: string[] = [];
  const playerIdsToLink: string[] = [];
  const linkedIds = new Set<string>();

  // 無効選手も含めてUID衝突を検出します。旧形式の有効フラグ欠落は従来互換です。
  for (const { id, data } of players) {
    const storedUid = data?.["firebase-uid"] ?? "";
    const enabled = data?.["is-login-enabled"];
    const isValid = !!data && !!id && !ids.has(id) && data["management-id"] === id
      && data["login-id"] === loginId && typeof storedUid === "string"
      && (enabled === undefined || typeof enabled === "boolean");
    if (!isValid) throw new Error("認証紐付けが変更されています。再度初回設定を行ってください。");
    ids.add(id);
    if (storedUid && storedUid !== uid) {
      throw new Error("このログインIDは別のログインアカウントに紐付いています。運営へ確認してください。");
    }
    if (storedUid === uid) linkedIds.add(id);
    // 旧形式のフラグ欠落は従来の初回設定と同じく有効として扱います。
    const isDisabled = enabled === false;
    if (isDisabled) continue;
    eligibleIds.push(id);
    if (!storedUid) playerIdsToLink.push(id);
  }
  if (!eligibleIds.length) throw new Error("このログインIDは初回パスワード設定の対象ではありません。");

  if (account) {
    const anchor = account["player-id"];
    const isValidAccount = typeof anchor === "string" && linkedIds.has(anchor)
      && typeof account.enabled === "boolean";
    if (!isValidAccount) throw new Error("既存アカウントの認証紐付けが一致しません。運営へ確認してください。");
    if (!account.enabled) throw new Error("このアカウントは現在無効です。運営へ確認してください。");
    // 有効な既存アカウントは代表選手ID・更新日時も含めてそのまま維持します。
    return { playerIdsToLink };
  }

  // 初回だけaccountsを作成します。再送時は既存アカウントを再利用します。
  eligibleIds.sort();
  return {
    playerIdsToLink,
    accountToCreate: { "player-id": eligibleIds[0], enabled: true, "updated-at": timestamp },
  };
}
