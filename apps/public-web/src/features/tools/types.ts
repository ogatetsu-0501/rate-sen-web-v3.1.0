import type { PublicPlayerEntry, ScheduledMatch } from "@shared/types";
import type { PublicDataBundle } from "../../lib/publicData";

export interface ToolsViewProps {
  roster: { players?: PublicDataBundle["players"]; error?: string; retry: () => Promise<void> };
}

export interface TeamBuilderProps {
  players: PublicPlayerEntry[];
}

export interface GuestLeagueSheetProps {
  title: string;
  heldOn: string;
  participantIds: string[];
  matches: ScheduledMatch[];
}

/** ログイン不要の総当たり表で使用する仮参加者と対戦順です。 */
export interface GuestLeagueTemplate {
  participantIds: string[];
  matches: ScheduledMatch[];
}

/** ブラウザ上だけで行うランダムチーム分け。同じ日のペア履歴だけを参照します。 */
export interface TeamParticipant {
  id: string;
  name: string;
}

/** v6.2.0旧方式の履歴も読み取るためmodeは任意で残します。 */
export interface TeamRound {
  id: string;
  date: string;
  createdAt: string;
  teams: string[][];
  mode?: "ranked" | "balanced";
}

export interface TeamGroupingResult {
  groups: TeamParticipant[][];
  /** 過去に一度でも同じチームだったペアの今回の件数 */
  repeatedPairs: number;
}

