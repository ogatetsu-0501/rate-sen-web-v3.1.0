import { describe, expect, it } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { beyEntryGroups } from "../beyEntryOrder";

// 順位確定後も紙の総当たり表と同じ順序を使用します。
const tournament = {
  "participant-ids": ["c1", "b2", "a2", "b1", "a1", "extra"],
  "preliminary-league-count": 3,
  "preliminary-groups": { C: ["c1"], B: ["b1", "b2"], A: ["a1", "a2"] },
  "confirmed-preliminary-rankings": { A: ["a2", "a1"] },
} as TournamentRecord;
describe("ベイ登録の帳票順", () => {
  it("上位リーグから各選手枠順に並べ、未所属も残す", () => {
    const groups = beyEntryGroups(tournament, true);
    expect(groups.map(group => group.label)).toEqual(["エリートリーグ", "レギュラーリーグ", "オープンリーグ", "未所属"]);
    expect(groups.flatMap(group => group.playerIds)).toEqual(["a1", "a2", "b1", "b2", "c1", "extra"]);
  });
  it("旧画面と決勝のみの大会は従来の参加者順を維持する", () => {
    expect(beyEntryGroups(tournament, false).flatMap(group => group.playerIds)).toEqual(tournament["participant-ids"]);
    expect(beyEntryGroups({ ...tournament, "tournament-format": "tournament-only" }, true).flatMap(group => group.playerIds))
      .toEqual(tournament["participant-ids"]);
  });
});
