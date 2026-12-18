import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

// firebase.json は旧アプリの配備設定。QR 転送を上書きし得る通常の配備入口を検出する。
// シェル全体の解析や、実際の Hosting 転送先の検証ではない。
function usesFirebaseDeploy(source) {
  const commands = source.replace(/\\\r?\n/g, " ").replace(/^[ \t]*#.*$/gm, "");
  return /\bFirebaseExtended\/action-hosting-deploy@|\bfirebase(?:-tools)?(?:@[\w.-]+)?\s+(?:--?[\w-]+(?:[= ]\S+)?\s+)*deploy\b/i.test(commands);
}

test("旧 Hosting を再配備する直接コマンド・公式 Action を検出する", () => {
  for (const command of [
    "uses: FirebaseExtended/action-hosting-deploy@v0",
    "run: firebase deploy",
    "npx firebase-tools@15.25.1 deploy --only hosting:public",
    "firebase --project demo-test deploy --only hosting",
    "firebase " + "\\\n  deploy"
  ]) assert.ok(usesFirebaseDeploy(command), command);
  assert.equal(usesFirebaseDeploy("# firebase deploy\nfirebase emulators:start"), false);
  assert.equal(usesFirebaseDeploy("node scripts/reject-direct-deploy.mjs"), false);
});

test("QR 転送を維持するため、全 workflow と npm scripts に Firebase の直接配備入口を追加しない", async () => {
  const workflows = new URL("../../.github/workflows/", import.meta.url);
  const files = (await readdir(workflows)).filter(name => /\.ya?ml$/i.test(name));
  assert.ok(files.length > 0);
  for (const name of files) {
    assert.equal(usesFirebaseDeploy(await readFile(new URL(name, workflows), "utf8")), false, name);
  }
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  for (const [name, command] of Object.entries(pkg.scripts)) {
    assert.equal(usesFirebaseDeploy(command), false, name);
  }
});
