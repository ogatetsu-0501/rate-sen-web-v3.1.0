import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * 移行用の3ファイルを検査したうえで、旧キーを触らずR2の新キーへ配置します。
 * --executeが無い場合は検証とマニフェスト作成だけで終了します。
 */
const TARGETS = [
  {
    option: "--season",
    bucketOption: "--season-bucket",
    objectKey: "data/seasons/legacy.json",
    kind: "season",
  },
  {
    option: "--snapshots",
    bucketOption: "--season-bucket",
    objectKey: "data/seasons/legacy-rating-snapshots.json",
    kind: "snapshots",
  },
  {
    option: "--battle",
    bucketOption: "--battle-bucket",
    objectKey: "data/battle-analysis/batches.v2.json",
    kind: "battle",
  },
];

function readArguments(argv) {
  const options = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    if (option === "--execute") {
      options.set(option, "true");
      continue;
    }
    if (!option.startsWith("--") || !argv[index + 1] || argv[index + 1].startsWith("--")) {
      throw new Error("引数を確認してください: " + option);
    }
    options.set(option, argv[index + 1]);
    index += 1;
  }
  return options;
}

function assertEncryptedPayload(payload) {
  const isValid = !!payload
    && typeof payload === "object"
    && typeof payload["key-id"] === "string"
    && !!payload["key-id"]
    && typeof payload.iv === "string"
    && !!payload.iv
    && typeof payload.ciphertext === "string"
    && !!payload.ciphertext;
  if (!isValid) {
    throw new Error("暗号化データに必要なフィールドがありません。");
  }
}

export function validateSeason(json) {
  if (json?.version !== 2 || json["season-id"] !== "legacy"
    || !json.tournaments || Array.isArray(json.tournaments)) {
    throw new Error("旧シーズンJSONの形式が不正です。");
  }
  const ids = Object.keys(json.tournaments);
  if (!ids.length) {
    throw new Error("大会が0件です。アップロードを中止します。");
  }
  for (const tournamentId of ids) {
    const entry = json.tournaments[tournamentId];
    const publicData = entry?.["public-data"];
    const isValid = !!publicData
      && typeof publicData["held-on"] === "string"
      && publicData["held-on"] < "2027-04-01"
      && Array.isArray(publicData["participant-ids"])
      && Array.isArray(publicData.matches)
      && Array.isArray(publicData.ratings);
    if (!isValid) {
      throw new Error("大会の公開データが不正です: " + tournamentId);
    }
    assertEncryptedPayload(entry?.["private-data"]);
  }
  return ids;
}

export function validateSnapshots(json, tournamentIds) {
  if (json?.version !== 1 || json["season-id"] !== "legacy"
    || !json.verified || !json.tournaments) {
    throw new Error("RD復元済みスナップショットが未検証です。");
  }
  const actualIds = Object.keys(json.tournaments).sort();
  const expectedIds = [...tournamentIds].sort();
  if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
    throw new Error("復元スナップショットの大会IDが一致しません。");
  }
  for (const [id, entry] of Object.entries(json.tournaments)) {
    if (!entry?.["rating-states"] || typeof entry["held-on"] !== "string") {
      throw new Error("スナップショットの内容が不正です: " + id);
    }
  }
  return actualIds;
}

export function validateBattle(json) {
  if (json?.version !== 2 || !json.batches || Array.isArray(json.batches)) {
    throw new Error("詳細対戦分析v2のJSON形式が不正です。");
  }
  const ids = Object.keys(json.batches);
  for (const id of ids) {
    const entry = json.batches[id];
    if (!id || typeof entry?.["created-at"] !== "string") {
      throw new Error("詳細対戦投稿のID・日時が不正です。");
    }
    assertEncryptedPayload(entry["private-data"]);
  }
  return ids;
}

function validBucket(value) {
  return typeof value === "string" && /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/.test(value);
}

/** ローカルのJSON・大会ID・暗号化ペイロードの存在を検査します。 */
export async function prepareStage(options) {
  const inputs = await Promise.all(TARGETS.map(async (target) => {
    const inputPath = options.get(target.option);
    if (!inputPath) {
      throw new Error("必須引数がありません: " + target.option);
    }
    const bytes = await readFile(resolve(inputPath));
    return { ...target, path: resolve(inputPath), bytes, json: JSON.parse(bytes.toString("utf8")) };
  }));
  const tournamentIds = validateSeason(inputs[0].json);
  validateSnapshots(inputs[1].json, tournamentIds);
  const battleIds = validateBattle(inputs[2].json);
  return {
    inputs,
    manifest: {
      version: 1,
      "status": "validated",
      "tournament-count": tournamentIds.length,
      "battle-batch-count": battleIds.length,
      files: Object.fromEntries(inputs.map((input) => [
        input.objectKey,
        {
          "sha256": createHash("sha256").update(input.bytes).digest("hex"),
          "bytes": input.bytes.length,
        },
      ])),
    },
  };
}

/** 明示的な実行指定時だけ、新しいオブジェクトキーへPUTします。 */
export function uploadStage(inputs, options) {
  if (!options.has("--execute")) {
    return;
  }
  if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
    throw new Error("アップロードにはCLOUDFLARE_API_TOKENとCLOUDFLARE_ACCOUNT_IDが必要です。");
  }

  // すべてのバケット名を最初に検証します。
  // 途中までアップロードした後で設定ミスを検出する事故を防ぎます。
  for (const input of inputs) {
    const bucket = options.get(input.bucketOption);
    if (!validBucket(bucket)) {
      throw new Error("R2バケット名が不正です: " + input.bucketOption);
    }
  }

  for (const input of inputs) {
    const bucket = options.get(input.bucketOption);
    const argumentsList = [
      "--yes", "wrangler@4", "r2", "object", "put",
      bucket + "/" + input.objectKey,
      "--file", input.path,
      "--content-type", "application/json",
      "--cache-control", "no-store",
      "--remote",
    ];
    // Windowsではnpx.cmdを、その他のOSではnpxを実行します。
    const command = process.platform === "win32" ? "npx.cmd" : "npx";
    const result = spawnSync(command, argumentsList, {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (result.error || result.status !== 0) {
      throw new Error("R2へのアップロードに失敗しました: " + input.objectKey);
    }
  }
}

async function main() {
  const options = readArguments(process.argv.slice(2));
  const { inputs, manifest } = await prepareStage(options);
  const manifestFile = resolve(options.get("--manifest") || "r2-migration-manifest.json");
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  console.log("移行JSONの検証成功: 大会" + manifest["tournament-count"]
    + "件、対戦投稿" + manifest["battle-batch-count"] + "件");
  console.log("検証レポート: " + manifestFile);
  if (!options.has("--execute")) {
    console.log("DRY RUN: R2には書き込んでいません。");
    return;
  }
  uploadStage(inputs, options);
  console.log("3ファイルを新しいR2キーへアップロードしました。公開URLでの照合は別途必要です。");
}

// テストではimportするだけなのでCLIは実行しません。
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
