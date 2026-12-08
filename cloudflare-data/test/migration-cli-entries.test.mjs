import assert from "node:assert/strict";
import { test } from "node:test";

const entries = [
  [
    "initial-migration",
    "parseMigrationArguments"
  ],
  [
    "initial-staged-backup",
    "collectInitialStagedSource"
  ],
  [
    "official-bootstrap",
    "inspectOfficialDeployment"
  ],
  [
    "official-static-migration",
    "buildOfficialAssets"
  ],
  [
    "player-auth-migration",
    "parsePlayerAuthMigrationArgs"
  ],
  [
    "player-auth-migration-apply",
    "parseApplyArguments"
  ],
  [
    "player-auth-migration-finish",
    "parseFinishArguments"
  ],
  [
    "static-migration",
    "planStaticMigration"
  ],
  [
    "static-r2-retirement",
    "planR2Retirement"
  ],
  [
    "bootstrap-worker",
    "assertBootstrapBackup"
  ]
];

test("一回限りの移行CLIは旧入口から同じ実装を参照し、読み込みだけでは実行しない", async () => {
  for (const [name, exported] of entries) {
    const entry = await import(`../${name}-cli.mjs`);
    const command = await import(`../migration/${name}-command.mjs`);
    assert.equal(typeof command[exported], "function", name);
    assert.equal(entry[exported], command[exported], name);
  }
});
