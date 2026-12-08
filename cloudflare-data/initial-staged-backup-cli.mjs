import { readFile, realpath } from "node:fs/promises";
import { resolve, relative, isAbsolute, dirname, basename, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createBootstrapBucket } from "./migration/bootstrap-worker-assets.mjs";
import { readPublicationHead } from "./legacy/publication-store.mjs";
import { hydrateDomainCandidate } from "./legacy/publication-candidate-storage.mjs";
import { isInitialStagedHead } from "./legacy/initial-staged-source.mjs";
import { migrationDigest } from "./migration/static-migration-digest.mjs";
import { validateRatingHistory } from "./rating/rating-history-validation.mjs";
import { toTournamentSnapshot } from "./tournaments/validate.mjs";
import { readBackupKey, saveMigrationBackup } from "./migration/player-auth-migration-backup.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CONTEXT = "beyrate-initial-staged-backup-v1";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** 読取り対象の原本を保持し、照合後にだけ暗号化保存できる状態にします。 */
export async function collectInitialStagedSource(bucket) {
  const objects = new Map();
  const reader = { async get(key) {
    const object = await bucket.get(key);
    if (!object) return null;
    const text = await object.text();
    const previous = objects.get(key);
    if (previous && previous.text !== text) throw new Error("読取中に原本が変更されました。");
    objects.set(key, { text, etag: object.etag ?? null });
    return { etag: object.etag, async text() { return text; }, async json() { return JSON.parse(text); } };
  } };
  const head = await readPublicationHead(reader);
  if (!isInitialStagedHead(head)) throw new Error("未配信の初回候補ではありません。");
  const object = await reader.get(head.candidateKey);
  if (!object) throw new Error("初回公開候補が見つかりません。");
  const candidate = await hydrateDomainCandidate(reader, await object.json());
  const ids = candidate["snapshot-ids"];
  const index = JSON.parse(candidate.files?.["/data/tournaments/index.json"] ?? "null");
  const valid = candidate.revision === 1 && index?.["publish-revision"] === 1 && Array.isArray(index.tournaments)
    && Array.isArray(ids) && !!ids.length && ids.length === index.tournaments.length && new Set(ids).size === ids.length
    && ids.every(id => typeof id === "string" && UUID.test(id));
  if (!valid) throw new Error("大会原本参照が一致しません。");
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  if (entries.size !== ids.length) throw new Error("大会一覧が重複しています。");
  const snapshots = [];
  for (const id of ids) {
    const original = await reader.get("preview/snapshots/" + id + ".json");
    if (!original) throw new Error("大会原本が不足しています。");
    const snapshot = toTournamentSnapshot((await original.json()).snapshot);
    const tournament = snapshot.tournament;
    const entry = entries.get(tournament["tournament-id"]);
    const path = "/data/tournaments/" + tournament["held-on"].slice(0, 7) + "/" + tournament["tournament-id"] + ".json";
    if (!entry || entry["asset-path"] !== path || typeof candidate.files[path] !== "string") throw new Error("大会一覧と原本が一致しません。");
    entries.delete(tournament["tournament-id"]);
    snapshots.push(snapshot);
  }
  validateRatingHistory(candidate["rating-replay-history"], snapshots);
  const players = JSON.parse(candidate.files["/data/players.json"]).players;
  if (!Array.isArray(players)) throw new Error("選手一覧が不正です。");
  // 全取得済みオブジェクトの実内容を再取得し、同じ原本だけを退避します。
  for (const [key, value] of objects) {
    const latest = await bucket.get(key);
    if (!latest || await latest.text() !== value.text || (latest.etag ?? null) !== value.etag) throw new Error("退避中に原本が変更されました。");
  }
  const latest = await readPublicationHead(bucket);
  if (latest.etag !== head.etag || !isInitialStagedHead(latest)) throw new Error("退避中に候補が変更されました。");
  const source = { version: 1, objects: Object.fromEntries(objects) };
  const report = { status: "inspected", revision: 1, "tournament-count": ids.length, "player-count": players.length,
    "match-count": snapshots.reduce((sum, item) => sum + item.matches.length, 0),
    "public-file-count": Object.keys(candidate.files).length, "object-count": objects.size, "backup-digest": await migrationDigest(source) };
  return { source, report };
}

/** 資格情報や原本をGitへ混入させないよう、保存先を外部フォルダに限定します。 */
async function privatePath(path, isNew) {
  const target = isNew ? resolve(await realpath(dirname(resolve(path))), basename(path)) : await realpath(path);
  const rel = relative(await realpath(ROOT), target);
  if (!rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))) throw new Error("退避先はGit作業ツリー外に指定してください。");
  return target;
}

async function main() {
  const args = process.argv.slice(2);
  const [action, output, keyPath] = args;
  if (!(action === "inspect" && args.length === 1 || action === "backup" && args.length === 3 && !!output && !!keyPath)) {
    throw new Error("inspect | backup <new-encrypted-backup> <backup-key-file>");
  }
  const config = { accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN };
  const { source, report } = await collectInitialStagedSource(createBootstrapBucket(config));
  if (action === "backup") {
    const key = readBackupKey(await readFile(await privatePath(keyPath, false), "utf8"));
    await saveMigrationBackup(await privatePath(output, true), key, source, CONTEXT);
    report.status = "backed-up";
  }
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // 原本や任意の外部応答をログへ出さず、失敗時は移行を中止します。
    console.error("初回候補の確認・退避に失敗しました。既存原本は変更していません。");
    process.exitCode = 1;
  });
}
