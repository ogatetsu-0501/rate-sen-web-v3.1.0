import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import {
  buildParticipantRosterParticipants,
  buildParticipantRosterRows,
  buildSelectedRosterParticipants,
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

  it("帳票出力は選手一覧順で選択済みだけを表示し、一覧にないIDは載せない", () => {
    const players = [player("p-1", "アルファ"), player("p-2", "ベータ"), player("p-3", "ガンマ")];
    expect(buildSelectedRosterParticipants(players, new Set(["p-3", "missing", "p-1"]))).toEqual([
      { "management-id": "p-1", "player-name": "アルファ" },
      { "management-id": "p-3", "player-name": "ガンマ" },
    ]);
    expect(buildSelectedRosterParticipants(players, new Set())).toEqual([]);
  });

  it("21枠と重複IDの並びを保ち、枠外を含む最後の名前を参照する", () => {
    const players = [
      player("p-1", "旧名"),
      player("p-1", "仮名"),
      ...Array.from({ length: 24 }, (_, index) => player(`p-${index + 2}`, `選手${index + 2}`)),
      player("p-1", "確定名"),
    ];
    const ids = new Set(players.map(row => row["management-id"]));
    const participants = buildSelectedRosterParticipants(players, ids);
    expect(participants).toHaveLength(21);
    expect(participants.slice(0, 3)).toEqual([
      { "management-id": "p-1", "player-name": "確定名" },
      { "management-id": "p-1", "player-name": "確定名" },
      { "management-id": "p-2", "player-name": "選手2" },
    ]);
    expect(participants.at(-1)?.["management-id"]).toBe("p-20");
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
