import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import {
  buildParticipantRosterPages,
  buildParticipantRosterParticipants,
} from "../participantRoster";

function player(managementId: string, playerName: string): PlayerRecord {
  return {
    "management-id": managementId,
    "player-name": playerName,
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "2026-09-08T00:00:00.000Z",
    "updated-at": "2026-09-08T00:00:00.000Z",
  };
}

describe("participantRoster", () => {
  it("大会の参加者順を維持してブレーダーネームを名簿へ渡す", () => {
    const players = [
      player("p-1", "アルファ"),
      player("p-2", "ベータ"),
      player("p-3", "ガンマ"),
    ];

    const participants = buildParticipantRosterParticipants(
      ["p-3", "p-1", "p-2"],
      players,
    );

    expect(participants.map((participant) => participant["player-name"]))
      .toEqual(["ガンマ", "アルファ", "ベータ"]);
  });

  it("指定人数ごとに改ページし、最終ページを空欄行で補う", () => {
    const participants = [
      { "management-id": "p-1", "player-name": "A" },
      { "management-id": "p-2", "player-name": "B" },
      { "management-id": "p-3", "player-name": "C" },
    ];

    const pages = buildParticipantRosterPages(participants, 2);

    expect(pages).toHaveLength(2);
    expect(pages[0].rows).toHaveLength(2);
    expect(pages[1].rows).toHaveLength(2);
    expect(pages[1].rows[0]?.["player-name"]).toBe("C");
    expect(pages[1].rows[1]).toBeNull();
  });
});
