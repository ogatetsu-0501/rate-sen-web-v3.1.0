import { hasCanonicalSha256Hex } from "../packages/shared/src/sha256-hex-format.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sameBase, validBase } from "../cloudflare-data/static-code-cli.mjs";

// 今回の監査起点。運用版の切替は別途承認するため、自動では変更しません。
const BASELINE_COMMIT = "355f98365539591875689df7bc117b64f4b8ad3d";

/** 配信照合・退避・再ビルドの記録を比較するだけで、外部への書込みは行いません。 */
export function verifyProductionBaseline({ sourceCommit, isClean, plan, bundle, verified, backup, preflight }) {
  const blockers = [];
  if (sourceCommit !== BASELINE_COMMIT || !isClean) blockers.push("source-not-clean-baseline");

  // 計画に記録されたコードと、そのGit作業ツリーから再生成したコードを比較します。
  const codeDigest = createHash("sha256").update(bundle).digest("hex");
  const matchesCode = plan?.version === 1 && validBase(plan)
    && typeof plan["code-digest"] === "string" && hasCanonicalSha256Hex(plan["code-digest"])
    && plan["code-digest"] === codeDigest && plan["code-size"] === bundle.length;
  if (!matchesCode) blockers.push("code-digest-mismatch");

  // 確定した版、全JSONのハッシュ・ファイル数が、照合と退避で一致することを確認します。
  const verifiedBase = { "expected-revision": verified?.revision, "expected-active": verified?.active, "catalog-digest": verified?.["catalog-digest"] };
  const backupBase = { "expected-revision": backup?.revision, "expected-active": backup?.active, "catalog-digest": backup?.["catalog-digest"] };
  const matchesData = verified?.status === "verified" && backup?.status === "verified"
    && validBase(plan) && validBase(verifiedBase) && sameBase(verifiedBase, backupBase)
    && verified.revision === plan["expected-revision"] && verified["catalog-digest"] === plan["catalog-digest"]
    && verified.active.versionId !== plan["expected-active"].versionId
    && verified.active.deploymentId !== plan["expected-active"].deploymentId
    && Number.isSafeInteger(verified["file-count"]) && verified["file-count"] >= 1
    && verified["file-count"] === backup["file-count"];
  if (!matchesData) blockers.push("published-backup-mismatch");

  // 認証・排他・配信が現在の運用条件を満たし、点検の途中で版が変わっていないことを確認します。
  const preflightBase = { "expected-revision": preflight?.["static-catalog-revision"], "expected-active": preflight?.active, "catalog-digest": verified?.["catalog-digest"] };
  const matchesPreflight = preflight?.status === "inspected" && Array.isArray(preflight.blockers)
    && !preflight.blockers.length
    && ["coordinator-present", "static-assets-present", "legacy-freeze-configured", "auth-feature-enabled"]
      .every(key => preflight[key] === true)
    && preflight["public-index-revision"] === verified?.revision && sameBase(verifiedBase, preflightBase);
  if (!matchesPreflight) blockers.push("preflight-not-ready-or-version-changed");

  // 秘密鍵、更新トークン、ソース本文、原本は出力しません。
  return {
    status: blockers.length ? "blocked" : "verified",
    "source-commit": sourceCommit,
    "code-digest": codeDigest,
    revision: verified?.revision ?? null,
    "catalog-digest": verified?.["catalog-digest"] ?? null,
    "file-count": verified?.["file-count"] ?? null,
    active: verified?.active ?? null,
    blockers,
  };
}

async function main() {
  const [sourceDir, planPath, bundlePath, verifiedPath, backupPath, preflightPath] = process.argv.slice(2);
  const hasArguments = process.argv.length === 8 && [sourceDir, planPath, bundlePath, verifiedPath, backupPath, preflightPath].every(Boolean);
  if (!hasArguments) throw new Error("Usage: node scripts/verify-production-baseline.mjs <source-worktree> <plan.json> <rebuilt-worker.js> <verify.json> <backup/report.json> <preflight.json>");

  // Gitは読み取り専用。既存作業ツリーの切替・リセット・ファイル変更は行いません。
  const git = (args) => execFileSync("git", ["-C", resolve(sourceDir), ...args], { encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).trim();
  const sourceCommit = git(["rev-parse", "HEAD"]);
  const isClean = !git(["status", "--porcelain", "--untracked-files=normal"]);
  const readJson = async (path) => JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  const [plan, bundle, verified, backup, preflight] = await Promise.all([
    readJson(planPath), readFile(bundlePath), readJson(verifiedPath), readJson(backupPath), readJson(preflightPath),
  ]);
  const result = verifyProductionBaseline({ sourceCommit, isClean, plan, bundle, verified, backup, preflight });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === "blocked") process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("基準照合に失敗しました。引数・Git作業ツリー・JSON形式を確認してください。");
    process.exitCode = 1;
  });
}
