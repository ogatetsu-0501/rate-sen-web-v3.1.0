import assert from "node:assert/strict";
import { test } from "node:test";
import { auditLocalNames } from "../audit-local-names.mjs";

test("変数・関数はcamelCase、定数・JSX・破棄用の名前は別に数える", () => {
  const result = auditLocalNames("Example.tsx", `
const MAX_COUNT = 12;
const { "player-id": playerId, legacy_key: legacyKey } = source;
const PlayerCount = memo(function PlayerCount({ maxCount }) {
  return <span>{maxCount}</span>;
});
function updateCount(_, nextCount) { return nextCount; }
const roster = { "player-id": playerId, legacy_key: legacyKey };
`);
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.counts, {
    camel: 6, constants: 1, components: 2, aliases: 0, discarded: 1, other: 0,
  });
});

test("分割代入・関数引数・変更できる大文字変数の表記違反を行付きで見つける", () => {
  const result = auditLocalNames("example.mjs", `const { "player-id": player_id } = source;
function update_count(next_count) {}
let RUNNING_STATE = 0;
const OddHelper = () => "not JSX";
`);
  assert.deepEqual(result.differences, [
    { name: "player_id", line: 1, role: "binding" },
    { name: "update_count", line: 2, role: "function" },
    { name: "next_count", line: 2, role: "parameter" },
    { name: "RUNNING_STATE", line: 3, role: "binding" },
    { name: "OddHelper", line: 4, role: "binding" },
  ]);
});

test("TSX外のコンポーネント読み込みと動的タグの例外を該当ファイルだけに限定する", () => {
  const build = "const { LeagueSheet, BadName } = await load();";
  assert.equal(auditLocalNames("scripts/print-smoke.mjs", build).counts.aliases, 1);
  assert.equal(auditLocalNames("scripts/another.mjs", build).counts.aliases, 0);
  assert.equal(auditLocalNames("scripts/print-smoke.mjs", build).counts.other, 1);
  const tag = 'function Panel({ as: Tag }) { return <Tag />; }';
  assert.equal(auditLocalNames("apps/workspace-web/src/components/WorkspaceLoadingPanel.tsx", tag).counts.aliases, 1);
  assert.equal(auditLocalNames("apps/workspace-web/src/components/Other.tsx", tag).counts.other, 1);
});
