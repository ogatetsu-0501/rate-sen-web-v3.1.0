import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderFixturePdf } from "../print-smoke-output.mjs";

for (const { outcomes, expected, calls } of [
  { outcomes: ["pdf"], calls: 1 },
  { outcomes: ["missing", "pdf"], calls: 2 },
  { outcomes: ["missing", "missing"], expected: /baseline synthetic, Chrome PDF attempt 2\/2: Chrome exited 0.*synthetic stderr/, calls: 2 },
  { outcomes: ["empty"], expected: /empty or non-file PDF/, calls: 1 },
  { outcomes: ["exit"], expected: /Chrome failed \(7\).*synthetic stderr/, calls: 1 },
]) {
  test(`合成Chrome: ${outcomes.join(" → ")}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "beyrate-print-output-test-"));
    try {
      const profiles = [];
      const outputs = [];
      const result = renderFixturePdf({
        chrome: "synthetic-chrome", stem: join(dir, "fixture"), webPage: join(dir, "fixture.html"),
        label: "baseline synthetic",
        async run(chrome, args, options) {
          assert.equal(chrome, "synthetic-chrome");
          assert.deepEqual(options, { timeout: 35000 });
          assert.ok(args.at(-1).endsWith("/fixture.html"));
          profiles.push(args.find(arg => arg.startsWith("--user-data-dir=")));
          const output = args.find(arg => arg.startsWith("--print-to-pdf=")).slice("--print-to-pdf=".length);
          outputs.push(output);
          const outcome = outcomes[outputs.length - 1];
          assert.ok(outcome, "unexpected retry");
          const stderr = "synthetic stderr";
          if (outcome === "exit") throw Object.assign(new Error("synthetic exit"), { code: 7, stderr });
          if (outcome === "pdf" || outcome === "empty") await writeFile(output, outcome === "pdf" ? "%PDF synthetic" : "");
          return { stderr };
        },
      });
      if (expected) await assert.rejects(result, expected);
      else assert.equal(await readFile(await result, "utf8"), "%PDF synthetic");
      assert.equal(outputs.length, calls);
      assert.equal(new Set(outputs).size, calls);
      assert.equal(new Set(profiles).size, calls);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
