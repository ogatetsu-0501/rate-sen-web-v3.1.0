import { PRELIMINARY_ROUND } from "@shared/constants";
import type { TournamentRecord } from "@shared/types";
import { buildPreliminarySchedule } from "@core/index";
import type {
  StandaloneLeagueConfig,
  StandaloneLeagueSheet,
} from "./types";

export const MIN_STANDALONE_LEAGUE_PARTICIPANTS = 2;
export const MAX_STANDALONE_LEAGUE_PARTICIPANTS = 30;
export const DEFAULT_STANDALONE_LEAGUE_PARTICIPANTS = 7;
export const DEFAULT_MAX_MATCH_COUNT = 6;

/**
 * 指定人数で全員同数にできる1人あたり試合数だけを返します。
 * 奇数人数では総試合数が整数になるよう偶数試合数だけが候補になります。
 */
export function availableStandaloneLeagueMatchCounts(participantCount: number): number[] {
  const normalizedParticipantCount = Math.floor(participantCount);
  const isOutsideRange = normalizedParticipantCount < MIN_STANDALONE_LEAGUE_PARTICIPANTS
    || normalizedParticipantCount > MAX_STANDALONE_LEAGUE_PARTICIPANTS;
  if (isOutsideRange) {
    return [];
  }

  const maxMatchCount = normalizedParticipantCount - 1;
  return Array.from({ length: maxMatchCount }, (_, index) => index + 1)
    .filter((matchCount) => (normalizedParticipantCount * matchCount) % 2 === 0);
}

/** 既定値は、成立する試合数のうち6以下で最大の値にします。 */
export function defaultStandaloneLeagueMatchCount(participantCount: number): number {
  const availableMatchCounts = availableStandaloneLeagueMatchCounts(participantCount);
  const preferredMatchCounts = availableMatchCounts.filter((matchCount) => {
    return matchCount <= DEFAULT_MAX_MATCH_COUNT;
  });
  return preferredMatchCounts.at(-1) ?? availableMatchCounts.at(-1) ?? 1;
}

function standaloneSlotId(configId: string, slotIndex: number): string {
  return `standalone-${configId}-${slotIndex + 1}`;
}

/**
 * 大会データには保存せず、帳票出力専用の1リーグ分スケジュールを生成します。
 */
export function buildStandaloneLeagueSheet(config: StandaloneLeagueConfig): StandaloneLeagueSheet {
  const availableMatchCounts = availableStandaloneLeagueMatchCounts(config["participant-count"]);
  const isAvailableMatchCount = availableMatchCounts.includes(config["match-count"]);
  if (!isAvailableMatchCount) {
    throw new Error("この参加人数では指定した対戦数を全員同数にできません。");
  }

  const playerIds = Array.from(
    { length: config["participant-count"] },
    (_, slotIndex) => standaloneSlotId(config["config-id"], slotIndex),
  );

  const templateTournament: TournamentRecord = {
    "tournament-id": `standalone-${config["config-id"]}`,
    "tournament-name": "BeyRate",
    "held-on": "2026-01-01",
    "participant-ids": playerIds,
    "tournament-format": "league-only",
    "preliminary-league-count": 1,
    "preliminary-match-count": config["match-count"],
    "preliminary-match-counts-by-league-size": {
      [`size-${config["participant-count"]}`]: config["match-count"],
    },
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: playerIds },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };

  const matches = buildPreliminarySchedule(templateTournament).filter((match) => {
    return match["round-name"] === PRELIMINARY_ROUND;
  });

  return {
    "config-id": config["config-id"],
    playerIds,
    matches,
  };
}
