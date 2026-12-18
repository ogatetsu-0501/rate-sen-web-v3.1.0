import { describe, expect, it } from "vitest";
import {
  countRepeatedPairs,
  makeTeamGrouping,
  sameDayPairFrequencies,
} from "../teamGrouping";
import type { TeamParticipant, TeamRound } from "../types";

const players: TeamParticipant[] = Array.from({ length: 12 }, (_, i) => ({
  id: `P${i + 1}`,
  name: `選手${i + 1}`,
}));
const day = "2026-10-28";
function asRound(teams: string[][], date = day): TeamRound {
  return { id: `round-${date}`, date, createdAt: `${date}T09:00:00+09:00`, teams };
}
function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
function ids(result: ReturnType<typeof makeTeamGrouping>): string[][] {
  return result.groups.map((team) => team.map((person) => person.id));
}

describe("random team grouping with same-day pair avoidance", () => {
  it("毎回全員を1回ずつ、人数差1以内でランダムに分ける", () => {
    const first = makeTeamGrouping(players, 3, day, [], seededRandom(1));
    const second = makeTeamGrouping(players, 3, day, [], seededRandom(2));
    for (const result of [first, second]) {
      expect(result.groups.map((group) => group.length)).toEqual([4, 4, 4]);
      expect(result.groups.flat().map((person) => person.id).sort()).toEqual(players.map((person) => person.id).sort());
      expect(result.repeatedPairs).toBe(0);
    }
    expect(ids(first)).not.toEqual(ids(second));
  });

  it("前回と同じ組だったペアの再登場をなるべく抑える", () => {
    const initial = makeTeamGrouping(players, 3, day, [], seededRandom(7));
    const history = [asRound(ids(initial))];
    const next = makeTeamGrouping(players, 3, day, history, seededRandom(8));
    const freq = sameDayPairFrequencies(history, day);
    expect(countRepeatedPairs(ids(initial), freq)).toBe(18);
    expect(next.repeatedPairs).toBeLessThan(18);
    expect(next.repeatedPairs).toBeLessThanOrEqual(3);
  });

  it("以前のレート方式の履歴でも同じ日のペアを数える", () => {
    const old: TeamRound = { ...asRound([["P1", "P2"], ["P3", "P4"]]), mode: "ranked" };
    expect(sameDayPairFrequencies([old], day).size).toBe(2);
    expect(sameDayPairFrequencies([old], "2026-10-29").size).toBe(0);
  });

  it("日が変われば前日の重複はペナルティにしない", () => {
    const previous = asRound([["P1", "P2"], ["P3", "P4"]], "2026-10-27");
    expect(makeTeamGrouping(players.slice(0, 4), 2, day, [previous], seededRandom(3)).repeatedPairs).toBe(0);
  });

  it("人数差を抑え、重複参加者・不正チーム数は拒否する", () => {
    const result = makeTeamGrouping(players.slice(0, 11), 3, day, [], seededRandom(3));
    expect(result.groups.map((group) => group.length)).toEqual([4, 4, 3]);
    expect(() => makeTeamGrouping(players, 13, day, [])).toThrow();
    expect(() => makeTeamGrouping([players[0], players[0]], 2, day, [])).toThrow();
  });

  it("2〜12チームかつ参加者数以内だけを受け付け、不正な数では乱数を消費しない", () => {
    for (let participantCount = 0; participantCount <= players.length; participantCount++) {
      const participants = players.slice(0, participantCount);
      for (const teamCount of [0, 1, 1.5, ...Array.from({ length: 12 }, (_, index) => index + 2), NaN, Infinity]) {
        let draws = 0;
        const draw = () => { draws++; return 0.25; };
        if (Number.isInteger(teamCount) && teamCount >= 2 && teamCount <= 12 && teamCount <= participantCount) {
          const result = makeTeamGrouping(participants, teamCount, day, [], draw);
          expect(result.groups).toHaveLength(teamCount);
          expect(result.groups.flat()).toHaveLength(participantCount);
          expect(draws).toBe(participantCount - 1);
        } else {
          expect(() => makeTeamGrouping(participants, teamCount, day, [], draw))
            .toThrow("チーム数は2〜12で、参加人数以下にしてください。");
          expect(draws).toBe(0);
        }
      }
    }
  });

  it.each([
    {
      label: "履歴なし",
      participantCount: 7,
      teamCount: 3,
      seed: 13,
      history: [],
      expected: [["P7", "P6", "P5"], ["P1", "P4"], ["P3", "P2"]],
      repeated: 0,
      draws: 6,
    },
    {
      label: "同日履歴あり",
      participantCount: 12,
      teamCount: 3,
      seed: 7,
      history: [asRound([["P1", "P2", "P3"], ["P4", "P5", "P6"], ["P7", "P8", "P9", "P10", "P11", "P12"]])],
      expected: [["P1", "P12", "P6", "P8"], ["P2", "P4", "P11", "P10"], ["P3", "P9", "P5", "P7"]],
      repeated: 3,
      draws: 17989,
    },
    {
      label: "重複を回避できない履歴",
      participantCount: 4,
      teamCount: 2,
      seed: 17,
      history: [asRound([["P1", "P2", "P3", "P4"]]), asRound([["P1", "P3"]])],
      expected: [["P1", "P4"], ["P2", "P3"]],
      repeated: 2,
      draws: 10129,
    },
  ])("乱数列が同じなら探索の結果と乱数消費を維持する: $label", (testCase) => {
    const random = seededRandom(testCase.seed);
    const participants = players.slice(0, testCase.participantCount);
    const before = JSON.stringify({ participants, history: testCase.history });
    let draws = 0;
    const result = makeTeamGrouping(participants, testCase.teamCount, day, testCase.history, () => {
      draws += 1;
      return random();
    });
    expect(ids(result)).toEqual(testCase.expected);
    expect(result.repeatedPairs).toBe(testCase.repeated);
    expect(draws).toBe(testCase.draws);
    expect(JSON.stringify({ participants, history: testCase.history })).toBe(before);
  });

  it("複数ラウンドの24名で交換の再評価後も編成と乱数消費を維持する", () => {
    const participants = Array.from({ length: 24 }, (_, index) => ({
      id: `P${index + 1}`,
      name: `選手${index + 1}`,
    }));
    const history = Array.from({ length: 5 }, (_, index) =>
      asRound(ids(makeTeamGrouping(participants, 4, day, [], seededRandom(19 + index)))),
    );
    const before = JSON.stringify({ participants, history });
    const random = seededRandom(7);
    let draws = 0;
    const result = makeTeamGrouping(participants, 4, day, history, () => {
      draws += 1;
      return random();
    });

    expect(ids(result)).toEqual([
      ["P13", "P19", "P2", "P20", "P9", "P23"],
      ["P16", "P14", "P1", "P12", "P5", "P10"],
      ["P15", "P18", "P7", "P24", "P6", "P21"],
      ["P3", "P11", "P8", "P4", "P17", "P22"],
    ]);
    expect(result.repeatedPairs).toBe(24);
    expect(countRepeatedPairs(ids(result), sameDayPairFrequencies(history, day))).toBe(24);
    expect(draws).toBe(65_716);
    expect(JSON.stringify({ participants, history })).toBe(before);
  });
});

it("日付未指定の案内も画面と同じチーム分け表記にする", () => {
  expect(() => makeTeamGrouping(players, 3, "", [])).toThrow("チーム分けの日付が指定されていません。");
});
