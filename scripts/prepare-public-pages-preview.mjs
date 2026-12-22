import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { auditLegacySeason } from "./audit-legacy-season.mjs";

/**
 * 公開サイトが直接読む6ファイルのパスです。
 * 大会月別JSONは、index.jsonで参照される月だけを生成します。
 */
const STATIC_PATHS = [
  "/data/players.json",
  "/data/parts.json",
  "/data/rating-state.json",
  "/data/tournaments/index.json",
  "/data/notices.json",
  "/data/statistics.json",
];

const PUBLIC_TOURNAMENT_FIELDS = [
  "tournament-name", "held-on", "participant-ids",
  "tournament-format", "tournament-seed-player-ids",
  "preliminary-league-count", "preliminary-match-count",
  "preliminary-match-counts-by-league-size", "finals-advance-mode",
  "finals-advance-counts", "finals-third-place-match", "collect-bey-data",
  "preliminary-groups", "group-janken-orders", "confirmed-preliminary-rankings",
  "preliminary-finalized-at", "placement-player-ids", "matches", "ratings",
  "finalized-at", "created-at", "updated-at", "revision",
];

const PUBLIC_INDEX_FIELDS = [
  "tournament-id", "tournament-name", "held-on",
  "month", "participant-ids", "top-four",
];

const PUBLIC_PLAYER_FIELDS = ["player-id", "public-name", "is-active"];
const PUBLIC_PART_CATEGORY_FIELDS = [
  "type-id", "name", "sort-order", "enabled", "next-part-number",
];
const PUBLIC_PART_FIELDS = [
  "part-id", "type-id", "part-name-id", "name", "enabled",
];
const PUBLIC_NOTICE_FIELDS = [
  "notice-id", "published-on", "title", "url", "created-at", "updated-at",
];
const PUBLIC_RATING_STATE_FIELDS = [
  "rating", "deviation", "volatility", "absence-count",
];
const PUBLIC_MATCH_FIELDS = [
  "match-id", "player-1-id", "player-2-id", "phase", "group",
  "round", "match-order", "is-forfeit",
];
const PUBLIC_TOURNAMENT_RATING_FIELDS = [
  "player-id", "rating", "rating-change",
];

const PUBLIC_STATISTICS_FIELDS = [
  "key", "name", "adoption-count", "adoption-denominator", "adoption-rate",
  "overall-adoption-count", "overall-adoption-denominator", "overall-adoption-rate",
  "wins", "losses", "match-count", "win-rate",
  "usage-count", "usage-denominator", "usage-share", "usage-label",
];
const PUBLIC_STATISTICS_CUSTOM_FIELDS = [
  ...PUBLIC_STATISTICS_FIELDS, "parts", "adoption-delta", "win-rate-delta",
];
const PUBLIC_STATISTICS_PART_FIELDS = [
  "key", "label", "sort-order", "denominator-label", "rows", "sub-rows",
];
const PUBLIC_STATISTICS_GROUP_FIELDS = [
  "type", "label", "top-limit", "average-adoption-rate",
  "overall-win-rate", "ranking", "scatter",
];
const PUBLIC_STATISTICS_PERIOD_FIELDS = [
  "scope-type", "scope-key", "label", "participant-entry-count",
  "registered-entry-count", "registered-bey-count", "coverage-rate",
  "match-count", "parts", "customs",
];

// 公開出力に1つでも混ざると危険なキーです。
// 公開用フィールドの追加時も、この検査を必ず通します。
const PROHIBITED_KEYS = new Set([
  "private-data", "private-by-tournament", "ciphertext", "iv", "key-id",
  "keys", "password", "login-id", "firebase-uid", "created-by-uid",
  "owner-uid", "manager-uids", "bey-entries", "rating-states", "results",
]);

function requireRecord(value, name) {
  const isRecord = !!value && typeof value === "object" && !Array.isArray(value);
  if (!isRecord) {
    throw new Error(name + " はオブジェクトである必要があります。");
  }
  return value;
}

function requireArray(value, name) {
  if (!Array.isArray(value)) {
    throw new Error(name + " は配列である必要があります。");
  }
  return value;
}

/**
 * キー名を明示した項目だけを公開候補へコピーします。
 * 不明な項目を誤って配信しないため、入力全体をそのままコピーしません。
 */
function pickPublicFields(value, fields, name) {
  const source = requireRecord(value, name);
  const result = {};
  for (const field of fields) {
    if (Object.hasOwn(source, field)) {
      result[field] = source[field];
    }
  }
  return result;
}

function sanitizeTournament(value) {
  const entry = pickPublicFields(value, PUBLIC_TOURNAMENT_FIELDS, "大会");
  entry.matches = requireArray(entry.matches, "対戦一覧")
    .map((match) => pickPublicFields(match, PUBLIC_MATCH_FIELDS, "対戦"));
  entry.ratings = requireArray(entry.ratings, "レート履歴")
    .map((rating) => pickPublicFields(rating, PUBLIC_TOURNAMENT_RATING_FIELDS, "レート"));
  requireArray(entry["participant-ids"], "参加選手ID");
  return entry;
}

function sanitizeStatistics(source) {
  // 複雑な統計構造も、型で定義済みの公開項目だけを取り出します。
  function sanitizeMetric(value, fields = PUBLIC_STATISTICS_FIELDS) {
    return pickPublicFields(value, fields, "統計値");
  }

  function sanitizePeriod(value) {
    const period = pickPublicFields(value, PUBLIC_STATISTICS_PERIOD_FIELDS, "統計期間");
    period.parts = requireArray(period.parts, "パーツ統計").map((value) => {
      const part = pickPublicFields(value, PUBLIC_STATISTICS_PART_FIELDS, "統計パーツ");
      part.rows = requireArray(part.rows, "パーツ統計行").map((row) => sanitizeMetric(row));
      if (Object.hasOwn(part, "sub-rows")) {
        part["sub-rows"] = requireArray(part["sub-rows"], "統計サブ行")
          .map((row) => sanitizeMetric(row));
      }
      return part;
    });
    period.customs = requireArray(period.customs, "カスタム統計").map((value) => {
      const group = pickPublicFields(value, PUBLIC_STATISTICS_GROUP_FIELDS, "カスタムグループ");
      group.ranking = requireArray(group.ranking, "ランキング")
        .map((row) => sanitizeMetric(row, PUBLIC_STATISTICS_CUSTOM_FIELDS));
      group.scatter = requireArray(group.scatter, "散布図")
        .map((row) => sanitizeMetric(row, PUBLIC_STATISTICS_CUSTOM_FIELDS));
      return group;
    });
    return period;
  }

  const stats = requireRecord(source, "統計ファイル");
  const settings = pickPublicFields(
    stats.settings, ["tournament", "month", "cumulative"], "統計設定",
  );
  return {
    version: stats.version,
    "generated-at": stats["generated-at"],
    settings,
    tournaments: requireArray(stats.tournaments, "大会統計").map(sanitizePeriod),
    months: requireArray(stats.months, "月別統計").map(sanitizePeriod),
    cumulative: stats.cumulative ? sanitizePeriod(stats.cumulative) : null,
  };
}

function sanitizeMaster(path, value) {
  const source = requireRecord(value, path);
  if (path === "/data/players.json") {
    return {
      version: source.version,
      "generated-at": source["generated-at"],
      players: requireArray(source.players, "選手")
        .map((entry) => pickPublicFields(entry, PUBLIC_PLAYER_FIELDS, "公開選手")),
    };
  }
  if (path === "/data/parts.json") {
    return {
      version: source.version,
      "updated-at": source["updated-at"],
      categories: requireArray(source.categories, "カテゴリ")
        .map((entry) => pickPublicFields(entry, PUBLIC_PART_CATEGORY_FIELDS, "カテゴリ")),
      parts: requireArray(source.parts, "パーツ")
        .map((entry) => pickPublicFields(entry, PUBLIC_PART_FIELDS, "パーツ")),
    };
  }
  if (path === "/data/rating-state.json") {
    const players = requireRecord(source.players, "レーティング");
    return {
      version: source.version,
      "last-tournament-id": source["last-tournament-id"],
      "updated-at": source["updated-at"],
      players: Object.fromEntries(Object.entries(players)
        .map(([id, value]) => [
          id,
          pickPublicFields(value, PUBLIC_RATING_STATE_FIELDS, "選手レート"),
        ])),
    };
  }
  if (path === "/data/notices.json") {
    return {
      version: source.version,
      "generated-at": source["generated-at"],
      notices: requireArray(source.notices, "お知らせ")
        .map((entry) => pickPublicFields(entry, PUBLIC_NOTICE_FIELDS, "お知らせ")),
    };
  }
  if (path === "/data/statistics.json") {
    return sanitizeStatistics(source);
  }
  throw new Error("未対応の公開ファイル: " + path);
}

function assertPublicOnly(value, name = "root") {
  if (Array.isArray(value)) {
    for (const item of value) {
      assertPublicOnly(item, name + "[]");
    }
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const isProhibited = PROHIBITED_KEYS.has(key) || key.endsWith("-uid");
    if (isProhibited) {
      throw new Error("非公開キーを検知したため公開候補を生成しません: " + name + "." + key);
    }
    assertPublicOnly(entry, name + "." + key);
  }
}

function sourceHash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * 既存R2のシーズンアーカイブから、公開サイト専用の9ファイルを生成します。
 * 照合・検証が完了するまで、出力先フォルダーは作成しません。
 * Pagesへのデプロイやクラウドへの書き込みは一切行いません。
 */
export async function preparePublicPagesPreview({ snapshotDir, legacyFile, snapshotsFile, outputDir }) {
  const input = { snapshotDir, legacyFile, snapshotsFile };
  const audited = await auditLegacySeason(input);
  if (audited.status !== "matched") {
    throw new Error("旧シーズンとの照合に差異があります。公開候補は生成しません。");
  }

  const indexSource = JSON.parse(await readFile(
    join(snapshotDir, "data", "tournaments", "index.json"), "utf8",
  ));
  const legacy = JSON.parse(await readFile(legacyFile, "utf8"));
  const index = {
    version: indexSource.version,
    "generated-at": indexSource["generated-at"],
    tournaments: requireArray(indexSource.tournaments, "大会一覧")
      .map((entry) => pickPublicFields(entry, PUBLIC_INDEX_FIELDS, "大会一覧項目")),
  };

  // R2の大会IDと公開インデックスを照合して、月ごとの公開部分だけを再構成します。
  const byMonth = new Map();
  const knownIds = new Set();
  for (const entry of index.tournaments) {
    const id = entry["tournament-id"];
    const month = entry.month;
    const isValidMonth = typeof month === "string" && /^\d{4}-\d{2}$/.test(month);
    const isValidId = typeof id === "string" && !!id && !knownIds.has(id);
    if (!isValidMonth || !isValidId) {
      throw new Error("大会IDまたは月に不正値・重複があります。");
    }
    knownIds.add(id);
    const archived = legacy.tournaments[id]?.["public-data"];
    if (!archived) {
      throw new Error("R2に公開大会がありません: " + id);
    }
    const current = JSON.parse(await readFile(
      join(snapshotDir, "data", "tournaments", month + ".json"), "utf8",
    )).tournaments?.[id];
    const sanitizedArchive = sanitizeTournament(archived);
    const sanitizedCurrent = sanitizeTournament(current);
    if (!isDeepStrictEqual(sanitizedArchive, sanitizedCurrent)) {
      throw new Error("公開項目が最新FirebaseとR2で一致しません: " + id);
    }
    if (!byMonth.has(month)) {
      byMonth.set(month, {});
    }
    byMonth.get(month)[id] = sanitizedArchive;
  }

  // 旧Firebaseの6ファイルを公開項目だけに限定して生成します。
  const generated = new Map();
  for (const path of STATIC_PATHS) {
    if (path === "/data/tournaments/index.json") {
      generated.set(path, index);
      continue;
    }
    const source = JSON.parse(await readFile(
      join(snapshotDir, path.slice(1)), "utf8",
    ));
    generated.set(path, sanitizeMaster(path, source));
  }

  for (const [month, tournaments] of byMonth) {
    const current = JSON.parse(await readFile(
      join(snapshotDir, "data", "tournaments", month + ".json"), "utf8",
    ));
    if (current.month !== month || !current["generated-at"]) {
      throw new Error("公開月別ファイルの月・生成日時が不正です: " + month);
    }
    generated.set("/data/tournaments/" + month + ".json", {
      version: current.version,
      month,
      "generated-at": current["generated-at"],
      tournaments,
    });
  }

  // 公開先へ書き出す直前に、全9ファイルの非公開キーを再帰検査します。
  for (const [path, value] of generated) {
    assertPublicOnly(value, path);
  }

  // 出力先が存在するときは失敗します。既存ファイルを上書きしません。
  const destination = resolve(outputDir);
  await mkdir(destination);
  const files = [];
  for (const [path, value] of generated) {
    const file = join(destination, path.slice(1));
    await mkdir(resolve(file, ".."), { recursive: true });
    const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
    await writeFile(file, bytes, { flag: "wx" });
    files.push({ path, bytes: bytes.length, sha256: sourceHash(bytes) });
  }

  // Pages用のCORS・キャッシュ設定です（ローカル出力のみ）。
  await writeFile(
    join(destination, "_headers"),
    "/data/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=60, must-revalidate\n",
    { flag: "wx" },
  );

  return {
    status: "preview-only",
    "tournament-count": knownIds.size,
    "match-count": audited["r2-match-count"],
    "file-count": files.length,
    files,
    "output-dir": destination,
  };
}

// CLIでは引数だけを受け取り、読み取り検証に成功したときのみローカルへ保存します。
async function main(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i]?.startsWith("--") || !args[i + 1] || options.has(args[i])) {
      throw new Error("引数は --snapshot --legacy --snapshots --output を指定してください。");
    }
    options.set(args[i], args[i + 1]);
  }
  const required = ["--snapshot", "--legacy", "--snapshots", "--output"];
  if (options.size !== required.length || required.some((key) => !options.get(key))) {
    throw new Error("使用例: --snapshot <snapshot-dir> --legacy <legacy.json> --snapshots <snapshots.json> --output <new-dir>");
  }
  const report = await preparePublicPagesPreview({
    snapshotDir: options.get("--snapshot"),
    legacyFile: options.get("--legacy"),
    snapshotsFile: options.get("--snapshots"),
    outputDir: options.get("--output"),
  });
  console.log("公開専用JSONのローカル生成成功: " + report["file-count"]
    + "件 / " + report["tournament-count"] + "大会 / " + report["match-count"] + "試合");
  console.log("保存先: " + report["output-dir"]);
  console.log("Pages・R2・Firebaseへの書き込みはありません。");
}

const isMainModule = !!process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMainModule) {
  await main(process.argv.slice(2));
}
