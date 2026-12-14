import { useId, useMemo } from "react";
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
  const editorId = useId();
  const descriptionId = `${editorId}-description`;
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
    <fieldset className="group-assignment-fieldset" aria-describedby={descriptionId}>
      <legend>グループ配置</legend>
      <div className="group-assignment-heading">
        <p className="field-note" id={descriptionId}>{description}</p>
        <button className="secondary-action" type="button" onClick={onDraw}>{actionLabel}</button>
      </div>
      <div className="group-assignment-grid">
        {PRELIMINARY_GROUPS.map((groupName) => {
          const slots = assignments[groupName] ?? [];
          if (!slots.length) {
            return null;
          }
          const leagueHeadingId = `${editorId}-league-${groupName}`;
          return (
            <div className="group-assignment-card" key={groupName}>
              <h4 id={leagueHeadingId}>{preliminaryLeagueDisplayName(leagueCount, groupName)}</h4>
              {slots.map((assignedPlayerId, slotIndex) => {
                const slotLabelId = `${leagueHeadingId}-slot-${slotIndex + 1}`;
                return (
                  <label key={slotLabelId}>
                    <span id={slotLabelId}>{participantSlotLabel(slotIndex)}</span>
                    <select
                      aria-labelledby={`${leagueHeadingId} ${slotLabelId}`}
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
                );
              })}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
