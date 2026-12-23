import { isPlayerLoginIdFormat } from "../../packages/shared/src/player-login-id.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";
import { assertPlayerAuthGroups, toPlayerAuthRecord } from "./player-auth-record.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const AUTH_FIELDS = ["login-id", "firebase-uid", "is-login-enabled"];

function canEdit(admin, player) {
  return admin.role === "super-admin" || player["created-by-uid"] === admin.uid;
}

function isAuthState(value) {
  return !!value && Object.keys(value).length === AUTH_FIELDS.length
    && typeof value["login-id"] === "string" && typeof value["firebase-uid"] === "string"
    && typeof value["is-login-enabled"] === "boolean";
}

/**
 * 確定済みStatic Assets選手と現在のFirestore認証原本から、認証変更を計画します。
 * クライアントが指定できるのはログインID・有効状態・編集開始時の認証状態だけです。
 * UIDは既存の認証原本から解決し、パスワードや任意のUIDを受け付けません。
 */
export function planPlayerAuthChange(admin, master, records, input, timestamp) {
  const validActor = !!admin?.uid && ["admin", "super-admin"].includes(admin.role);
  if (!validActor) throw new PublicationRequestError("認証設定の編集権限がありません。", 403);
  const id = input?.["player-id"];
  const validInput = typeof id === "string" && ID.test(id) && Object.keys(input).length === 4
    && typeof input["login-id"] === "string" && typeof input["is-login-enabled"] === "boolean"
    && (input["expected-auth"] === null || isAuthState(input["expected-auth"]))
    && typeof timestamp === "string" && Number.isFinite(Date.parse(timestamp));
  if (!validInput) throw new PublicationRequestError("認証変更の入力が不正です。");
  if (!master || master["management-id"] !== id) throw new PublicationRequestError("確定選手がありません。", 404);
  if (!canEdit(admin, master)) throw new PublicationRequestError("認証設定の編集権限がありません。", 403);

  // 全認証原本を照合し、古い表示マスターや画面の部分一覧からUIDを推測しません。
  const byId = new Map(records.map(record => [record["management-id"], record]));
  const validRecords = byId.size === records.length
    && records.every(record => typeof record["management-id"] === "string" && ID.test(record["management-id"]));
  if (!validRecords) throw new PublicationRequestError("認証原本が不正です。", 409);
  assertPlayerAuthGroups(records);
  const current = byId.get(id);
  // 移行済みの認証原本が欠落している場合は、既存アカウントを再発行しません。
  if (!current && (master["login-id"] || master["firebase-uid"])) {
    throw new PublicationRequestError("既存認証原本が見つかりません。運営データを確認してください。", 409);
  }
  if (current && (current["created-by-uid"] || "") !== (master["created-by-uid"] || "")) {
    throw new PublicationRequestError("選手の所有者が一致しません。", 409);
  }
  const expected = input["expected-auth"];
  const matches = current ? !!expected && AUTH_FIELDS.every(field => expected[field] === current[field]) : expected === null;
  if (!matches) throw new PublicationRequestError("認証設定が変更されています。再読み込みしてください。", 409);

  const loginId = input["login-id"];
  const validLoginId = isPlayerLoginIdFormat(loginId);
  if (!validLoginId) throw new PublicationRequestError("ログインIDの形式が不正です。");
  if (current?.["firebase-uid"] && current["login-id"] !== loginId) {
    throw new PublicationRequestError("アカウント発行後のログインIDは変更できません。", 409);
  }
  // 既存グループの全選手を確認します。担当外選手を含むグループはスーパー管理者に委ねます。
  const previousKey = current?.["login-id"]?.toLowerCase() || "";
  const nextKey = loginId.toLowerCase();
  const affected = records.filter(record => {
    const key = record["login-id"].toLowerCase();
    return !!key && (key === previousKey || key === nextKey);
  });
  if (affected.some(record => !canEdit(admin, record))) {
    throw new PublicationRequestError("共有ログインの変更はスーパー管理者へ依頼してください。", 403);
  }
  const group = affected.filter(record => !!nextKey && record["login-id"].toLowerCase() === nextKey);
  if (group.some(record => record["login-id"] !== loginId)) {
    throw new PublicationRequestError("既存ログインIDの表記と一致しません。", 409);
  }
  const uid = group.find(record => !!record["firebase-uid"])?.["firebase-uid"] || "";
  const next = toPlayerAuthRecord({
    "management-id": id, "created-by-uid": master["created-by-uid"],
    "login-id": loginId, "firebase-uid": uid, "is-login-enabled": input["is-login-enabled"],
    "updated-at": timestamp,
  });
  const nextRecords = records.filter(record => record["management-id"] !== id).concat(next);
  assertPlayerAuthGroups(nextRecords);
  const isChanged = !current || AUTH_FIELDS.some(field => current[field] !== next[field]);

  // 変更対象は選手1件だけです。共有グループの他選手は自動的に書き換えません。
  return {
    player: next, "player-exists": !!current, "player-changed": isChanged, uid,
    "previous-linked": uid ? records.filter(record => record["firebase-uid"] === uid) : [],
    "next-linked": uid ? nextRecords.filter(record => record["firebase-uid"] === uid) : [],
  };
}

/** 代表選手IDを維持し、共有グループの有効選手数だけからアカウント有効状態を更新します。 */
export function planLinkedAccountChange(plan, account, timestamp) {
  if (!plan.uid) return undefined;
  const anchor = account?.["player-id"];
  const validAccount = typeof anchor === "string" && typeof account.enabled === "boolean"
    && plan["previous-linked"].some(player => player["management-id"] === anchor)
    && account.enabled === plan["previous-linked"].some(player => player["is-login-enabled"]);
  if (!validAccount) throw new PublicationRequestError("既存アカウントと認証紐付けが一致しません。運営データを確認してください。", 409);
  const enabled = plan["next-linked"].some(player => player["is-login-enabled"]);
  if (enabled === account.enabled) return undefined;
  return { "player-id": anchor, enabled, "updated-at": timestamp };
}
