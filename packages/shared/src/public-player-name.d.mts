import type { PlayerRecord } from "./types";
export const ANONYMOUS_DISPLAY_PREFIX: "ユーザー";
export function publicPlayerName(player: Pick<PlayerRecord, "is-anonymous" | "management-id" | "player-name">): string;
