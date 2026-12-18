import assert from "node:assert/strict";
import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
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
