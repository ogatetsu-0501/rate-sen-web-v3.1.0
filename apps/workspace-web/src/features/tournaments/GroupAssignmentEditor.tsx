import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  PlayerRecord,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
} from "@shared/types";
import { participantSlotLabel, preliminaryLeagueDisplayName } from "@shared/preliminary";

interface GroupAssignmentEditorProps {
  leagueCount: PreliminaryLeagueCount;
  assignments: Partial<Record<PreliminaryGroupName, string[]>>;
  participantIds: string[];
  assignedPlayerIds: string[];
  players: PlayerRecord[];
  description: string;
  actionLabel: string;
  onDraw: () => void;
  onAssign: (groupName: PreliminaryGroupName, slotIndex: number, playerId: string) => void;
  keyPrefix?: string;
}

export function GroupAssignmentEditor({
  leagueCount,
  assignments,
  participantIds,
  assignedPlayerIds,
  players,
  description,
  actionLabel,
  onDraw,
  onAssign,
  keyPrefix = "group",
}: GroupAssignmentEditorProps) {
  const assignedIds = new Set(assignedPlayerIds);
  const playersById = new Map(players.map((player) => [player["management-id"], player]));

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
                <label key={`${keyPrefix}-${groupName}-${slotIndex + 1}`}>
                  <span>{participantSlotLabel(slotIndex)}</span>
                  <select
                    value={assignedPlayerId}
                    onChange={(event) => onAssign(groupName, slotIndex, event.target.value)}
                  >
                    <option value="">未配置</option>
                    {participantIds.map((playerId) => (
                      <option
                        value={playerId}
                        disabled={assignedIds.has(playerId) && assignedPlayerId !== playerId}
                        key={playerId}
                      >
                        {playersById.get(playerId)?.["player-name"] ?? playerId}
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
