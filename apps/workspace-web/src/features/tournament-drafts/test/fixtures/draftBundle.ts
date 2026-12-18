import type { TournamentBundle } from "@workspace/types/workspaceType";

export function bundle(id: string, name: string): TournamentBundle {
  return {
    tournament: {
      "tournament-id": id, "tournament-name": name, "held-on": "2026-12-01",
      "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
      "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
      "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
      "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
    },
    matches: [],
  };
}
