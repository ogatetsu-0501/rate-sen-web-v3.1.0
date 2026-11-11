import { PRELIMINARY_ROUND } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type { MatchRecord, PlayerRecord, ScheduledMatch, TournamentRecord } from "@shared/types";
import { buildPreliminarySchedule } from "@core/index";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

export const EMPTY_DATA: WorkspaceData = {
  players: [],
  tournaments: [],
  notices: [],
  "rating-state": null,
};

export function finalMatchKey(match: Pick<MatchRecord | ScheduledMatch,
  "round-name" | "player-1-management-id" | "player-2-management-id"
>): string {
  const playerIds = [
    match["player-1-management-id"],
    match["player-2-management-id"],
  ].sort();
  return `${match["round-name"]}:${playerIds.join(":")}`;
}

export function createPendingFinalMatch(
  scheduledMatch: ScheduledMatch,
  matches: MatchRecord[],
): MatchRecord {
  const timestamp = currentTimestamp();
  const lastOrder = matches.reduce((largestOrder, match) => {
    return Math.max(largestOrder, match["match-order"]);
  }, 0);
  return {
    "match-id": `match-${crypto.randomUUID()}`,
    "player-1-management-id": scheduledMatch["player-1-management-id"],
    "player-2-management-id": scheduledMatch["player-2-management-id"],
    "player-1-score": null,
    "player-2-score": null,
    "round-name": scheduledMatch["round-name"],
    "group-name": "",
    "is-forfeit": false,
    "match-order": lastOrder + 1,
    status: "pending",
    "created-at": timestamp,
    "updated-at": timestamp,
  };
}

export function finalizedBundlesAscending(tournaments: TournamentBundle[]): TournamentBundle[] {
  return tournaments
    .filter((bundle) => !!bundle.tournament["finalized-at"])
    .sort((left, right) => {
      return left.tournament["held-on"].localeCompare(right.tournament["held-on"])
        || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
    });
}

export function replaceTournamentBundle(
  data: WorkspaceData,
  replacement: TournamentBundle,
): WorkspaceData {
  return {
    ...data,
    tournaments: data.tournaments.map((bundle) => {
      return bundle.tournament["tournament-id"] === replacement.tournament["tournament-id"]
        ? replacement
        : bundle;
    }),
  };
}

export function createPreliminaryMatches(
  tournament: TournamentRecord,
  timestamp: string,
): MatchRecord[] {
  const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  if (tournamentFormat === "tournament-only") {
    return [];
  }
  return buildPreliminarySchedule(tournament).map((scheduledMatch) => ({
    "match-id": `match-${crypto.randomUUID()}`,
    "player-1-management-id": scheduledMatch["player-1-management-id"],
    "player-2-management-id": scheduledMatch["player-2-management-id"],
    "player-1-score": null,
    "player-2-score": null,
    "round-name": PRELIMINARY_ROUND,
    "group-name": scheduledMatch["group-name"],
    "is-forfeit": false,
    "match-order": scheduledMatch["match-order"],
    status: "pending",
    "created-at": timestamp,
    "updated-at": timestamp,
  }));
}

export function participantKey(playerIds: string[]): string {
  return [...playerIds].sort().join(":");
}

export function placementIdsForParticipants(
  placementPlayerIds: string[],
  participantIds: string[],
): string[] {
  return placementPlayerIds.filter((playerId) => participantIds.includes(playerId));
}

export function playerSyncKey(player: PlayerRecord): string {
  return JSON.stringify({
    "management-id": player["management-id"],
    "created-by-uid": player["created-by-uid"],
    "player-name": player["player-name"],
    "is-anonymous": player["is-anonymous"],
    "login-id": player["login-id"],
    "firebase-uid": player["firebase-uid"],
    "is-active": player["is-active"],
    "is-rating-participant": player["is-rating-participant"],
    "is-login-enabled": player["is-login-enabled"],
    "created-at": player["created-at"],
  });
}

export function dirtyPlayerIds(
  players: PlayerRecord[],
  committedPlayers: PlayerRecord[],
): string[] {
  const committedById = new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  );
  const currentPlayerIds = new Set(players.map((player) => player["management-id"]));
  const changedIds = players
    .filter((player) => {
      const committed = committedById.get(player["management-id"]);
      return !committed || playerSyncKey(player) !== playerSyncKey(committed);
    })
    .map((player) => player["management-id"]);
  const deletedIds = committedPlayers
    .filter((player) => !currentPlayerIds.has(player["management-id"]))
    .map((player) => player["management-id"]);

  return [...new Set([...changedIds, ...deletedIds])].sort();
}

export function mergeCommittedAuthFields(
  draftPlayers: PlayerRecord[],
  committedPlayers: PlayerRecord[],
): PlayerRecord[] {
  const committedById = new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  );
  const merged = draftPlayers.map((player) => {
    const committed = committedById.get(player["management-id"]);
    if (!committed) {
      return {
        ...player,
        "is-rating-participant": player["is-rating-participant"] !== false,
        "is-login-enabled": player["is-login-enabled"] !== false,
      };
    }
    const mergedPlayer: PlayerRecord = {
      ...player,
      "firebase-uid": committed["firebase-uid"] || player["firebase-uid"],
      "is-rating-participant": player["is-rating-participant"] !== false,
      "is-login-enabled": player["is-login-enabled"] ?? committed["is-login-enabled"],
    };
    // 公開前の下書きから作成者を勝手に変えず、Firestoreの確定済み所有者を優先します。
    if (committed["created-by-uid"]) {
      mergedPlayer["created-by-uid"] = committed["created-by-uid"];
    } else {
      delete mergedPlayer["created-by-uid"];
    }
    return mergedPlayer;
  });
  const draftIds = new Set(merged.map((player) => player["management-id"]));
  for (const committed of committedPlayers) {
    if (!draftIds.has(committed["management-id"])) {
      merged.push(committed);
    }
  }
  return merged.sort((left, right) => {
    return left["management-id"].localeCompare(right["management-id"]);
  });
}
