import assert from "node:assert/strict";
import { test } from "node:test";
import { readsConnectionKey } from "../check-workspace-connection.mjs";

for (const key of ["VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "VITE_STATIC_PLAYER_AUTH_ENABLED"]) {
  test(`管理画面の接続設定の直接参照を検出する: ${key}`, () => {
    assert.ok(readsConnectionKey("a.ts", `import.meta.env.${key}`));
    assert.ok(readsConnectionKey("a.tsx", `const view = <p>{env["${key}"]}</p>;`));
    assert.ok(readsConnectionKey("a.ts", `const { ${key}: value } = import.meta.env;`));
    assert.equal(readsConnectionKey("a.ts", `// env.${key}\ninterface Env { ${key}: string }`), false);
    assert.equal(readsConnectionKey("a.ts", `type Flag = typeof env.${key}; const label = "${key}";`), false);
    assert.equal(readsConnectionKey("a.ts", `env.${key}_OTHER`), false);
  });
}
