import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { buildInitialMigrationInput } from "./initial-migration.mjs";
import { buildPreviewPublicCatalog } from "../storage/build-public-files.mjs";

// Windows PowerShellで保存されたUTF-8 BOM付きJSONにも対応します。
export async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

/** Firestoreの計算属性と公開マスターを突き合わせ、認証情報は保持しません。 */
export function buildMigrationMasters(players, records, parts, notices) {
  const publicPlayers = players?.players;
  const hasPlayers = Array.isArray(publicPlayers) && !!publicPlayers.length && Array.isArray(records);
  if (!hasPlayers) throw new Error("選手マスターが不足しています。");
  // 正式管理画面のnormalizeStoredPlayerと同じ既定値を使用します。
  // 旧レコードではis-active/is-rating-participantの未設定はtrueです。
  // 登録日時だけは過去の計算に影響するため、欠落時に現在時刻で補完しません。
  const normalized = records.map(record => ({
    "management-id": String(record["management-id"] ?? ""),
    "created-at": record["created-at"],
    "is-rating-participant": record["is-rating-participant"] !== false,
    "is-active": record["is-active"] !== false,
  }));
  const byId = new Map(normalized.map(record => [record["management-id"], record]));
  const publicIds = new Set(publicPlayers.map(player => player["player-id"]));
  const missing = [...publicIds].filter(id => !byId.has(id));
  const extra = [...byId.keys()].filter(id => !publicIds.has(id));
  const invalidDates = normalized.filter(record => typeof record["created-at"] !== "string"
    || !Number.isFinite(Date.parse(record["created-at"]))).map(record => record["management-id"]);
  const differentActive = publicPlayers.filter(player => {
    const record = byId.get(player["player-id"]);
    return !!record && record["is-active"] !== player["is-active"];
  }).map(player => player["player-id"]);
  const duplicateIds = byId.size !== normalized.length || publicIds.size !== publicPlayers.length;
  const hasMismatch = !!missing.length || !!extra.length || !!invalidDates.length
    || !!differentActive.length || duplicateIds || byId.has("");
  if (hasMismatch) {
    // 氏名・UID・鍵は出さず、件数と管理IDのみで差分を特定します。
    const detail = { "public-count": publicPlayers.length, "firestore-count": normalized.length,
      "missing-in-firestore": missing, "extra-in-firestore": extra, "invalid-created-at": invalidDates,
      "different-active": differentActive, "duplicate-ids": duplicateIds, "empty-id": byId.has("") };
    throw new Error("Firestoreと公開選手マスターが一致しません。 " + JSON.stringify(detail));
  }
  return {
    players, parts, notices,
    "calculation-players": normalized.map(record => ({
      "management-id": record["management-id"], "created-at": record["created-at"],
    })),
    "rating-participant-ids": normalized.filter(record => record["is-rating-participant"])
      .map(record => record["management-id"]),
  };
}

// 既存のAES-GCM暗号文をローカルの鍵で復号します。平文や鍵を出力しません。
async function decrypt(payload, keyDocument) {
  const encodedKey = keyDocument?.keys?.[payload?.["key-id"]];
  const hasKey = typeof encodedKey === "string" && !!encodedKey;
  if (!hasKey) throw new Error("必要な復号鍵がありません。");
  const rawKey = Buffer.from(encodedKey, "base64");
  if (rawKey.length !== 32) throw new Error("AES-256鍵の長さが不正です。");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(payload.iv, "base64") },
    key, Buffer.from(payload.ciphertext, "base64"),
  );
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain));
}

/** 最新公開バックアップを読み込み、通常の公開ファイル生成までメモリ上で検証します。 */
export async function verifyInitialMigration(publicDir, history, keyDocument, records) {
  const [index, ratingState, statistics, players, parts, notices] = await Promise.all([
    readJson(join(publicDir, "tournaments", "index.json")),
    ...["rating-state", "statistics", "players", "parts", "notices"].map(name => readJson(join(publicDir, name + ".json"))),
  ]);
  const months = {};
  const privateMonths = {};
  const monthNames = new Set(index.tournaments.map(entry => entry.month));
  for (const month of monthNames) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("大会開催月が不正です。");
    const source = await readJson(join(publicDir, "tournaments", month + ".json"));
    if (source.month !== month) throw new Error("月別ファイルの開催月が一致しません。");
    months[month] = source;
    privateMonths[month] = await decrypt(source["private-data"], keyDocument);
  }
  const masters = buildMigrationMasters(players, records, parts, notices);
  const input = buildInitialMigrationInput({ index, months, privateMonths, ratingState, statistics, masters, history });

  // 通常の公開生成処理を再利用します。候補revisionは1ですが実際の保存・配信はしません。
  const files = await buildPreviewPublicCatalog(input.snapshots, keyDocument, masters, {
    revision: 1, "generated-at": new Date().toISOString(),
    "rating-state": input.snapshots[0]["rating-state"], statistics,
  });
  const visibleIds = new Set(masters["rating-participant-ids"]);
  for (const snapshot of input.snapshots) {
    const tournament = snapshot.tournament;
    const id = tournament["tournament-id"];
    const month = tournament["held-on"].slice(0, 7);
    const original = months[month].tournaments[id];
    const originalPrivate = privateMonths[month].tournaments[id];
    const asset = JSON.parse(files[`/data/tournaments/${month}/${id}.json`]);
    const restored = await decrypt(asset["private-data"], keyDocument);
    const hasSamePublic = isDeepStrictEqual(asset["public-data"].matches, original.matches)
      && isDeepStrictEqual(asset["public-data"].ratings, original.ratings)
      && original.ratings.every(rating => visibleIds.has(rating["player-id"]));
    const hasSamePrivate = isDeepStrictEqual(restored.results, originalPrivate.results)
      && isDeepStrictEqual(restored["bey-entries"], originalPrivate["bey-entries"])
      && isDeepStrictEqual(restored["rating-changes-by-match"], originalPrivate["rating-changes-by-match"] ?? {})
      && restored["grants-next-placement-rating-protection"] === !!originalPrivate["grants-next-placement-rating-protection"];
    if (!hasSamePublic || !hasSamePrivate) throw new Error("大会の公開・非公開項目が変換前後で一致しません: " + id);
  }

  // 出力するのは件数だけです。生成した暗号文・原本・鍵はファイルに書き出しません。
  const report = {
    tournaments: input.snapshots.length,
    matches: input.snapshots.reduce((sum, snapshot) => sum + snapshot.matches.length, 0),
    players: records.length,
    "rating-participants": masters["rating-participant-ids"].length,
    checkpoints: history.checkpoints.length,
    "public-files": Object.keys(files).length,
  };
  return { report, input, files };
}
