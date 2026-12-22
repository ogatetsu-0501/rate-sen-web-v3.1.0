import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { decryptJson } from "@shared/crypto";
import type {
  MatchRecord,
  MonthlyTournamentData,
  MonthlyTournamentPrivateData,
  PlayerRecord,
  PrivateDataKeyDocument,
  PublicTournamentIndexData,
  TournamentRecord,
} from "@shared/types";
import type { TournamentWithMatches } from "@core/rating";
import type { ManagedTournamentPublication } from "@core/types/publicationType";
import {
  summarizeLegacyMigration,
  verifyLegacyTournamentIntegrity,
} from "@core/legacyMigrationValidation";
import type {
  LegacyMigrationMonthSummary,
  LegacyMigrationTotals,
  LegacyTournamentIntegrityMetrics,
} from "@core/types/legacyMigrationType";

// Firebase Adminアプリ初期化前にモジュールが評価されても安全なよう遅延取得します。
function database() {
  return getFirestore();
}
const REGION = "asia-northeast1";
const IMPORT_BATCH_SIZE = 100;
const CONTROL_PATH = "publication-control/state";
const MANAGED_COLLECTION = "managed-tournaments";

interface MigrationPreview {
  "tournament-count": number;
  "existing-record-count": number;
  "legacy-index-hash": string;
  months: string[];
  totals: LegacyMigrationTotals;
  "month-summaries": LegacyMigrationMonthSummary[];
}

/** 旧方式の公開中JSONをキャッシュを使わず取得します。欠落は空配列扱いしません。 */
async function readLegacyFile(path: string): Promise<string> {
  const baseUrl = process.env.DATA_SITE_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
  if (!baseUrl) {
    throw new HttpsError("failed-precondition", "DATA_SITE_BASE_URL が設定されていません。");
  }
  const response = await fetch(`${baseUrl}${path}?migration=${Date.now()}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`旧公開データ ${path} の取得に失敗しました (${response.status})。`);
  }
  return response.text();
}

/** 月別大会の公開部分と暗号化された試合結果を元の管理用構造へ復元します。 */
function restoreTournament(
  tournamentId: string,
  monthly: MonthlyTournamentData,
  privateData: MonthlyTournamentPrivateData,
): TournamentWithMatches {
  const pub = monthly.tournaments[tournamentId];
  const secret = privateData.tournaments[tournamentId];
  if (!pub || !secret) {
    throw new Error(`大会 ${tournamentId} の公開・暗号化データが欠落しています。`);
  }
  if (!pub["finalized-at"]) {
    throw new Error(`未確定大会 ${tournamentId} が旧公開インデックスに存在します。`);
  }

  const restored: TournamentRecord = {
    "tournament-id": tournamentId,
    "tournament-name": pub["tournament-name"],
    "created-by-uid": pub["created-by-uid"],
    "owner-uid": pub["owner-uid"],
    "manager-uids": pub["manager-uids"],
    "held-on": pub["held-on"],
    "participant-ids": pub["participant-ids"],
    "tournament-format": pub["tournament-format"],
    "tournament-seed-player-ids": pub["tournament-seed-player-ids"],
    "preliminary-league-count": pub["preliminary-league-count"],
    "preliminary-match-count": pub["preliminary-match-count"],
    "preliminary-match-counts-by-league-size": pub["preliminary-match-counts-by-league-size"],
    "grants-next-placement-rating-protection": !!secret["grants-next-placement-rating-protection"],
    "finals-advance-mode": pub["finals-advance-mode"],
    "finals-advance-counts": pub["finals-advance-counts"],
    "finals-third-place-match": pub["finals-third-place-match"],
    "collect-bey-data": pub["collect-bey-data"],
    "preliminary-groups": pub["preliminary-groups"],
    "group-janken-orders": pub["group-janken-orders"],
    "confirmed-preliminary-rankings": pub["confirmed-preliminary-rankings"],
    "preliminary-finalized-at": pub["preliminary-finalized-at"],
    "placement-player-ids": pub["placement-player-ids"],
    "bey-entries": secret["bey-entries"],
    "public-ratings": pub.ratings,
    "finalized-at": pub["finalized-at"],
    "created-at": pub["created-at"],
    "updated-at": pub["updated-at"],
    revision: pub.revision,
  };

  const matches: MatchRecord[] = pub.matches.map((match) => {
    const scores = secret.results[match["match-id"]];
    if (!scores || scores.length !== 2) {
      throw new Error(`大会 ${tournamentId} の試合 ${match["match-id"]} の得点が欠落しています。`);
    }
    return {
      "match-id": match["match-id"],
      "player-1-management-id": match["player-1-id"],
      "player-2-management-id": match["player-2-id"],
      "player-1-score": scores[0],
      "player-2-score": scores[1],
      "round-name": match.round,
      "group-name": match.group,
      "is-forfeit": match["is-forfeit"],
      "match-order": match["match-order"],
      status: "completed",
      "created-at": pub["created-at"],
      "updated-at": pub["updated-at"],
    };
  });
  return { tournament: restored, matches };
}

/**
 * 旧indexと月別暗号化JSONを全て読み込み、欠落・重複があれば移行前に停止します。
 * 保存前にはJSONを再シリアライズし、Firestoreにundefinedを渡しません。
 */
async function loadLegacySource(): Promise<{
  hash: string;
  bundles: TournamentWithMatches[];
  months: string[];
  totals: LegacyMigrationTotals;
  "month-summaries": LegacyMigrationMonthSummary[];
}> {
  const indexText = await readLegacyFile("/data/tournaments/index.json");
  // 目録だけでなく暗号化済み月別ファイルも照合対象に含めます。
  // プレビュー後に試合結果だけ書き換わっても移行時に検出できます。
  const sourceTexts = [indexText];
  const index = JSON.parse(indexText) as PublicTournamentIndexData;
  if (index.version !== 1 || !Array.isArray(index.tournaments)) {
    throw new Error("旧公開大会インデックスの形式が不正です。");
  }
  const keySnapshot = await database().doc("private-config/private-data").get();
  if (!keySnapshot.exists) {
    throw new Error("旧大会の復号鍵が見つかりません。");
  }
  const keyDocument = keySnapshot.data() as PrivateDataKeyDocument;
  const months = [...new Set(index.tournaments.map((entry) => entry.month))].sort();
  const byMonth = new Map<string, {
    monthly: MonthlyTournamentData;
    privateData: MonthlyTournamentPrivateData;
  }>();

  for (const month of months) {
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new Error("旧公開大会の開催月が不正です。");
    }
    const monthlyText = await readLegacyFile(`/data/tournaments/${month}.json`);
    sourceTexts.push(month, monthlyText);
    const monthly = JSON.parse(monthlyText) as MonthlyTournamentData;
    const keyId = monthly["private-data"]?.["key-id"];
    const key = keyDocument.keys[keyId];
    if (monthly.month !== month || !monthly.tournaments || !key) {
      throw new Error(`${month} の大会データか復号鍵が不足しています。`);
    }
    const privateData = await decryptJson<MonthlyTournamentPrivateData>(
      monthly["private-data"],
      key,
    );
    if (!privateData?.tournaments) {
      throw new Error(`${month} の非公開データが不正です。`);
    }
    byMonth.set(month, { monthly, privateData });
  }

  const seen = new Set<string>();
  const validated: Array<{ month: string; metrics: LegacyTournamentIntegrityMetrics }> = [];
  const bundles = index.tournaments.map((entry) => {
    const id = entry["tournament-id"];
    if (!id || seen.has(id)) {
      throw new Error(`旧大会ID ${id} が重複または不正です。`);
    }
    seen.add(id);
    const monthly = byMonth.get(entry.month);
    if (!monthly) {
      throw new Error(`大会 ${id} の月別ファイルが見つかりません。`);
    }
    const publicEntry = monthly.monthly.tournaments[id];
    const privateEntry = monthly.privateData.tournaments[id];
    if (!publicEntry || !privateEntry) {
      throw new Error(`大会 ${id} の公開情報または暗号化された結果が欠落しています。`);
    }
    const metrics = verifyLegacyTournamentIntegrity(entry, publicEntry, privateEntry);
    validated.push({ month: entry.month, metrics });
    const bundle = restoreTournament(id, monthly.monthly, monthly.privateData);
    if (bundle.tournament["held-on"].slice(0, 7) !== entry.month) {
      throw new Error(`大会 ${id} の開催月がインデックスと一致しません。`);
    }
    return bundle;
  });

  // 月別ファイルだけに残った孤立大会があれば、意図せず消さないように拒否します。
  for (const { monthly, privateData } of byMonth.values()) {
    const publicIds = Object.keys(monthly.tournaments);
    const privateIds = Object.keys(privateData.tournaments);
    const hasOrphans = publicIds.some((id) => !seen.has(id))
      || privateIds.some((id) => !seen.has(id))
      || publicIds.length !== privateIds.length;
    if (hasOrphans) {
      throw new Error("旧月別JSONの公開大会と暗号化大会がインデックスと一致しません。");
    }
  }

  const summary = summarizeLegacyMigration(validated);
  return {
    hash: createHash("sha256").update(JSON.stringify(sourceTexts)).digest("hex"),
    bundles,
    months,
    totals: summary.totals,
    "month-summaries": summary.months,
  };
}

/** 移行操作は有効なスーパー管理者のみ許可します。 */
async function assertSuperAdministrator(uid: string | undefined): Promise<void> {
  if (!uid) {
    throw new HttpsError("unauthenticated", "管理者としてログインしてください。");
  }
  const snapshot = await database().collection("control-users").doc(uid).get();
  const role = snapshot.data()?.role;
  const isSuper = snapshot.data()?.enabled === true
    && (role === "super-admin" || role === undefined);
  if (!isSuper) {
    throw new HttpsError("permission-denied", "旧大会の移行はスーパー管理者専用です。");
  }
}

/** 変更せずに、対象件数・旧公開インデックスのハッシュ・既存保存件数を確認します。 */
export const previewLegacyTournamentMigration = onCall(
  { region: REGION, timeoutSeconds: 300, memory: "1GiB" },
  async (request: CallableRequest<unknown>): Promise<MigrationPreview> => {
    await assertSuperAdministrator(request.auth?.uid);
    const [source, currentRecords] = await Promise.all([
      loadLegacySource(),
      database().collection(MANAGED_COLLECTION).get(),
    ]);
    return {
      "tournament-count": source.bundles.length,
      "existing-record-count": currentRecords.size,
      "legacy-index-hash": source.hash,
      months: source.months,
      totals: source.totals,
      "month-summaries": source["month-summaries"],
    };
  },
);

/**
 * スーパー管理者がプレビュー結果を確認した場合だけ旧大会を取り込みます。
 * 途中で失敗しても再実行可能なよう、同じ大会は内容一致を確かめてからスキップします。
 * 最後の全件照合が成功するまでmigration-completeはtrueにしません。
 */
export const applyLegacyTournamentMigration = onCall(
  { region: REGION, timeoutSeconds: 540, memory: "1GiB" },
  async (request: CallableRequest<unknown>) => {
    await assertSuperAdministrator(request.auth?.uid);
    const data = request.data as Record<string, unknown> | null;
    const expectedHash = data?.["legacy-index-hash"];
    const expectedCount = data?.["tournament-count"];
    const confirmed = data?.confirm === "IMPORT-VERIFIED-TOURNAMENTS";
    if (!confirmed || typeof expectedHash !== "string" || !Number.isSafeInteger(expectedCount)) {
      throw new HttpsError("invalid-argument", "プレビュー結果のハッシュ・件数・確認文字列が必要です。");
    }
    const controlRef = database().doc(CONTROL_PATH);
    const controlSnapshot = await controlRef.get();
    const control = controlSnapshot.data();
    if (control?.["migration-complete"] || control?.["operation-id"]) {
      throw new HttpsError("failed-precondition", "移行済み、または公開処理中です。");
    }

    const source = await loadLegacySource();
    if (source.hash !== expectedHash || source.bundles.length !== expectedCount) {
      throw new HttpsError("aborted", "プレビュー後に公開大会データが変更されました。再確認してください。");
    }
    const savedRecords: ManagedTournamentPublication[] = source.bundles.map((bundle) => {
      const cleanBundle = JSON.parse(JSON.stringify(bundle)) as TournamentWithMatches;
      return {
        "tournament-id": cleanBundle.tournament["tournament-id"],
        saved: cleanBundle,
        published: cleanBundle,
        "saved-revision": 1,
        "published-revision": 1,
      };
    });

    const existing = await database().collection(MANAGED_COLLECTION).get();
    const expectedIds = new Set(savedRecords.map((record) => record["tournament-id"]));
    const hasUnexpectedRecord = existing.docs.some((snapshot) => !expectedIds.has(snapshot.id));
    if (hasUnexpectedRecord) {
      throw new HttpsError("failed-precondition", "移行対象に含まれない管理用大会が存在します。手動確認が必要です。");
    }
    const existingMap = new Map(existing.docs.map((snapshot) => [snapshot.id, snapshot.data()]));
    const missing: ManagedTournamentPublication[] = [];
    for (const record of savedRecords) {
      const current = existingMap.get(record["tournament-id"]);
      if (!current) {
        missing.push(record);
        continue;
      }
      if (!isDeepStrictEqual(current, record)) {
        throw new HttpsError("failed-precondition", "同名大会の管理データが異なります。既存データを上書きしません。");
      }
    }

    for (let offset = 0; offset < missing.length; offset += IMPORT_BATCH_SIZE) {
      const batch = database().batch();
      for (const record of missing.slice(offset, offset + IMPORT_BATCH_SIZE)) {
        batch.create(database().collection(MANAGED_COLLECTION).doc(record["tournament-id"]), record);
      }
      await batch.commit();
    }

    const verified = await database().collection(MANAGED_COLLECTION).get();
    if (verified.size !== savedRecords.length) {
      throw new Error("移行後の大会件数が一致しません。公開は有効化されていません。");
    }
    for (const record of savedRecords) {
      const current = verified.docs.find((snapshot) => snapshot.id === record["tournament-id"]);
      if (!current || !isDeepStrictEqual(current.data(), record)) {
        throw new Error(`大会 ${record["tournament-id"]} の移行内容が一致しません。`);
      }
    }

    await database().runTransaction(async (transaction) => {
      const latest = await transaction.get(controlRef);
      if (latest.data()?.["operation-id"] || latest.data()?.["migration-complete"]) {
        throw new Error("移行完了前に公開状態が変更されました。");
      }
      transaction.set(controlRef, {
        "migration-complete": true,
        "operation-id": "",
        "tournament-id": "",
        "legacy-index-hash": source.hash,
        "imported-tournament-count": savedRecords.length,
        "imported-integrity-totals": source.totals,
        "updated-at": new Date().toISOString(),
      });
    });
    return {
      "migration-complete": true,
      "tournament-count": savedRecords.length,
      "legacy-index-hash": source.hash,
      totals: source.totals,
    };
  },
);
