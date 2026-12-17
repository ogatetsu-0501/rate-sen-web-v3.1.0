import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifyBuildOutputs } from "../verify-build.mjs";

const syntheticValue = "beyrate-fixture-no-browser-writer-password";
const mixedBytes = Buffer.concat([Buffer.from([255, 0]), Buffer.from(syntheticValue), Buffer.from([0, 255])]);

async function createOutputs(t) {
  const root = await mkdtemp(join(tmpdir(), "beyrate-build-guard-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const publicDirectory = join(root, "public");
  const workspaceDirectory = join(root, "workspace");
  await Promise.all([mkdir(publicDirectory), mkdir(workspaceDirectory)]);
  await Promise.all([
    writeFile(join(publicDirectory, "index.html"), "<h1>公開サイト</h1>"),
    writeFile(join(workspaceDirectory, "index.html"), "<h1>選手マスター</h1>"),
  ]);
  return { publicDirectory, workspaceDirectory, root };
}

test("通常の公開・管理ビルドと、合成値を含まないバイナリを許可する", async t => {
  const output = await createOutputs(t);
  await writeFile(join(output.publicDirectory, "asset.bin"), Buffer.from([255, 0, 255]));
  await assert.doesNotReject(() => verifyBuildOutputs(output));
});

test("公開マニフェストや管理のバイナリに合成サーバー設定があれば検出し、その値を表示しない", async t => {
  const output = await createOutputs(t);
  const manifest = join(output.publicDirectory, "site.webmanifest");
  const asset = join(output.workspaceDirectory, "asset.bin");
  const checkError = error => error.message.includes("サーバー専用の合成設定値") && !error.message.includes(syntheticValue);

  await writeFile(manifest, JSON.stringify({ name: syntheticValue }));
  await assert.rejects(() => verifyBuildOutputs(output), checkError);
  await rm(manifest);
  await writeFile(asset, mixedBytes);
  await assert.rejects(() => verifyBuildOutputs(output), checkError);
});

test("出力ディレクトリ外を指すリンクは通常の成果物として受け入れない", async t => {
  const output = await createOutputs(t);
  const outside = join(output.root, "outside.txt");
  await writeFile(outside, "fixture");
  await symlink(outside, join(output.publicDirectory, "reference.txt"));
  await assert.rejects(() => verifyBuildOutputs(output), /通常ファイルとディレクトリ/);
});

test("Validateのサーバー専用合成値を、公開・管理のネストした成果物で全件検出する", async t => {
  const workflow = await readFile(new URL("../../.github/workflows/validate.yml", import.meta.url), "utf8");
  const buildStep = workflow.match(/^      - name: Build\s*\n([\s\S]*?)(?=^      - name:)/m)?.[1] ?? "";
  assert.match(buildStep, /^        run: npm run build\s*$/m);
  const pairs = [...buildStep.matchAll(/^          (\w+): "(beyrate-fixture-no-browser-[a-z-]+)"$/gm)];
  const byKey = Object.fromEntries(pairs.map(([, key, marker]) => [key, marker]));
  for (const key of [
    "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "CF_API_TOKEN",
    "PLAYER_AUTH_WRITER_PASSWORD", "FIREBASE_SERVICE_ACCOUNT_JSON",
    "CLOUDFLARE_API_TOKEN",
    "PLAYER_AUTH_WRITER_API_KEY",
    "PLAYER_AUTH_WRITER_UID",
    "PLAYER_AUTH_WRITER_EMAIL",
  ]) {
    assert.ok(Object.hasOwn(byKey, key), key);
  }
  const markers = pairs.map(([, , marker]) => marker);
  assert.equal(new Set(markers).size, markers.length);
  const output = await createOutputs(t);
  for (const directory of [output.publicDirectory, output.workspaceDirectory]) {
    const chunks = join(directory, "assets");
    await mkdir(chunks);
    const chunk = join(chunks, "lazy-chunk.js");
    for (const marker of markers) {
      await writeFile(chunk, `export const value = ${JSON.stringify(marker)};\n`);
      await assert.rejects(() => verifyBuildOutputs(output), error =>
        error.message.includes("サーバー専用の合成設定値") && !error.message.includes(marker));
    }
    await rm(chunk);
  }
});
