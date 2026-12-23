import { useMemo } from "react";
import type { PlayerRecord } from "@shared/types";
import type { GroupParticipantOption } from "./types";

export type { GroupParticipantOption } from "./types";

const NO_OPTIONS: readonly GroupParticipantOption[] = [];

export function useGroupParticipantOptions(
  players: readonly Pick<PlayerRecord, "management-id" | "player-name">[],
  participantIds: readonly string[],
  isVisible: boolean,
): readonly GroupParticipantOption[] {
  const namesById = useMemo(() => isVisible ? new Map(
    players.map(player => [player["management-id"], player["player-name"]]),
  ) : null, [isVisible, players]);

  return useMemo(() => namesById ? participantIds.map(id => ({
    id,
    name: namesById.get(id) ?? id,
  })) : NO_OPTIONS, [participantIds, namesById]);
}
