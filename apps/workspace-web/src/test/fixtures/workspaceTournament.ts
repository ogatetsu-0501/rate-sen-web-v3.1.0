import type { TournamentRecord } from "@shared/types";

type FixtureFields = Pick<TournamentRecord, "tournament-id" | "tournament-name" | "held-on" | "participant-ids">
  & Partial<TournamentRecord>;

/** 管理テスト用の未確定大会。開催情報・参加者・検証に必要な設定だけを個別指定する。 */
export function workspaceTournament(fields: FixtureFields): TournamentRecord {
  return {
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": {},
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
    ...fields,
  };
}
