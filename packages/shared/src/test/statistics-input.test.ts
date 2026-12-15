// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, expectTypeOf, it } from "vitest";
import type { MatchRecord } from "../types";
import { collectTournamentStatisticsInput } from "../statistics-input.mjs";

const snapshot = await readFile(new URL("../../../../cloudflare-data/fixtures/sample-snapshot.json", import.meta.url), "utf8");

it.each([
  [0, 4, 1, 0, 1],
  [4, 0, 1, 1, 0],
  [0, 0, 0, 0, 0],
  [null, 0, 0, 0, 0],
  [undefined, 0, 0, 0, 0],
  [4, undefined, 0, 0, 0],
  [NaN, 0, 0, 0, 0],
  [Infinity, 0, 0, 0, 0],
  [0, -Infinity, 0, 0, 0],
] as const)("統計は0点と得点欠落を区別する: %s 対 %s", (left, right, count, wins, losses) => {
  const bundle = JSON.parse(snapshot);
  const beys = Array.from({ length: 3 }, () => ({ parts: ["sample"] }));
  bundle.tournament["bey-entries"] = { "0001": beys, "0002": beys };
  const match = bundle.matches[0];
  match["player-1-score"] = left;
  match["player-2-score"] = right;
  const input = collectTournamentStatisticsInput(bundle);
  expect(input["match-count"]).toBe(count);
  expect(input.entries.map(entry => entry.result)).toEqual([{ wins, losses }, { wins: losses, losses: wins }]);
});


it("集計に読み取り専用の試合一覧を渡せる", () => {
  type InputMatches = Parameters<typeof collectTournamentStatisticsInput>[0]["matches"];
  expectTypeOf<InputMatches>().toEqualTypeOf<readonly MatchRecord[]>();
  const bundle = JSON.parse(snapshot);
  const matches = Object.freeze(bundle.matches.map((match: MatchRecord) => Object.freeze({ ...match })));
  expect(collectTournamentStatisticsInput({ tournament: bundle.tournament, matches }))
    .toEqual(collectTournamentStatisticsInput(bundle));
});
