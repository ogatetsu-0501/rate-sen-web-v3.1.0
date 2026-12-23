import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { TournamentBeyEntries, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { ensureNextFinalMatch } from "@workspace/lib/finalsProgression";
import { createPreliminaryMatches, participantKey, placementIdsForParticipants } from "./tournamentEditingModel";
import type { TournamentUpdateInput } from "./types";

/** 画面の確認と適用側で、同じ条件から試合を再生成するかを判断します。 */
export function tournamentStructureChanged(current: TournamentRecord, input: TournamentUpdateInput): boolean {
  const hasChangedParticipants = participantKey(current["participant-ids"])
    !== participantKey(input["participant-ids"]);
  const currentTournamentFormat = current["tournament-format"] ?? "league-and-tournament";
  const hasChangedFormat = currentTournamentFormat !== input["tournament-format"];
  const hasChangedSeed = (current["tournament-seed-player-ids"] ?? []).join(":")
    !== input["tournament-seed-player-ids"].join(":")
    || JSON.stringify(current["tournament-seed-slots"]) !== JSON.stringify(input["tournament-seed-slots"]);
  const hasChangedLeagueCount = current["preliminary-league-count"]
    !== input["preliminary-league-count"];
  const hasChangedMatchCount = current["preliminary-match-count"]
    !== input["preliminary-match-count"]
    || JSON.stringify(current["preliminary-match-counts-by-league-size"] ?? {})
      !== JSON.stringify(input["preliminary-match-counts-by-league-size"]);
  const hasChangedFinalsMode = current["finals-advance-mode"]
    !== input["finals-advance-mode"];
  const hasChangedFinalsAdvanceCounts = JSON.stringify(current["finals-advance-counts"] ?? {})
    !== JSON.stringify(input["finals-advance-counts"] ?? {});
  const hasChangedThirdPlace = (current["finals-third-place-match"] !== false)
    !== input["finals-third-place-match"];
  const hasChangedGroupAssignments = PRELIMINARY_GROUPS.some((groupName) => {
    return (current["preliminary-groups"][groupName] ?? []).join(":")
      !== (input["preliminary-groups"][groupName] ?? []).join(":");
  });
  return hasChangedFormat
    || hasChangedSeed
    || hasChangedParticipants
    || hasChangedLeagueCount
    || hasChangedMatchCount
    || hasChangedFinalsMode
    || hasChangedFinalsAdvanceCounts
    || hasChangedThirdPlace
    || hasChangedGroupAssignments;
}

export function buildEditedTournamentBundle(
  targetBundle: TournamentBundle,
  input: TournamentUpdateInput,
  timestamp: string,
  structureChanged: boolean,
): TournamentBundle {
  if (structureChanged) {
    const retainedBeyEntries: TournamentBeyEntries = {};
    for (const playerId of input["participant-ids"]) {
      const existingBeys = targetBundle.tournament["bey-entries"][playerId];
      if (!existingBeys) {
        continue;
      }
      retainedBeyEntries[playerId] = existingBeys.map((bey) => ({
        parts: [...bey.parts],
      }));
    }
    const resetTournament: TournamentRecord = {
      ...targetBundle.tournament,
      "tournament-name": input["tournament-name"],
      "held-on": input["held-on"],
      "participant-ids": [...input["participant-ids"]],
      "tournament-format": input["tournament-format"],
      "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
      "tournament-seed-slots": input["tournament-seed-slots"]?.slice(),
      "preliminary-league-count": input["preliminary-league-count"],
      "preliminary-match-count": input["preliminary-match-count"],
      "preliminary-match-counts-by-league-size": structuredClone(
        input["preliminary-match-counts-by-league-size"],
      ),
      "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
      "finals-advance-mode": input["finals-advance-mode"],
      "finals-advance-counts": input["finals-advance-counts"],
      "finals-third-place-match": input["finals-third-place-match"],
      "collect-bey-data": input["collect-bey-data"],
      "preliminary-groups": Object.fromEntries(
        PRELIMINARY_GROUPS.map((groupName) => [
          groupName,
          [...(input["preliminary-groups"][groupName] ?? [])],
        ]),
      ),
      "group-janken-orders": {},
      "confirmed-preliminary-rankings": {},
      "preliminary-finalized-at": "",
      "placement-player-ids": [],
      "bey-entries": retainedBeyEntries,
      "public-ratings": undefined,
      "finalized-at": "",
      "updated-at": timestamp,
      revision: targetBundle.tournament.revision + 1,
    };
    const baseResetBundle: TournamentBundle = {
      tournament: resetTournament,
      matches: createPreliminaryMatches(resetTournament, timestamp),
    };
    return input["tournament-format"] === "tournament-only"
      ? ensureNextFinalMatch(baseResetBundle)
      : baseResetBundle;
  }

  const updatedTournament: TournamentRecord = {
    ...targetBundle.tournament,
    "tournament-name": input["tournament-name"],
    "held-on": input["held-on"],
    "participant-ids": [...input["participant-ids"]],
    "tournament-format": input["tournament-format"],
    "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
    "tournament-seed-slots": input["tournament-seed-slots"]?.slice(),
    "preliminary-league-count": input["preliminary-league-count"],
    "preliminary-match-count": input["preliminary-match-count"],
    "preliminary-match-counts-by-league-size": structuredClone(
      input["preliminary-match-counts-by-league-size"],
    ),
    "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
    "finals-advance-mode": input["finals-advance-mode"],
      "finals-advance-counts": input["finals-advance-counts"],
      "finals-third-place-match": input["finals-third-place-match"],
      "collect-bey-data": input["collect-bey-data"],
    "placement-player-ids": placementIdsForParticipants(
      input["placement-player-ids"],
      input["participant-ids"],
    ),
    "updated-at": timestamp,
    revision: targetBundle.tournament.revision + 1,
  };
  return { tournament: updatedTournament, matches: targetBundle.matches };
}
