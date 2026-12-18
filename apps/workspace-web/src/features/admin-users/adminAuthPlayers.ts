import type { PlayerRecord } from "@shared/types";
import type { AdminAuthJoinInput } from "./types";

/** 確定済み選手マスターへ現在の認証情報だけを合成します。旧静的UIDは参照しません。 */
export function joinAdminAuthPlayers({ players, links, accounts }: AdminAuthJoinInput): PlayerRecord[] {
  const linksById = new Map(links.map(link => [link.id, link.data]));
  const accountsByUid = new Map(accounts.map(account => [account.id, account.data]));
  const hasDuplicate = linksById.size !== links.length || accountsByUid.size !== accounts.length
    || new Set(players.map(player => player["management-id"])).size !== players.length;
  if (hasDuplicate) throw new Error("認証原本が重複しています。");

  // UID単位のログインIDの矛盾も検出し、誤った共有アカウントへの昇格を防ぎます。
  const loginByUid = new Map<string, string>();
  const uidByLogin = new Map<string, string>();
  for (const { id, data } of links) {
    const uid = data["firebase-uid"] ?? "";
    const loginId = data["login-id"] ?? "";
    const enabled = data["is-login-enabled"];
    const isPlayerAuthRecordValid = data["management-id"] === id && typeof uid === "string" && typeof loginId === "string"
      && (enabled === undefined || typeof enabled === "boolean");
    if (!isPlayerAuthRecordValid) throw new Error("選手認証原本が不正です。");
    if (!uid) continue;
    const otherLogin = loginByUid.get(uid);
    const otherUid = uidByLogin.get(loginId.toLowerCase());
    if (!loginId || (otherLogin && otherLogin !== loginId) || (otherUid && otherUid !== uid)) {
      throw new Error("共有ログインの紐付けが一致しません。");
    }
    loginByUid.set(uid, loginId);
    uidByLogin.set(loginId.toLowerCase(), uid);
  }

  return players.map(player => {
    const link = linksById.get(player["management-id"]);
    const uid = String(link?.["firebase-uid"] ?? "");
    const loginId = String(link?.["login-id"] ?? "");
    const account = accountsByUid.get(uid);
    const anchor = account?.["player-id"];
    const hasValidAccount = !!uid && !!account && typeof anchor === "string"
      && linksById.get(anchor)?.["firebase-uid"] === uid && account.enabled === true;
    // 無効・未作成アカウントは管理者候補に含めず、既存管理者の名前表示にはUIDを保持します。
    const isLoginEnabled = link?.["is-login-enabled"] === true && hasValidAccount;
    return { ...player, "login-id": loginId, "firebase-uid": uid, "is-login-enabled": isLoginEnabled };
  });
}
