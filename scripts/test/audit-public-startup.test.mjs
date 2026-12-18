import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { inspectPublicStartup } from "../audit-public-startup.mjs";

function chunk(fileName, { entry = false, imports = [], dynamicImports = [], modules = [], code = fileName } = {}) {
  return {
    type: "chunk", fileName, isEntry: entry, code, imports, dynamicImports,
    modules: Object.fromEntries(modules.map(id => [id, {}])),
  };
}

test("静的入口と共有チャンクだけを一度ずつ数え、動的なDB・計測コードを数えない", () => {
  const initial = [
    chunk("main.js", { entry: true, imports: ["shared.js"], dynamicImports: ["db.js", "analytics.js"], code: "公開" }),
    chunk("other-entry.js", { entry: true, imports: ["shared.js"] }),
    chunk("shared.js", { imports: ["main.js"], modules: ["/repo/node_modules/@firebase/auth/dist/auth.js"] }),
  ];
  const output = [
    ...initial,
    chunk("db.js", { modules: ["/repo/node_modules/@firebase/firestore/dist/db.js"] }),
    chunk("analytics.js", { modules: ["/repo/node_modules/@firebase/analytics/dist/analytics.js"] }),
    { type: "asset", fileName: "style.css" },
  ];
  assert.deepEqual(inspectPublicStartup(output), {
    chunks: 3,
    bytes: initial.reduce((n, c) => n + Buffer.byteLength(c.code), 0),
    gzipBytes: initial.reduce((n, c) => n + gzipSync(c.code, { level: 9 }).byteLength, 0),
    firestoreInEntry: false,
    analyticsInEntry: false,
  });
});

test("静的importに戻ったSDKをモジュールIDからOSを問わず検出する", () => {
  const actual = inspectPublicStartup([
    chunk("main.js", { entry: true, imports: ["shared.js"] }),
    chunk("shared.js", { modules: [
      String.raw`C:\repo\node_modules\@firebase\firestore\dist\index.js`,
      "/repo/node_modules/@firebase/analytics/dist/index.js?commonjs-proxy",
    ] }),
  ]);
  assert.equal(actual.firestoreInEntry, true);
  assert.equal(actual.analyticsInEntry, true);
});

test("空の出力や解決できない静的参照先を測定成功と誤認しない", () => {
  assert.throws(() => inspectPublicStartup([]), /入口が見つかりません/);
  assert.throws(() => inspectPublicStartup([
    chunk("main.js", { entry: true, imports: ["missing.js"] }),
  ]), /静的参照先/);
});
