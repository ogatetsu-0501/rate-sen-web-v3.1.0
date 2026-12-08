import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operationPaths.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { requestVersionUpdate, sameBase, validBase } from "./static-code-cli.mjs";
import { preserveStaticCatalog, readCatalogAsset } from "./storage/static-data-catalog.mjs";
import { OFFICIAL_RESYNC_PATH, OFFICIAL_RESYNC_CONFIRMATION, MAX_RESYNC_REQUEST_BYTES, INDEX_PATH,
  validResyncProof, officialResyncMessage, prepareOfficialResync } from "./operations/official-resync-package.mjs";

const DIGEST = /^[a-f0-9]{64}$/;
const FRESH_MS = 10 * 60 * 1000;
const BASE_PATH = OP_PATHS.codeUpdateBase;

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

/** 完成済みレポートの全ファイルをディスクから再照合します。余分なファイルは配信しません。 */
export async function loadResyncDirectory(directory, expectedStatus) {
  const report = await readJson(join(directory, "report.json"));
  if (report.status !== expectedStatus || !DIGEST.test(report["catalog-digest"] ?? "")) throw new Error("同期元または退避レポートが不正です。");
  if (expectedStatus === "prepared" && (report.revision !== 1 || !DIGEST.test(report["source-digest"] ?? ""))) throw new Error("正式版の生成レポートが不正です。");
  const assets = { async fetch(request) {
    return new Response(await readFile(join(directory, "assets", new URL(request.url).pathname.slice(1)), "utf8"));
  } };
  const prepared = await preserveStaticCatalog(assets, report);
  if (Object.keys(prepared.manifest).length !== report["file-count"]) throw new Error("退避または同期元のファイル数が一致しません。");
  const changes = {};
  for (const path of Object.keys(prepared.catalog.manifest)) {
    const { text } = await readCatalogAsset(assets, prepared.catalog, path);
    if (path !== "/data/health.json") changes[path] = text;
  }
  return { report, catalog: prepared.catalog, changes };
}

async function buildCandidate(source, revision, previous) {
  const changes = { ...source.changes };
  const index = JSON.parse(changes[INDEX_PATH]);
  if (index["publish-revision"] !== 1) throw new Error("初回形式の生成素材ではありません。");
  changes[INDEX_PATH] = JSON.stringify({ ...index, "publish-revision": revision });
  const candidate = await prepareOfficialResync(changes, revision, previous);
  return { changes, candidate };
}

function assertFresh(source, after = 0, now = Date.now()) {
  const checked = Date.parse(source.report["source-checked-at"] ?? "");
  if (!Number.isFinite(checked) || checked < after || checked > now || now - checked > FRESH_MS) {
    throw new Error("正式データの再照合が古いか不足しています。prepareをやり直してください。");
  }
}

/** 暗号化IVの差を業務データの変更件数と誤認しないよう、件数とファイル追加を分けて表示します。 */
function sourceCounts(changes) {
  const index = JSON.parse(changes[INDEX_PATH]);
  return {
    players: JSON.parse(changes["/data/players.json"]).players.length,
    tournaments: index.tournaments.length,
    matches: index.tournaments.reduce((sum, entry) => sum + JSON.parse(changes[entry["asset-path"]])["public-data"].matches.length, 0),
    parts: JSON.parse(changes["/data/parts.json"]).parts.length,
    notices: JSON.parse(changes["/data/notices.json"]).notices.length,
    "battle-batches": JSON.parse(changes["/data/battle-analysis/index.json"]).batches.length,
  };
}

/** 初回レポートまたは前回同期の確定照合レポートが現配信版と一致するときだけ、原本差分なしと判定します。 */
export async function planOfficialResync(token, backup, source, reference, fetcher = fetch, now = Date.now()) {
  assertFresh(source, 0, now);
  const base = await requestVersionUpdate(token, BASE_PATH, undefined, fetcher);
  if (!validBase(base) || !sameBase(base, { "expected-revision": backup.report.revision, "expected-active": backup.report.active,
    "catalog-digest": backup.report["catalog-digest"] })) throw new Error("現配信版の全件退避が必要です。");
  const isSameSource = reference && ["prepared", "verified"].includes(reference.status)
    && reference.revision === base["expected-revision"] && reference["catalog-digest"] === base["catalog-digest"]
    && reference["source-digest"] === source.report["source-digest"];
  const plan = { version: 1, status: isSameSource ? "unchanged" : "planned", ...base,
    "source-digest": source.report["source-digest"], "source-catalog-digest": source.report["catalog-digest"],
    "planned-at": new Date(now).toISOString(), "update-token": randomUUID(),
    "current-counts": sourceCounts(backup.changes), "source-counts": sourceCounts(source.changes) };
  if (isSameSource) return { ...plan, "next-catalog-digest": base["catalog-digest"], "file-count": backup.report["file-count"] };
  const { candidate } = await buildCandidate(source, base["expected-revision"] + 1, backup.catalog);
  const added = Object.keys(candidate.catalog.manifest).filter(path => !Object.hasOwn(backup.catalog.manifest, path));
  return { ...plan, "next-catalog-digest": candidate["catalog-digest"], "file-count": Object.keys(candidate.manifest).length,
    "added-file-count": added.length };
}

function assertPlan(plan) {
  if (plan?.version !== 1 || !["planned", "unchanged"].includes(plan.status) || !validResyncProof(plan)
    || !DIGEST.test(plan["source-catalog-digest"] ?? "") || !Number.isFinite(Date.parse(plan["planned-at"] ?? ""))) throw new Error("同期計画が不正です。");
}

function assertReceipt(plan, receipt) {
  const receiptBase = { "expected-revision": receipt?.revision, "expected-active": receipt?.active, "catalog-digest": receipt?.["catalog-digest"] };
  const changed = validBase(receiptBase) && receipt.active.versionId !== plan["expected-active"].versionId
    && receipt.active.deploymentId !== plan["expected-active"].deploymentId;
  if (receipt?.status !== "published" || receipt.revision !== plan["expected-revision"] + 1 || !changed
    || receipt["catalog-digest"] !== plan["next-catalog-digest"] || receipt["source-digest"] !== plan["source-digest"]) throw new Error("同期の確定記録が計画と一致しません。");
}

/** 旧書込み停止後に独立した再生成を行い、原本SHA256・候補SHA256・実配信版を再照合します。 */
export async function applyOfficialResync(token, source, fresh, plan, encodedKey, confirmation, fetcher = fetch, now = Date.now()) {
  assertPlan(plan);
  if (confirmation !== OFFICIAL_RESYNC_CONFIRMATION) throw new Error("正式版の更新停止後に同期の確認文字列が必要です。");
  assertFresh(fresh, Date.parse(plan["planned-at"]), now);
  if (source.report["catalog-digest"] !== plan["source-catalog-digest"] || source.report["source-digest"] !== plan["source-digest"]
    || fresh.report["source-digest"] !== plan["source-digest"]) throw new Error("計画以降に正式データが変更されています。");
  const base = await requestVersionUpdate(token, BASE_PATH, undefined, fetcher);
  if (!sameBase(base, plan)) throw new Error("計画以降に配信版が変更されています。");
  if (plan.status === "unchanged") return verifyOfficialResync(token, plan, fetcher);
  const { changes, candidate } = await buildCandidate(source, plan["expected-revision"] + 1);
  if (candidate["catalog-digest"] !== plan["next-catalog-digest"] || Object.keys(candidate.manifest).length !== plan["file-count"]) throw new Error("同期素材が変更されています。");
  const key = Buffer.from(encodedKey.trim(), "base64");
  if (key.length !== 32 || key.toString("base64") !== encodedKey.trim()) throw new Error("同期署名鍵の形式が不正です。");
  const input = { "expected-revision": plan["expected-revision"], "expected-active": plan["expected-active"], "catalog-digest": plan["catalog-digest"],
    "next-catalog-digest": plan["next-catalog-digest"], "source-digest": plan["source-digest"], "file-count": plan["file-count"],
    "update-token": plan["update-token"], confirmation, changes };
  input.signature = createHmac("sha256", key).update(officialResyncMessage(input)).digest("hex");
  if (Buffer.byteLength(JSON.stringify(input)) > MAX_RESYNC_REQUEST_BYTES) throw new Error("同期候補が上限を超えています。");
  try {
    const receipt = await requestVersionUpdate(token, OFFICIAL_RESYNC_PATH, input, fetcher);
    assertReceipt(plan, receipt);
    return receipt;
  } catch { throw new Error("同期結果を確認できません。再送せずverify/reconcileを実行してください。"); }
}

export async function verifyOfficialResync(token, plan, fetcher = fetch) {
  assertPlan(plan);
  const unchanged = plan.status === "unchanged";
  const revision = plan["expected-revision"] + (unchanged ? 0 : 1);
  const receipt = unchanged ? null : await requestVersionUpdate(token, OFFICIAL_RESYNC_PATH + "/receipt?token=" + plan["update-token"], undefined, fetcher);
  if (receipt) assertReceipt(plan, receipt);
  const expected = { "expected-revision": revision, "expected-active": receipt?.active ?? plan["expected-active"], "catalog-digest": plan["next-catalog-digest"] };
  const before = await requestVersionUpdate(token, BASE_PATH, undefined, fetcher);
  if (!sameBase(before, expected)) throw new Error("同期後に配信版が変更されています。");
  const verified = await requestVersionUpdate(token, OP_PATHS.verify, { "expected-revision": revision }, fetcher);
  const after = await requestVersionUpdate(token, BASE_PATH, undefined, fetcher);
  if (!sameBase(before, after) || verified?.status !== "verified" || verified.revision !== revision
    || verified["catalog-digest"] !== expected["catalog-digest"] || verified["file-count"] !== plan["file-count"]) throw new Error("同期後の全件照合に失敗しました。");
  return { ...verified, active: expected["expected-active"], "source-digest": plan["source-digest"], unchanged };
}

export async function reconcileOfficialResync(token, plan, fetcher = fetch) {
  assertPlan(plan);
  if (plan.status !== "planned") throw new Error("変更なしの計画は照合のみ実行してください。");
  const receipt = await requestVersionUpdate(token, OFFICIAL_RESYNC_PATH + "/reconcile", { token: plan["update-token"] }, fetcher);
  assertReceipt(plan, receipt);
  return receipt;
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  const valid = args.every(Boolean) && ((action === "plan" && [3, 4].includes(args.length))
    || (action === "apply" && args.length === 5) || (["verify", "reconcile"].includes(action) && args.length === 1));
  if (!valid) throw new Error("Usage: plan <backup-dir> <prepared-dir> <new-plan-json> [reference-report] | apply <prepared-dir> <fresh-prepared-dir> <plan-json> <key-file> PUBLISH_VERIFIED_OFFICIAL_RESYNC | verify|reconcile <plan-json>");
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, await readMigrationCredentials(process.stdin));
  let result;
  if (action === "plan") {
    const [backup, source, planPath, referencePath] = args;
    result = await planOfficialResync(token, await loadResyncDirectory(backup, "verified"),
      await loadResyncDirectory(source, "prepared"), referencePath ? await readJson(referencePath) : undefined);
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else if (action === "apply") {
    const [source, fresh, planPath, keyPath, confirmation] = args;
    result = await applyOfficialResync(token, await loadResyncDirectory(source, "prepared"), await loadResyncDirectory(fresh, "prepared"),
      await readJson(planPath), await readFile(keyPath, "utf8"), confirmation);
  } else {
    const plan = await readJson(args[0]);
    result = action === "verify" ? await verifyOfficialResync(token, plan) : await reconcileOfficialResync(token, plan);
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // 外部応答・ローカルファイルの内容・資格情報を出力しません。既知の固定理由だけを表示します。
    const reasons = new Set([
      "同期元または退避レポートが不正です。", "正式版の生成レポートが不正です。", "退避または同期元のファイル数が一致しません。",
      "初回形式の生成素材ではありません。", "正式データの再照合が古いか不足しています。prepareをやり直してください。",
      "現配信版の全件退避が必要です。", "同期計画が不正です。", "同期の確定記録が計画と一致しません。",
      "正式版の更新停止後に同期の確認文字列が必要です。", "計画以降に正式データが変更されています。",
      "計画以降に配信版が変更されています。", "同期素材が変更されています。", "同期署名鍵の形式が不正です。",
      "同期候補が上限を超えています。", "同期後に配信版が変更されています。", "同期後の全件照合に失敗しました。",
      "変更なしの計画は照合のみ実行してください。", "同期による既存ファイルの消失またはヘルス変更を検出しました。",
      "同期の必須JSONが不足しています。", "同期対象の索引が不正です。", "同期大会の参照が不正です。",
      "同期詳細対戦の参照が不正です。", "同期JSONと索引が一致しません。", "確定済み静的JSONの内容が一致しません。",
      "確定済み静的データ一覧が一致しません。",
    ]);
    const known = reasons.has(error?.message) || typeof error?.message === "string" && /^コード更新APIに失敗しました \(HTTP [1-5][0-9]{2}\)。$/.test(error.message);
    console.error("正式版再同期を確認できません。apply後は再送せずverify/reconcileを実行してください。");
    if (known) console.error(error.message);
    process.exitCode = 1;
  });
}
