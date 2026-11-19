import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// 公開サイトのバックアップとR2の旧シーズン形式を読み取り専用で比較します。
const PUBLIC_FIELDS = ["tournament-name", "held-on", "participant-ids", "matches", "ratings"];

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function sortJson(value) {
  if (Array.isArray(value)) {
    return value.map(sortJson);
  }
  if (!!value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, sortJson(entry)]));
  }
  return value;
}

function isSame(left, right) {
  return JSON.stringify(sortJson(left)) === JSON.stringify(sortJson(right));
}

function sortedIds(value) {
  return Object.keys(value).sort();
}

/**
 * 旧シーズン形式の大会と最新公開JSONの大会内容を比較します。
 * 暗号化フィールド・選手名・認証情報はレポートへ書き出しません。
 */
export async function auditLegacySeason({ snapshotDir, legacyFile, snapshotsFile }) {
  const manifest = JSON.parse(await readFile(join(snapshotDir, "manifest.json"), "utf8"));
  const entries = manifest?.files;
  if (manifest?.["schema-version"] !== 1 || !Array.isArray(entries) || !entries.length) {
    throw new Error("公開JSONバックアップのマニフェストが不正です。");
  }

  // バックアップ全ファイルを先にハッシュ確認し、改変済みのデータで比較しません。
  const originals = new Map();
  for (const entry of entries) {
    const isSafePath = typeof entry?.path === "string"
      && /^\/data\/[a-z0-9./-]+\.json$/.test(entry.path)
      && !entry.path.includes("..");
    if (!isSafePath) {
      throw new Error("公開JSONバックアップに不正なパスがあります。");
    }
    const bytes = await readFile(join(snapshotDir, entry.path.slice(1)));
    if (hash(bytes) !== entry.sha256 || bytes.length !== entry.bytes) {
      throw new Error("バックアップファイルが改変されています: " + entry.path);
    }
    originals.set(entry.path, JSON.parse(bytes.toString("utf8")));
  }
  const index = originals.get("/data/tournaments/index.json");
  if (index?.version !== 1 || !Array.isArray(index.tournaments)) {
    throw new Error("大会一覧の形式が不正です。");
  }

  // R2から取得した2ファイルのスキーマと相互参照を検証します。
  const [legacyBytes, snapshotsBytes] = await Promise.all([
    readFile(legacyFile), readFile(snapshotsFile),
  ]);
  const legacy = JSON.parse(legacyBytes.toString("utf8"));
  const snapshots = JSON.parse(snapshotsBytes.toString("utf8"));
  const isValidLegacy = legacy?.version === 2 && legacy["season-id"] === "legacy"
    && !!legacy.tournaments && typeof legacy.tournaments === "object"
    && !Array.isArray(legacy.tournaments);
  const isValidSnapshots = snapshots?.version === 1
    && snapshots["season-id"] === "legacy" && snapshots.verified === true
    && !!snapshots.tournaments && typeof snapshots.tournaments === "object"
    && !Array.isArray(snapshots.tournaments);
  if (!isValidLegacy || !isValidSnapshots) {
    throw new Error("R2の旧シーズンJSONまたは復元スナップショットの形式が不正です。");
  }

  const legacyIds = sortedIds(legacy.tournaments);
  const snapshotIds = sortedIds(snapshots.tournaments);
  const publishedIds = index.tournaments.map((entry) => entry["tournament-id"]).sort();
  const issues = [];
  if (!isSame(legacyIds, publishedIds)) {
    issues.push("公開大会一覧とR2旧シーズンの大会ID集合が一致しません。");
  }
  if (!isSame(legacyIds, snapshotIds)) {
    issues.push("R2旧シーズンとレートスナップショットの大会ID集合が一致しません。");
  }

  // 大会ごとの基本情報・件数・公開フィールドの差異だけを集約します。
  const tournaments = [];
  for (const entry of index.tournaments) {
    const id = entry["tournament-id"];
    const original = originals.get("/data/tournaments/" + entry.month + ".json")
      ?.tournaments?.[id];
    const archived = legacy.tournaments[id]?.["public-data"];
    const encrypted = legacy.tournaments[id]?.["private-data"];
    const snapshot = snapshots.tournaments[id];
    if (!original || !archived || !snapshot) {
      issues.push("大会の公開データ・旧シーズン・スナップショットのいずれかが欠落: " + id);
      continue;
    }
    const hasEncryptedPayload = !!encrypted?.["key-id"] && !!encrypted?.iv
      && !!encrypted?.ciphertext;
    const hasRatingsSnapshot = !!snapshot["rating-states"]
      && typeof snapshot["rating-states"] === "object";
    if (!hasEncryptedPayload || !hasRatingsSnapshot) {
      issues.push("暗号化データまたはレートスナップショットが不完全: " + id);
    }
    if (archived["held-on"] !== original["held-on"]
      || snapshot["held-on"] !== original["held-on"]) {
      issues.push("大会開催日に差異: " + id);
    }
    const differingFields = PUBLIC_FIELDS.filter((field) => !isSame(original[field], archived[field]));
    if (!!differingFields.length) {
      issues.push("大会の公開フィールドに差異: " + id + " (" + differingFields.join(", ") + ")");
    }
    tournaments.push({
      "tournament-id": id,
      "held-on": original["held-on"],
      "source-participants": original["participant-ids"]?.length ?? 0,
      "r2-participants": archived["participant-ids"]?.length ?? 0,
      "source-matches": original.matches?.length ?? 0,
      "r2-matches": archived.matches?.length ?? 0,
      "source-ratings": original.ratings?.length ?? 0,
      "r2-ratings": archived.ratings?.length ?? 0,
      "different-fields": differingFields,
    });
  }

  return {
    status: issues.length ? "needs-review" : "matched",
    "source-tournament-count": publishedIds.length,
    "r2-tournament-count": legacyIds.length,
    "snapshot-tournament-count": snapshotIds.length,
    "source-match-count": tournaments.reduce((sum, item) => sum + item["source-matches"], 0),
    "r2-match-count": tournaments.reduce((sum, item) => sum + item["r2-matches"], 0),
    "legacy-sha256": hash(legacyBytes),
    "snapshots-sha256": hash(snapshotsBytes),
    tournaments,
    issues,
  };
}

// CLIはローカルファイルを読むだけです。クラウドへのアクセス・書き込みは行いません。
async function main(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i]?.startsWith("--") || !args[i + 1] || options.has(args[i])) {
      throw new Error("--snapshot / --legacy / --snapshots にファイルを指定してください。");
    }
    options.set(args[i], args[i + 1]);
  }
  if (options.size !== 3 || !options.get("--snapshot") || !options.get("--legacy")
    || !options.get("--snapshots")) {
    throw new Error("使用方法: --snapshot <バックアップフォルダー> --legacy <legacy.json> --snapshots <snapshots.json>");
  }
  const result = await auditLegacySeason({
    snapshotDir: options.get("--snapshot"),
    legacyFile: options.get("--legacy"),
    snapshotsFile: options.get("--snapshots"),
  });
  console.log("公開大会 " + result["source-tournament-count"]
    + "件 / R2大会 " + result["r2-tournament-count"]
    + "件 / RD復元 " + result["snapshot-tournament-count"] + "件");
  console.log("公開試合 " + result["source-match-count"]
    + "件 / R2試合 " + result["r2-match-count"] + "件");
  for (const tournament of result.tournaments) {
    console.log(tournament["held-on"] + " / " + tournament["tournament-id"]
      + " / 試合 " + tournament["source-matches"] + ":" + tournament["r2-matches"]
      + " / 差異 " + (tournament["different-fields"].join(", ") || "なし"));
  }
  for (const issue of result.issues) {
    console.error("要確認: " + issue);
  }
  console.log("監査結果: " + result.status);
  if (!!result.issues.length) {
    process.exitCode = 2;
  }
}

const isMainModule = !!process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMainModule) {
  await main(process.argv.slice(2));
}
