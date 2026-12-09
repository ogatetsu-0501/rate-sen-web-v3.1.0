import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import type { StoredTournamentDraft } from "@workspace/features/tournament-drafts/types";
import { summarizeMasterDraft, summarizeTournamentDraft } from "../draftListPresentation";
import type { DraftMetadata, MasterDraftValue } from "../types";

const metadata = {
  version: 1,
  "base-revision": 12,
  "base-target-key": "fixture-comparison",
  "saved-at": "2026-12-01T12:00:00Z",
  "draft-token": "fixture-token",
  payload: "fixture-not-for-the-list",
} satisfies DraftMetadata;
const player: PlayerRecord = {
  "management-id": "fixture-player",
  "player-name": "合成選手",
  "login-id": "fixture-login",
  "firebase-uid": "fixture-uid",
  "is-login-enabled": true,
  "is-active": true,
  "is-anonymous": false,
  "is-rating-participant": true,
  "created-at": "",
  "updated-at": "",
};

describe("下書き一覧の表示項目", () => {
  const cases: { id: string; value: MasterDraftValue; name: string; heldOn: string }[] = [
    { id: "fixture-player", value: { kind: "player", "base-player-key": "fixture-v1", player }, name: "合成選手", heldOn: "" },
    { id: "fixture-player", value: { kind: "player", "base-player-key": "fixture-v1", player: null }, name: "削除予定：fixture-player", heldOn: "" },
    { id: "fixture-notice", value: { kind: "notice", notice: { "notice-id": "fixture-notice", title: "合成のお知らせ", "published-on": "2026-12-01", url: "", "created-at": "", "updated-at": "" } }, name: "合成のお知らせ", heldOn: "2026-12-01" },
    { id: "fixture-notice", value: { kind: "notice", notice: null }, name: "削除予定：fixture-notice", heldOn: "" },
    { id: "master", value: { kind: "parts", parts: { version: 1, "updated-at": "", categories: [], parts: [] } }, name: "パーツマスター", heldOn: "" },
  ];
  it.each(cases)("マスターの $name は原本を含まずトークンを維持する", ({ id, value, name, heldOn }) => {
    expect(summarizeMasterDraft({ document: { ...metadata, "record-id": id }, value })).toStrictEqual({
      id, name, heldOn, savedAt: metadata["saved-at"], token: metadata["draft-token"],
    });
  });

  it("大会は開催日と保存時刻を区別し、原本や試合を渡さない", () => {
    const draft: StoredTournamentDraft = {
      document: { ...metadata, "tournament-id": "fixture-tournament" },
      bundle: {
        tournament: {
          "tournament-id": "fixture-tournament", "tournament-name": "合成大会", "held-on": "2026-11-30",
          "participant-ids": ["fixture-player"], "preliminary-league-count": 1, "preliminary-match-count": 1,
          "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
          "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
          "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
        },
        matches: [],
      },
    };
    expect(summarizeTournamentDraft(draft)).toStrictEqual({
      id: "fixture-tournament", name: "合成大会", heldOn: "2026-11-30",
      savedAt: "2026-12-01T12:00:00Z", token: "fixture-token",
    });
  });
});
