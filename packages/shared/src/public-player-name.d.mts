import type { PlayerRecord } from "./types";
export function publicPlayerName(player: Pick<PlayerRecord, "is-anonymous" | "management-id" | "player-name">): string;
