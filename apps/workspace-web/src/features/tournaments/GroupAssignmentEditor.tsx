import { useMemo } from "react";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  PlayerRecord,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
} from "@shared/types";
import { participantSlotLabel, preliminaryLeagueDisplayName } from "@shared/preliminary";

import { assignedTournamentPlayers } from "./tournamentGroupDraft";

interface GroupAssignmentEditorProps {
  leagueCount: PreliminaryLeagueCount;
  assignments: Partial<Record<PreliminaryGroupName, string[]>>;
  participantIds: string[];
  players: PlayerRecord[];
  description: string;
  actionLabel: string;
  onDraw: () => void;
  onAssign: (groupName: PreliminaryGroupName, slotIndex: number, playerId: string) => void;
}

export function GroupAssignmentEditor({
  leagueCount,
  assignments,
  participantIds,
  players,
  description,
  actionLabel,
  onDraw,
  onAssign,
}: GroupAssignmentEditorProps) {
  const assignedIds = new Set(assignedTournamentPlayers(assignments));
  const isAssignedToAnotherSlot = (playerId: string, current: string) =>
    assignedIds.has(playerId) && current !== playerId;
  const playersById = useMemo(() => new Map(
    players.map(player => [player["management-id"], player["player-name"]]),
  ), [players]);
  const participantOptions = useMemo(() => participantIds.map(id => ({
    id,
    name: playersById.get(id) ?? id,
  })), [participantIds, playersById]);

  return (
    <fieldset className="group-assignment-fieldset">
      <legend>グループ配置</legend>
      <div className="group-assignment-heading">
        <p className="field-note">{description}</p>
        <button className="secondary-action" type="button" onClick={onDraw}>{actionLabel}</button>
      </div>
      <div className="group-assignment-grid">
        {PRELIMINARY_GROUPS.map((groupName) => {
          const slots = assignments[groupName] ?? [];
          if (!slots.length) {
            return null;
          }
          return (
            <div className="group-assignment-card" key={groupName}>
              <h4>{preliminaryLeagueDisplayName(leagueCount, groupName)}</h4>
              {slots.map((assignedPlayerId, slotIndex) => (
                <label key={`${groupName}-${slotIndex + 1}`}>
                  <span>{participantSlotLabel(slotIndex)}</span>
                  <select
                    value={assignedPlayerId}
                    onChange={(event) => {
                      const playerId = event.currentTarget.value;
                      if (playerId === "" || (participantIds.includes(playerId)
                        && !isAssignedToAnotherSlot(playerId, assignedPlayerId))) {
                        onAssign(groupName, slotIndex, playerId);
                      }
                    }}
                  >
                    <option value="">未配置</option>
                    {participantOptions.map(({ id: playerId, name }) => (
                      <option
                        value={playerId}
                        disabled={isAssignedToAnotherSlot(playerId, assignedPlayerId)}
                        key={playerId}
                      >
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
