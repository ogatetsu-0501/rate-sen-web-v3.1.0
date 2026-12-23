import type {
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  TournamentFormat,
} from "@shared/types";
import { leagueCapacitiesFor, preliminaryLeagueSizeKey } from "./league";

export const MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS = 24;
const MAX_PARTICIPANTS_BEFORE_THREE_LEAGUES = 11;

type AutomaticFinalsLayout =
  | "none"
  | "eight-player-manual"
  | "three-league-standard";

interface AutomaticTournamentPlan {
  "participant-count": number;
  "tournament-format": TournamentFormat;
  "league-count": PreliminaryLeagueCount;
  "league-capacities": number[];
  "match-counts-by-league-size": PreliminaryMatchCountsByLeagueSize;
  "finals-layout": AutomaticFinalsLayout;
}

/**
 * 通常大会の参加人数から使用リーグ数を決めます。
 * 2〜8人=1リーグ、9〜11人=2リーグ、12〜24人=3リーグです。
 */
function automaticLeagueCount(participantCount: number): PreliminaryLeagueCount {
  if (participantCount <= 8) {
    return 1;
  }
  if (participantCount <= MAX_PARTICIPANTS_BEFORE_THREE_LEAGUES) {
    return 2;
  }
  return 3;
}

/**
 * 通常のリーグ枠は最大6試合とします。単独8人リーグの例外は大会構成側で扱います。
 * 0〜1人は大会作成前の入力途中なので0試合を返します。
 */
function automaticMatchCountForLeagueSize(leagueSize: number): number {
  if (leagueSize < 2) {
    return 0;
  }
  return Math.min(6, leagueSize - 1);
}

function automaticFinalsLayout(participantCount: number): AutomaticFinalsLayout {
  if (!(participantCount >= 5)) return "none";
  if (participantCount <= MAX_PARTICIPANTS_BEFORE_THREE_LEAGUES) return "eight-player-manual";
  return "three-league-standard";
}

/** 参加チェック数だけを正として通常大会の構成を返します。 */
export function automaticTournamentPlan(participantCount: number): AutomaticTournamentPlan {
  const normalizedCount = Math.max(0, Math.floor(participantCount));
  const leagueCount = automaticLeagueCount(normalizedCount);
  const capacities = leagueCapacitiesFor(normalizedCount, leagueCount);
  const matchCounts: PreliminaryMatchCountsByLeagueSize = {};

  for (const capacity of [...new Set(capacities)]) {
    // 8人の単独リーグだけは全員と対戦します。複数リーグの8人枠は従来の6試合です。
    const isSingleEightPlayerLeague = leagueCount === 1 && capacity === 8;
    matchCounts[preliminaryLeagueSizeKey(capacity)] = isSingleEightPlayerLeague
      ? 7
      : automaticMatchCountForLeagueSize(capacity);
  }

  const finalsLayout = automaticFinalsLayout(normalizedCount);
  const tournamentFormat: TournamentFormat = finalsLayout === "none"
    ? "league-only"
    : "league-and-tournament";

  return {
    "participant-count": normalizedCount,
    "tournament-format": tournamentFormat,
    "league-count": leagueCount,
    "league-capacities": capacities,
    "match-counts-by-league-size": matchCounts,
    "finals-layout": finalsLayout,
  };
}
