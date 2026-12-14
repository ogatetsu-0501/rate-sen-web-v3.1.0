import { afterEach, describe, expect, it, vi } from "vitest";
import type { TournamentRecord, MatchRecord, RatingReplayPrefixTournament } from "@shared/types";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { calculateTournamentRatingPeriod, createInitialRatingState, privateRatingChangesByMatch as indexChanges } from "@core/index";
import { privateRatingChangesByMatch as ratingChanges } from "@core/rating";
import { privateRatingChangesByMatch as staticChanges } from "@core/static-data";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";
import { recalculateWorkspaceRating } from "../ratingWorkspace";

function recalculateWorkspaceData(source: WorkspaceData): WorkspaceData {
  return { ...source, ...recalculateWorkspaceRating(source) };
}

// 実際の選手情報を使用しない合成大会です。
const players = ["0001", "0002", "0003"].map(id => workspacePlayer(id, id, {
  "created-at": "2026-01-01T00:00:00Z",
  "updated-at": "2026-01-01T00:00:00Z",
}));

function bundle(id: string, date: string, reverse = false): TournamentBundle {
  const timestamp = date + "T00:00:00Z";
  const tournament: TournamentRecord = {
    "tournament-id": id, "tournament-name": id, "held-on": date,
    "participant-ids": ["0001", "0002"], "preliminary-league-count": 1,
    "preliminary-match-count": 1, "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["0001", "0002"] }, "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": timestamp, "placement-player-ids": [],
    "bey-entries": {}, "finalized-at": timestamp, "created-at": timestamp,
    "updated-at": timestamp, revision: 1,
  };
  const match: MatchRecord = {
    "match-id": id + "-match", "player-1-management-id": "0001", "player-2-management-id": "0002",
    "player-1-score": reverse ? 2 : 4, "player-2-score": reverse ? 4 : 2,
    "round-name": PRELIMINARY_ROUND, "group-name": "A", "is-forfeit": false,
    "match-order": 1, status: "completed", "created-at": timestamp, "updated-at": timestamp,
  };
  return { tournament, matches: [match] };
}

function workspace(tournaments: TournamentBundle[]): WorkspaceData {
  return { players, tournaments, notices: [], "rating-state": null };
}

describe("管理画面の共通レート計算", () => {
  it("2026年度の既存大会順計算と一致する", () => {
    const first = bundle("first", "2026-09-12");
    const second = bundle("second", "2026-11-10", true);
    const legacyFirst = calculateTournamentRatingPeriod(players, first.tournament, first.matches, {});
    const legacySecond = calculateTournamentRatingPeriod(players, second.tournament, second.matches, legacyFirst["next-states"]);
    const result = recalculateWorkspaceData(workspace([second, first]));
    expect(result["rating-state"]?.players).toEqual(legacySecond["next-states"]);
    expect(result["rating-state"]?.["last-tournament-id"]).toBe("second");
    expect(result.tournaments[0].tournament["public-ratings"]).toEqual(legacySecond["public-ratings"]);
  });

  it("2027年4月に初期状態へ戻す", () => {
    const first = bundle("legacy", "2027-03-31");
    const next = bundle("new-season", "2027-04-01", true);
    const result = recalculateWorkspaceData(workspace([first, next]));
    const fresh = recalculateWorkspaceData(workspace([next]));
    expect(result["rating-state"]?.players).toEqual(fresh["rating-state"]?.players);
    expect(result["rating-state"]?.players["0003"]).toEqual(createInitialRatingState());
  });

  it("既存の試合別変動の入口を維持する", () => {
    expect(indexChanges).toBe(ratingChanges);
    expect(staticChanges).toBe(ratingChanges);
    expect(ratingChanges(undefined)).toEqual({});
  });

  it("試合別変動を大会レートと同じ計算から生成する", () => {
    const first = bundle("first", "2026-09-12");
    const result = recalculateWorkspaceData(workspace([first]));
    const changes = result.tournaments[0]["rating-changes-by-match"]?.["first-match"];
    const ratings = result.tournaments[0].tournament["public-ratings"];
    expect(changes?.["0001"]).toBeGreaterThan(0);
    expect(changes?.["0002"]).toBeLessThan(0);
    expect(changes?.["0001"]).toBe(ratings?.find(rating => rating["player-id"] === "0001")?.["rating-change"]);
    expect(changes?.["0002"]).toBe(ratings?.find(rating => rating["player-id"] === "0002")?.["rating-change"]);
    expect(first["rating-changes-by-match"]).toBeUndefined();
  });
});


describe("Cloudflare差分計算", () => {
  afterEach(() => vi.unstubAllEnvs());

  function calculate(source: WorkspaceData) {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://preview.example.workers.dev");
    return recalculateWorkspaceData(source);
  }

  function initial(tournaments: TournamentBundle[]): WorkspaceData {
    return { ...workspace(tournaments), "rating-replay-history": { version: 1, checkpoints: [], resets: [] } };
  }

  it("保存済み大会を維持し追加大会だけを計算する", () => {
    const before = calculate(initial([bundle("a", "2026-11-01")]));
    const next = calculate({ ...before, tournaments: [...before.tournaments, bundle("b", "2026-12-01")] });
    expect(next.tournaments[0]).toEqual(before.tournaments[0]);
    expect(next["rating-replay-history"]?.checkpoints[0]).toEqual(before["rating-replay-history"]?.checkpoints[0]);
    expect(next.tournaments[1].tournament["public-ratings"]).toBeDefined();
    expect(next["rating-state"]?.["last-tournament-id"]).toBe("b");
  });

  it("過去大会修正時に後続大会を計算し直す", () => {
    const before = calculate(initial([bundle("a", "2026-09-01"), bundle("b", "2026-10-01"), bundle("c", "2026-11-01")]));
    const changed = bundle("b", "2026-10-01", true);
    changed.tournament.revision = 2;
    const next = calculate({ ...before, tournaments: [before.tournaments[0], changed, before.tournaments[2]] });
    expect(next.tournaments[0]).toEqual(before.tournaments[0]);
    expect(next["rating-replay-history"]?.checkpoints[0]).toEqual(before["rating-replay-history"]?.checkpoints[0]);
    expect(next.tournaments[2].tournament["public-ratings"]).not.toEqual(before.tournaments[2].tournament["public-ratings"]);
  });

  it("4月1日には自動リセットせず不参加選手の状態を維持する", () => {
    const before = calculate(initial([bundle("a", "2027-03-31")]));
    const next = calculate({ ...before, tournaments: [...before.tournaments, bundle("b", "2027-04-01", true)] });
    const fresh = calculate(initial([bundle("b", "2027-04-01", true)]));
    expect(next["rating-state"]?.players["0001"]).not.toEqual(fresh["rating-state"]?.players["0001"]);
    expect(next["rating-state"]?.players["0003"]).toEqual(before["rating-state"]?.players["0003"]);
  });

  it("手動リセット後は以前の大会を修正しても初期状態から計算する", () => {
    const source = initial([bundle("a", "2026-09-01"), bundle("b", "2026-11-01")]);
    source["rating-replay-history"]!.resets = [{ "reset-id": "reset-1", "held-on": "2026-10-01", "created-at": "2026-10-01T00:00:00Z" }];
    const before = calculate(source);
    const changed = bundle("a", "2026-09-01", true);
    changed.tournament.revision = 2;
    const next = calculate({ ...before, tournaments: [changed, before.tournaments[1]] });
    expect(next["rating-state"]?.players).toEqual(before["rating-state"]?.players);
  });

  it("最後のイベントがリセットでも、最後の確定大会IDと確定済み履歴を維持する", () => {
    const source = initial([bundle("last", "2026-09-01")]);
    source["rating-replay-history"]!.resets = [{ "reset-id": "after", "held-on": "2026-10-01", "created-at": "2026-10-01T00:00:00Z" }];
    const before = calculate(source);
    const again = calculate(before);
    expect(again["rating-state"]?.["last-tournament-id"]).toBe("last");
    expect(again["rating-replay-history"]).toEqual(before["rating-replay-history"]);
  });

  it("同日の番号型IDは大会イベント順で扱い、未確定大会を最後のIDにしない", () => {
    const first = bundle("10", "2026-12-01");
    const last = bundle("2", "2026-12-01", true);
    const pending = bundle("fixture-pending", "2026-12-02");
    pending.tournament["finalized-at"] = "";
    const source = initial([last, pending, first]);
    const before = structuredClone(source);
    const result = calculate(source);
    expect(result["rating-state"]?.["last-tournament-id"]).toBe("2");
    expect(result["rating-replay-history"]?.checkpoints).toHaveLength(2);
    expect(source).toEqual(before);
  });

  it("確定大会が要約だけなら最後の大会IDを空欄にし、保存済み履歴は保持する", () => {
    const source = initial([bundle("fixture-summary", "2026-12-01")]);
    const saved = calculate(source);
    const t = saved.tournaments[0].tournament;
    const prefix: RatingReplayPrefixTournament[] = [{
      "tournament-id": t["tournament-id"], "held-on": t["held-on"], "created-at": t["created-at"],
      "finalized-at": t["finalized-at"], "participant-ids": t["participant-ids"], revision: t.revision,
    }];
    const compact = calculate({ ...saved, tournaments: [], "rating-replay-prefix": prefix });
    expect(compact["rating-state"]?.["last-tournament-id"]).toBe("");
    expect(compact["rating-state"]?.players).toEqual(saved["rating-state"]?.players);
    expect(compact["rating-replay-history"]).toEqual(saved["rating-replay-history"]);
  });

  it("リセットのみの履歴は最後の大会IDを空欄にする", () => {
    const source = initial([]);
    source["rating-replay-history"]!.resets = [{ "reset-id": "only", "held-on": "2026-10-01", "created-at": "2026-10-01T00:00:00Z" }];
    const result = calculate(calculate(source));
    expect(result["rating-state"]?.["last-tournament-id"]).toBe("");
    expect(result["rating-replay-history"]?.checkpoints).toHaveLength(1);
  });

  it("最終参加日を大会チェックポイントに保持し、別主催者の大会を挟んでも引き継ぐ", () => {
    // 選手0001が参加しない大会を挟み、過去大会のチェックポイントから日付を復元します。
    const first = bundle("first", "2026-09-01");
    const other = bundle("other", "2026-10-01");
    other.tournament["participant-ids"] = ["0003"];
    other.matches = [];
    const before = calculate(initial([first, other]));
    expect(before["rating-state"]?.players["0001"]["last-participated-on"]).toBe("2026-09-01");
    expect(before["rating-replay-history"]?.checkpoints[1].players["0001"]["last-participated-on"]).toBe("2026-09-01");

    // 共通形式の履歴をそのまま引き継ぎ、新しい大会だけを計算します。
    const next = calculate({ ...before, tournaments: [...before.tournaments, bundle("next", "2026-11-01")] });
    expect(next["rating-replay-history"]?.checkpoints.slice(0, 2)).toEqual(before["rating-replay-history"]?.checkpoints);
    expect(next["rating-state"]?.players["0001"]["last-participated-on"]).toBe("2026-11-01");

    // 移行時に補完済みのはずの日付が欠落した場合は、通常計算で修復しません。
    const invalidHistory = structuredClone(before["rating-replay-history"]!);
    delete invalidHistory.checkpoints[0].players["0001"]["last-participated-on"];
    expect(() => calculate({ ...before, "rating-replay-history": invalidHistory })).toThrow("最終参加日");

  });

  it.each([
    { description: "接続先未設定", endpoint: undefined, auth: "true", usesStatic: false },
    { description: "接続先が空文字", endpoint: "", auth: "true", usesStatic: false },
    { description: "接続先が空白のみ", endpoint: "  ", auth: "true", usesStatic: true },
    { description: "静的な閲覧専用", endpoint: "https://fixture.invalid", auth: "false", usesStatic: true },
    { description: "静的な編集可能", endpoint: "  https://fixture.invalid  ", auth: "true", usesStatic: true },
  ])("$description では管理画面と同じ方式を使い、旧計算へ誤って切り替えない", ({ endpoint, auth, usesStatic }) => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", endpoint);
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", auth);
    const source = workspace([bundle("fixture-mode", "2026-09-01")]);
    if (usesStatic) {
      expect(() => recalculateWorkspaceData(source)).toThrow("確定済みレート履歴");
      expect(recalculateWorkspaceData(workspace([]))["rating-replay-history"]?.checkpoints).toEqual([]);
    } else {
      expect(recalculateWorkspaceData(source)["rating-state"]?.["last-tournament-id"]).toBe("fixture-mode");
      expect(recalculateWorkspaceData(workspace([]))["rating-replay-history"]).toBeUndefined();
    }
  });

  it("既存大会の計算履歴がない場合は再計算を拒否する", () => {
    expect(() => calculate(workspace([bundle("legacy", "2026-09-01")]))).toThrow("確定済みレート履歴");
  });
});


describe("軽量公開計算", () => {
  it("先頭大会を要約だけで照合しても、全原本と同じレート・履歴・試合変動を返す", () => {
    const a = bundle("a", "2026-09-01");
    const b = bundle("b", "2026-10-01");
    const c = bundle("c", "2026-11-01", true);
    const before = recalculateWorkspaceData({ ...workspace([a, b, c]), "rating-replay-history": { version: 1, checkpoints: [], resets: [] } });
    const changed = bundle("c", "2026-11-01");
    changed.tournament.revision = 2;
    const full = recalculateWorkspaceData({ ...before, tournaments: [a, b, changed] });
    const prefix: RatingReplayPrefixTournament[] = [a, b].map(({ tournament: t }) => ({
      "tournament-id": t["tournament-id"], "held-on": t["held-on"], "created-at": t["created-at"],
      "finalized-at": t["finalized-at"], "participant-ids": t["participant-ids"], revision: t.revision,
    }));
    const compact = recalculateWorkspaceData({ ...before, tournaments: [changed], "rating-replay-prefix": prefix });
    expect(compact["rating-state"]?.players).toEqual(full["rating-state"]?.players);
    expect(compact["rating-state"]?.["last-tournament-id"]).toBe("c");
    expect(compact["rating-replay-history"]).toEqual(full["rating-replay-history"]);
    expect(compact.tournaments).toEqual([full.tournaments[2]]);
    const missingDate = structuredClone(before["rating-replay-history"]!);
    delete missingDate.checkpoints[0].players["0001"]["last-participated-on"];
    expect(() => recalculateWorkspaceData({
      ...before, tournaments: [changed], "rating-replay-prefix": prefix, "rating-replay-history": missingDate,
    })).toThrow("最終参加日");
    const invalid = prefix.map(item => ({ ...item, revision: 99 }));
    expect(() => recalculateWorkspaceData({ ...before, tournaments: [changed], "rating-replay-prefix": invalid })).toThrow("要約");
  });
});
