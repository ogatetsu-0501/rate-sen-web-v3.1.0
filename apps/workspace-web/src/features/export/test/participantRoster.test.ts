import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import {
  buildParticipantRosterParticipants,
  buildParticipantRosterRows,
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

  it("人数に関係なく21枠で作成し、22人目以降は名簿へ載せない", () => {
    const small = Array.from({ length: 17 }, (_, index) => ({
      "management-id": `p-${index + 1}`,
      "player-name": `P${index + 1}`,
    }));
    const large = Array.from({ length: 28 }, (_, index) => ({
      "management-id": `p-${index + 1}`,
      "player-name": `P${index + 1}`,
    }));

    const smallRows = buildParticipantRosterRows(small);
    const largeRows = buildParticipantRosterRows(large);

    expect(smallRows).toHaveLength(21);
    expect(smallRows[16]?.["player-name"]).toBe("P17");
    expect(smallRows[17]).toBeNull();
    expect(smallRows[20]).toBeNull();
    expect(largeRows).toHaveLength(21);
    expect(largeRows[20]?.["player-name"]).toBe("P21");
  });
});
