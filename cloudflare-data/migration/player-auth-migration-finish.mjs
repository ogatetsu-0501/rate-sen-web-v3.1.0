import { hasCanonicalSha256Hex } from "../../packages/shared/src/sha256-hex-format.mjs";
import { isDeepStrictEqual } from "node:util";
import { planPlayerAuthMigration } from "./player-auth-migration.mjs";
import { assertMigratedRecords, assertSameMigrationAuth, orderMigrationRows, MIGRATION_PHASE } from "./player-auth-migration-apply.mjs";

const UID = /^[a-zA-Z0-9_-]{1,128}$/;
const CONFIRMATIONS = { verify: "VERIFY_PENDING_PLAYER_AUTH", activate: "ACTIVATE_VERIFIED_PLAYER_AUTH",
  rollback: "RESTORE_VERIFIED_LEGACY_PLAYERS" };

/** 実行種別と明示確認文字列を対応させます。 */
export function assertFinishConfirmation(action, confirmation) {
  if (!Object.hasOwn(CONFIRMATIONS, action) || CONFIRMATIONS[action] !== confirmation) {
    throw new Error("移行後操作の確認情報が不正です。");
  }
}

/** 暗号化バックアップの復号結果と、同じ確定静的版・dry-run照合値を再検証します。 */
async function validateBackup(backup, options) {
  const mode = backup?.mode;
  const source = backup?.source;
  const valid = backup?.version === 1 && backup.project === "beyrate-prod"
    && mode?.phase === MIGRATION_PHASE && typeof mode["writer-uid"] === "string" && UID.test(mode["writer-uid"])
    && Number.isSafeInteger(mode.revision) && mode.revision === options.revision
    && typeof mode["catalog-digest"] === "string" && hasCanonicalSha256Hex(mode["catalog-digest"])
    && mode["catalog-digest"] === options.catalogDigest
    && source?.revision === options.revision
    && isDeepStrictEqual(source.staticPlayers, options.staticPlayers);
  if (!valid) throw new Error("バックアップと確定公開版が一致しません。");
  const { report, records } = await planPlayerAuthMigration(source);
  if (report["source-digest"] !== mode["source-digest"] || report["target-digest"] !== mode["target-digest"]
    || records.length > 450) throw new Error("バックアップの照合値が不正です。");
  return report;
}

/**
 * 移行中かつ元の移行結果に完全一致する場合のみ操作します。
 * active後の巻き戻しや変更された認証値の上書きは一切行いません。
 */
export async function finishPlayerAuthMigration(backup, options, operations) {
  const { action, confirmation } = options;
  assertFinishConfirmation(action, confirmation);
  const report = await validateBackup(backup, options);
  const before = await operations.read();
  const records = await assertMigratedRecords(before, backup);
  assertSameMigrationAuth(await operations.loadAuthUsers(before.players), backup.source.authUsers);
  if (action === "activate") {
    await operations.assertWriter(backup.mode["writer-uid"]);
    await operations.assertLivePending(backup.mode);
  }

  const result = { revision: report.revision, "player-count": records.length, "account-count": before.accounts.length,
    "source-digest": report["source-digest"], "target-digest": report["target-digest"] };
  if (action === "verify") return { status: "verified-pending-activation", ...result };

  // 書込み前の状態を再検証し、トランザクションの再試行でも古い認証情報を使用しません。
  // 復旧時は元のplayersだけを戻し、accountsとFirebase Authを変更しません。
  await operations.commit(async current => {
    await assertMigratedRecords(current, backup);
    if (action === "activate") return { mode: { ...backup.mode, phase: "active" }, players: [] };
    return { mode: null, players: backup.source.players };
  });

  // 再開後は正規の認証変更が発生し得るため、確定後に古いtarget-digestを要求しません。
  // 復旧は旧経路を再開するため、管理者操作を停止したまま全件照合します。
  if (action === "rollback") {
    const current = await operations.read();
    const dataOnly = rows => orderMigrationRows(rows).map(row => ({ id: row.id, data: row.data }));
    if (current.mode || current.registry || !isDeepStrictEqual(dataOnly(current.players), dataOnly(backup.source.players))
      || !isDeepStrictEqual(orderMigrationRows(current.accounts), orderMigrationRows(backup.source.accounts))) {
      throw new Error("復旧後の認証原本が一致しません。");
    }
    assertSameMigrationAuth(await operations.loadAuthUsers(current.players), backup.source.authUsers);
  }
  return { status: action === "activate" ? "activated" : "restored", ...result };
}
