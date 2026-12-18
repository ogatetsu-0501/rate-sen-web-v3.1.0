import { PRELIMINARY_ROUND } from "@shared/constants";
import type { LoadedPersonalData } from "../../types";

export const personalResultsFixture: LoadedPersonalData = {
  playerId: "player-a",
  tournaments: [
    {
      index: {
        "tournament-id": "t-2",
        "tournament-name": "大会2",
        "held-on": "2026-10-02",
        month: "2026-10",
        "participant-ids": ["player-a", "player-b"],
        "top-four": ["player-a", "player-b"],
      },
      publicData: {
        "tournament-name": "大会2",
        "held-on": "2026-10-02",
        "participant-ids": ["player-a", "player-b"],
        "preliminary-league-count": 1,
        "preliminary-match-count": 1,
        "finals-advance-mode": "standard",
        "preliminary-groups": { A: ["player-a", "player-b"] },
        "group-janken-orders": {},
        "confirmed-preliminary-rankings": { A: ["player-a", "player-b"] },
        "preliminary-finalized-at": "2026-10-02T00:00:00.000Z",
        "placement-player-ids": ["player-a", "player-b"],
        matches: [
          {
            "match-id": "m-2q",
            "player-1-id": "player-a",
            "player-2-id": "player-b",
            phase: "qualifying",
            group: "A",
            round: PRELIMINARY_ROUND,
            "match-order": 1,
            "is-forfeit": false,
          },
          {
            "match-id": "m-2f",
            "player-1-id": "player-b",
            "player-2-id": "player-a",
            phase: "final",
            group: "",
            round: "決勝",
            "match-order": 2,
            "is-forfeit": false,
          },
        ],
        ratings: [
          { "player-id": "player-a", rating: 1540, "rating-change": 20 },
        ],
        "finalized-at": "2026-10-02T00:00:00.000Z",
        "created-at": "2026-10-02T00:00:00.000Z",
        "updated-at": "2026-10-02T00:00:00.000Z",
        revision: 1,
      },
      privateData: {
        results: {
          "m-2q": [4, 2],
          "m-2f": [4, 3],
        },
        "bey-entries": {
          "player-a": [
            { parts: ["blade-a", "ratchet-a", "bit-a"] },
            { parts: ["blade-b", "ratchet-b", "bit-b"] },
          ],
          "player-b": [
            { parts: ["opponent-only", "ratchet-z", "bit-z"] },
          ],
        },
      },
    },
    {
      index: {
        "tournament-id": "t-1",
        "tournament-name": "大会1",
        "held-on": "2026-09-01",
        month: "2026-09",
        "participant-ids": ["player-a", "player-c"],
        "top-four": ["player-c", "player-a"],
      },
      publicData: {
        "tournament-name": "大会1",
        "held-on": "2026-09-01",
        "participant-ids": ["player-a", "player-c"],
        "preliminary-league-count": 1,
        "preliminary-match-count": 1,
        "finals-advance-mode": "standard",
        "preliminary-groups": { A: ["player-a", "player-c"] },
        "group-janken-orders": {},
        "confirmed-preliminary-rankings": { A: ["player-c", "player-a"] },
        "preliminary-finalized-at": "2026-09-01T00:00:00.000Z",
        "placement-player-ids": ["player-c", "player-a"],
        matches: [
          {
            "match-id": "m-1",
            "player-1-id": "player-a",
            "player-2-id": "player-c",
            phase: "qualifying",
            group: "A",
            round: PRELIMINARY_ROUND,
            "match-order": 1,
            "is-forfeit": false,
          },
        ],
        ratings: [
          { "player-id": "player-a", rating: 1520, "rating-change": 20 },
        ],
        "finalized-at": "2026-09-01T00:00:00.000Z",
        "created-at": "2026-09-01T00:00:00.000Z",
        "updated-at": "2026-09-01T00:00:00.000Z",
        revision: 1,
      },
      privateData: {
        results: {
          "m-1": [4, 1],
        },
        "bey-entries": {
          "player-a": [
            { parts: ["blade-a", "ratchet-c", "bit-a"] },
          ],
          "player-c": [
            { parts: ["opponent-only", "ratchet-y", "bit-y"] },
          ],
        },
      },
    },
  ],
};
