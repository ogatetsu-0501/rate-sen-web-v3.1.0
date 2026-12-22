import { describe, expect, it, vi } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { buildTournamentUpdateSubmission, prepareTournamentUpdate } from "../tournamentUpdateModel";

vi.mock("@core/validation", async (importOriginal) => ({
  ...await importOriginal<typeof import("@core/validation")>(),
  validateTournament: vi.fn(),
}));

const current: TournamentRecord = {
  "tournament-id": "t1", "tournament-name": "旧大会名", "held-on": "2026-12-08",
  "participant-ids": ["01", "02"], "tournament-format": "tournament-only",
  "tournament-seed-player-ids": ["01", "02"], "preliminary-league-count": 1, "preliminary-match-count": 0,
  "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
  "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
  "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
};
const draft: Parameters<typeof prepareTournamentUpdate>[0] = {
  currentTournament: current, editTournamentId: "t1", editName: " 新大会名 ", editHeldOn: "2026-12-08",
  editParticipantIds: ["01", "02"], editTournamentFormat: "tournament-only",
  editTournamentSeedPlayerIds: ["01", "02"], editLeagueCount: 1,
  editMatchCount: 0, editMatchCountsByLeagueSize: {}, editGroupAssignments: {},
  editFinalsMode: "standard", editFinalsCounts: {}, editFinalsThirdPlaceMatch: true,
  editCollectBeyData: true, editGrantsNextPlacementRatingProtection: false,
  editPlacements: [], ratingStates: {}, previousTournaments: [],
};

describe("大会編集の保存入力", () => {
  it("同じ選手をベスト4に複数指定できない", () => {
    expect(prepareTournamentUpdate({ ...draft, editPlacements: ["01", "01"] }))
      .toEqual({ error: "ベスト4に同じ選手を複数指定できません。" });
  });

  it.each([
    ["", "02", "", ""],
    ["01", "", "02", ""],
  ])("上位が未設定なら下位の選手を繰り上げずに案内する: %s / %s / %s / %s", (...editPlacements) => {
    expect(prepareTournamentUpdate({ ...draft, editPlacements }))
      .toEqual({ error: "ベスト4は1位から順に選択してください。" });
  });

  it.each([
    { editPlacements: ["", "", "", ""], expected: [] },
    { editPlacements: ["02", "", "", ""], expected: ["02"] },
    { editPlacements: ["02", "01", "", ""], expected: ["02", "01"] },
  ])("下位だけ未設定なら選択した順位を保つ: $editPlacements", ({ editPlacements, expected }) => {
    const prepared = prepareTournamentUpdate({ ...draft, editPlacements });
    if ("error" in prepared) throw Error(prepared.error);
    expect(prepared.nextTournament["placement-player-ids"]).toEqual(expected);
  });

  it("大会名だけ変える場合はシードを保ち、構成変更の確認は不要", () => {
    const prepared = prepareTournamentUpdate(draft);
    if ("error" in prepared) throw Error(prepared.error);
    const submission = buildTournamentUpdateSubmission(current, prepared);
    expect(submission.structureChanged).toBe(false);
    expect(submission.update["tournament-name"]).toBe("新大会名");
    expect(submission.update["tournament-seed-player-ids"]).toEqual(["01", "02"]);
  });

  it("3位決定戦の設定を変える場合は構成変更として扱う", () => {
    const prepared = prepareTournamentUpdate({ ...draft, editFinalsThirdPlaceMatch: false });
    if ("error" in prepared) throw Error(prepared.error);
    const submission = buildTournamentUpdateSubmission(current, prepared);
    expect(submission.structureChanged).toBe(true);
    expect(submission.update["finals-third-place-match"]).toBe(false);
  });
});

it.each([["01", ""], ["01", "01"], ["01", "別の選手"]])("修正時に不完全な枠 %j は勝手に作り直さず案内する", (...slots) => {
  expect(prepareTournamentUpdate({
    ...draft, editTournamentFormat: "league-and-tournament", editMatchCount: 1,
    editGroupAssignments: { A: slots },
  })).toEqual({ error: "参加者をA/B/C…の全ての枠へ1人ずつ配置してください。" });
});

it("修正時に実際の枠へ全員が入っていれば、保存入力で配置順を維持する", () => {
  const prepared = prepareTournamentUpdate({
    ...draft, editTournamentFormat: "league-and-tournament", editMatchCount: 1,
    editGroupAssignments: { A: ["02", "01"] },
  });
  if ("error" in prepared) throw Error(prepared.error);
  expect(prepared.nextTournament["preliminary-groups"]).toEqual({ A: ["02", "01"] });
});

it("レート優先方式の配置は大会名だけ変更しても保持し、方式変更のときだけ再生成する", () => {
  const priority = { ...current, "tournament-seed-slots": ["01", "02"] };
  const preserved = prepareTournamentUpdate({ ...draft, currentTournament: priority, editRatingPrioritySeeding: true });
  if ("error" in preserved) throw Error(preserved.error);
  expect(preserved.nextTournament["tournament-seed-slots"]).toEqual(["01", "02"]);
  expect(buildTournamentUpdateSubmission(priority, preserved).structureChanged).toBe(false);
  const changed = prepareTournamentUpdate({ ...draft, currentTournament: priority, editRatingPrioritySeeding: false });
  if ("error" in changed) throw Error(changed.error);
  expect(changed.nextTournament["tournament-seed-slots"]).toBeUndefined();
  expect(buildTournamentUpdateSubmission(priority, changed).structureChanged).toBe(true);
});
