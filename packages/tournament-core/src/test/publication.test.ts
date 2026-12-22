import { describe, expect, it } from "vitest";
import { STATIC_DATA_PATHS } from "@shared/constants";
import type {
  MatchRecord,
  PartsData,
  PlayerRecord,
  PrivateDataKeyDocument,
  TournamentRecord,
} from "@shared/types";
import {
  approveTournamentPublication,
  buildFinalPublication,
  publishedTournamentBundles,
  saveManagedTournament,
} from "../publication";
import type { ManagedTournamentPublication } from "../types/publicationType";

const KEY_DOCUMENT: PrivateDataKeyDocument = {
  "active-key-id": "private-v1",
  keys: { "private-v1": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
  "updated-at": "2026-11-12T00:00:00Z",
};
const PARTS: PartsData = { version: 1, "updated-at": "", categories: [], parts: [] };
const TIMESTAMP = "2026-11-12T00:00:00Z";

/** 大会を2件作り、異なる管理者による公開後も双方が統計に残ることを検証します。 */
function player(id: string): PlayerRecord {
  return {
    "management-id": id,
    "player-name": id,
    "login-id": "",
    "firebase-uid": "",
    "is-anonymous": false,
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "2026-01-01",
    "updated-at": TIMESTAMP,
  };
}

function tournament(id: string, date: string, owner: string, finalized: boolean): TournamentRecord {
  return {
    "tournament-id": id,
    "tournament-name": id,
    "created-by-uid": owner,
    "owner-uid": owner,
    "manager-uids": [],
    "held-on": date,
    "participant-ids": ["p1", "p2"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["p1", "p2"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": TIMESTAMP,
    "placement-player-ids": ["p1", "p2"],
    "bey-entries": {},
    "collect-bey-data": false,
    "finalized-at": finalized ? TIMESTAMP : "",
    "created-at": TIMESTAMP,
    "updated-at": TIMESTAMP,
    revision: 1,
  };
}

function match(id: string, firstScore: number, secondScore: number): MatchRecord {
  return {
    "match-id": id,
    "player-1-management-id": "p1",
    "player-2-management-id": "p2",
    "player-1-score": firstScore,
    "player-2-score": secondScore,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": TIMESTAMP,
    "updated-at": TIMESTAMP,
  };
}

function initialRecord(id: string, date: string, owner: string, finalized = true) {
  const bundle = { tournament: tournament(id, date, owner, finalized), matches: [match(id, 4, 2)] };
  return saveManagedTournament(null, bundle, 0);
}

describe("大会別保存と最終公開", () => {
  it("保存だけでは公開済みの大会結果を変更しない", () => {
    const first = initialRecord("t-1", "2026-10-01", "admin-a");
    const publicVersion = approveTournamentPublication(first, 1);
    const draft = structuredClone(first.saved);
    draft.tournament["tournament-name"] = "修正後";
    const saved = saveManagedTournament(publicVersion, draft, 1);
    expect(saved.saved.tournament["tournament-name"]).toBe("修正後");
    expect(saved.published?.tournament["tournament-name"]).toBe("t-1");
    expect(saved["published-revision"]).toBe(1);
    expect(saved["saved-revision"]).toBe(2);
  });

  it("公開ボタンは保存した最新リビジョンだけを承認する", () => {
    const first = initialRecord("t-1", "2026-10-01", "admin-a");
    expect(() => approveTournamentPublication(first, 0)).toThrow("別の変更");
    const published = approveTournamentPublication(first, 1);
    expect(published["published-revision"]).toBe(1);
    expect(published.published?.tournament["tournament-name"]).toBe("t-1");
  });

  it("未確定の大会は管理用に保存できるが公開はできない", () => {
    const draft = initialRecord("t-2", "2026-10-02", "admin-a", false);
    expect(draft.published).toBeNull();
    expect(() => approveTournamentPublication(draft, 1)).toThrow("確定");
    expect(publishedTournamentBundles([draft])).toEqual([]);
  });

  it("古い改訂番号・不正な大会ID・重複IDを拒否する", () => {
    const initial = initialRecord("t-1", "2026-10-01", "admin-a");
    expect(() => saveManagedTournament(initial, initial.saved, 0)).toThrow("別の管理者");
    const invalid = structuredClone(initial.saved);
    invalid.tournament["tournament-id"] = "t-other";
    expect(() => saveManagedTournament(initial, invalid, 1)).toThrow("大会ID");
    const published = approveTournamentPublication(initial, 1);
    expect(() => publishedTournamentBundles([published, published])).toThrow("重複");
  });

  it("全管理者の公開大会からレート・大会履歴・統計を一括生成する", async () => {
    const approvedA = approveTournamentPublication(
      initialRecord("t-a", "2026-10-01", "admin-a"),
      1,
    );
    const approvedB = approveTournamentPublication(
      initialRecord("t-b", "2026-11-01", "admin-b"),
      1,
    );
    const notPublished = initialRecord("t-hidden", "2026-11-02", "admin-c");
    const output = await buildFinalPublication({
      records: [approvedB, approvedA, notPublished],
      players: [player("p1"), player("p2")],
      parts: PARTS,
      keyDocument: KEY_DOCUMENT,
      notices: [],
      generatedAt: TIMESTAMP,
    });
    const index = JSON.parse(output.files[STATIC_DATA_PATHS.tournamentIndex]) as {
      tournaments: Array<{ "tournament-id": string }>;
    };
    const stats = JSON.parse(output.files[STATIC_DATA_PATHS.statistics]) as {
      tournaments: unknown[];
      months: unknown[];
    };

    expect(output["published-tournament-ids"]).toEqual(["t-a", "t-b"]);
    expect(index.tournaments.map((item) => item["tournament-id"])).toEqual(["t-b", "t-a"]);
    expect(stats.tournaments).toHaveLength(2);
    expect(stats.months).toHaveLength(2);
    expect(output["rating-state"]["last-tournament-id"]).toBe("t-b");
    expect(output.files[STATIC_DATA_PATHS.notices]).toContain('"notices":[]');
    expect(JSON.stringify(index)).not.toContain("t-hidden");
    expect(output.files[STATIC_DATA_PATHS.ratingState]).toContain('"players"');
  });

  it("過去大会が修正されると後続大会を含めたレートを再計算する", async () => {
    const first = approveTournamentPublication(
      initialRecord("t-a", "2026-10-01", "admin-a"),
      1,
    );
    const second = approveTournamentPublication(
      initialRecord("t-b", "2026-11-01", "admin-b"),
      1,
    );
    const original = await buildFinalPublication({
      records: [first, second],
      players: [player("p1"), player("p2")],
      parts: PARTS,
      keyDocument: KEY_DOCUMENT,
      notices: [],
      generatedAt: TIMESTAMP,
    });
    const nextDraft = structuredClone(first.saved);
    nextDraft.matches = [match("t-a", 2, 4)];
    const corrected = approveTournamentPublication(
      saveManagedTournament(first, nextDraft, 1),
      2,
    );
    const after = await buildFinalPublication({
      records: [corrected, second],
      players: [player("p1"), player("p2")],
      parts: PARTS,
      keyDocument: KEY_DOCUMENT,
      notices: [],
      generatedAt: TIMESTAMP,
    });
    expect(after["rating-state"].players.p1.rating)
      .not.toBe(original["rating-state"].players.p1.rating);
    expect(after["published-tournament-ids"]).toEqual(["t-a", "t-b"]);
  });
});
