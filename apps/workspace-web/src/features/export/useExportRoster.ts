import { useMemo, useState } from "react";
import type { PlayerRecord } from "@shared/types";
import { buildSelectedRosterParticipants, PARTICIPANT_ROSTER_ROW_COUNT } from "./participantRoster";

export function useExportRoster(players: PlayerRecord[]) {
  const [selectedRosterParticipantIds, setSelectedRosterParticipantIds] = useState<string[]>([]);
  const rosterParticipantIdSet = useMemo(() => {
    return new Set(selectedRosterParticipantIds);
  }, [selectedRosterParticipantIds]);
  const rosterParticipants = useMemo(() => {
    return buildSelectedRosterParticipants(players, rosterParticipantIdSet);
  }, [players, rosterParticipantIdSet]);

  function toggleRosterParticipant(playerId: string) {
    setSelectedRosterParticipantIds((currentIds) => {
      const hasPlayer = currentIds.includes(playerId);
      if (hasPlayer) {
        return currentIds.filter((candidateId) => candidateId !== playerId);
      }
      if (currentIds.length >= PARTICIPANT_ROSTER_ROW_COUNT) {
        return currentIds;
      }
      return currentIds.concat(playerId);
    });
  }

  function selectAllRosterParticipants() {
    setSelectedRosterParticipantIds(players
      .slice(0, PARTICIPANT_ROSTER_ROW_COUNT)
      .map((player) => player["management-id"]));
  }

  function clearRosterParticipants() {
    setSelectedRosterParticipantIds([]);
  }

  return {
    rosterParticipantIdSet, rosterParticipants, selectedCount: selectedRosterParticipantIds.length,
    toggleRosterParticipant, selectAllRosterParticipants, clearRosterParticipants,
  };
}
