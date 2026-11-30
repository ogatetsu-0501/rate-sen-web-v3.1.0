import { isDeepStrictEqual } from "node:util";
import { planPlayerAuthMigration } from "./player-auth-migration.mjs";
import { migrationDigest } from "./static-migration-digest.mjs";

const DIGEST = /^[a-f0-9]{64}$/;
const UID = /^[a-zA-Z0-9_-]{1,128}$/;
export const MIGRATION_CONFIRMATION = "REPLACE_VERIFIED_PLAYER_AUTH_RECORDS";
export const MIGRATION_PHASE = "migration-pending";
const MAX_PLAYERS = 450;

function orderRows(rows) {
  return rows.slice().sort((a, b) => a.id.localeCompare(b.id));
}

function assertExpected(report, options) {
  if (report["source-digest"] !== options.sourceDigest || report["target-digest"] !== options.targetDigest) {
    throw new Error("dry-run以降に原本が変更されました。");
  }
}

/** 更新前に検証した原本をバックアップし、同じ原本の場合だけ一括置換します。 */
export async function applyPlayerAuthMigration(options, operations) {
  const valid = options?.confirmation === MIGRATION_CONFIRMATION && UID.test(options.writerUid ?? "")
    && DIGEST.test(options.sourceDigest ?? "") && DIGEST.test(options.targetDigest ?? "")
    && DIGEST.test(options.catalogDigest ?? "");
  if (!valid) throw new Error("移行実行の確認情報が不正です。");
  const source = await operations.read();
  if (source.mode) throw new Error("認証専用モードが既に存在します。再実行せず照合してください。");
  const authUsers = await operations.loadAuthUsers(source.players);
  const input = { players: source.players, accounts: source.accounts, staticPlayers: options.staticPlayers,
    authUsers, revision: options.revision };
  const plan = await planPlayerAuthMigration(input);
  assertExpected(plan.report, options);
  if (plan.records.length > MAX_PLAYERS) throw new Error("一括移行可能な件数を超えています。分割せず停止します。");
  const mode = { phase: MIGRATION_PHASE, "writer-uid": options.writerUid,
    revision: options.revision, "catalog-digest": options.catalogDigest,
    "source-digest": options.sourceDigest, "target-digest": options.targetDigest };

  // 原本・Auth照合値を保存して復号確認後にだけ書込みへ進みます。
  const backup = { version: 1, project: "beyrate-prod", mode, source: input };
  await operations.backup(backup);
  const latestAuth = await operations.loadAuthUsers(source.players);
  const sortedAuth = users => users.slice().sort((a, b) => a.uid.localeCompare(b.uid));
  if (!isDeepStrictEqual(sortedAuth(latestAuth), sortedAuth(authUsers))) throw new Error("移行直前にAuthが変更されました。");

  // トランザクション再試行時にも同じ条件を確認します。
  // 変換済みplayersと切替文書は単一トランザクションで作成し、accounts/Authは更新しません。
  await operations.commit(async current => {
    if (current.mode) throw new Error("認証専用モードが既に存在します。");
    const currentPlan = await planPlayerAuthMigration({ players: current.players, accounts: current.accounts,
      staticPlayers: options.staticPlayers, authUsers: latestAuth, revision: options.revision });
    assertExpected(currentPlan.report, options);
    return { records: currentPlan.records, mode };
  });

  // 照合失敗・通信切断時でも自動ロールバックせず、切替中の書込み停止を維持します。
  const result = await operations.read();
  if (!isDeepStrictEqual(result.mode, mode)) throw new Error("移行後の切替状態が一致しません。");
  const actual = orderRows(result.players).map(row => {
    if (row.id !== row.data["management-id"]) throw new Error("移行後の選手IDが一致しません。");
    return row.data;
  });
  if (await migrationDigest(actual) !== options.targetDigest
    || !isDeepStrictEqual(orderRows(result.accounts), orderRows(source.accounts))) {
    throw new Error("移行後の認証原本が一致しません。");
  }
  const verifiedAuth = await operations.loadAuthUsers(result.players);
  if (!isDeepStrictEqual(sortedAuth(verifiedAuth), sortedAuth(authUsers))) throw new Error("移行後のAuthが一致しません。");
  return { status: "verified-pending-activation", revision: options.revision,
    "player-count": actual.length, "account-count": result.accounts.length,
    "source-digest": options.sourceDigest, "target-digest": options.targetDigest };
}
