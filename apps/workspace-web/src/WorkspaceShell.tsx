import { useEffect, useMemo, useState } from "react";
import packageJson from "../../../package.json";
import type { User } from "firebase/auth";
import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND, STATIC_DATA_PATHS } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import { buildNoticesData, sortNotices } from "@shared/notices";
import type {
  MatchRecord,
  NoticeEntry,
  PartsData,
  PendingLoginCredential,
  PlayerRecord,
  RatingState,
  RatingStateDocument,
  ScheduledMatch,
  TournamentBeyEntries,
  TournamentRecord,
  StatisticsTopNSettings,
} from "@shared/types";
import {
  buildPreliminarySchedule,
  buildPublicRatingStateData,
  buildPublicStatisticsData,
  buildStaticDataFiles,
  derivePlacements,
  nextFinalsMatch,
  recalculateRatings,
} from "@core/index";
import { BeyRegistrationView } from "@workspace/features/beys/BeyRegistrationView";
import { ExportView } from "@workspace/features/export/ExportView";
import { MatchEntryView } from "@workspace/features/matches/MatchEntryView";
import { NoticesView } from "@workspace/features/notices/NoticesView";
import type { NoticeDraftInput } from "@workspace/features/notices/types";
import { PartsView } from "@workspace/features/parts/PartsView";
import { PlayersView } from "@workspace/features/players/PlayersView";
import { PublishView } from "@workspace/features/publish/PublishView";
import { StatisticsAdminView } from "@workspace/features/statistics/StatisticsAdminView";
import { TournamentsView } from "@workspace/features/tournaments/TournamentsView";
import type { TournamentUpdateInput } from "@workspace/features/tournaments/types";
import {
  applyPlayersToFirebase,
  ensurePrivateDataKeyDocument,
  loadCommittedPlayers,
  signOutWorkspace,
} from "@workspace/lib/firebase";
import { deployStaticDataToHosting } from "@workspace/lib/hostingPublisher";
import {
  isPartsDraftDirty,
  loadPartsDraft,
  loadPublishedPartsData,
  markPartsDraftPublished,
  replacePartsDraftFromPublished,
  savePartsDraft,
} from "@workspace/lib/partsStore";
import {
  loadPublishedRatingState,
  loadPublishedWorkspaceData,
} from "@workspace/lib/publishedWorkspace";
import { recalculateWorkspaceData } from "@workspace/lib/ratingWorkspace";
import {
  loadStatisticsDraft,
  saveStatisticsDraft,
  statisticsSourceKey,
} from "@workspace/lib/statisticsStore";
import { loadWorkspaceDraft, saveWorkspaceDraft } from "@workspace/lib/workspaceStore";
import type {
  TournamentBundle,
  WorkspaceData,
  WorkspacePageKey,
} from "@workspace/types/workspaceType";

interface WorkspaceShellProps {
  user: User;
}

const EMPTY_DATA: WorkspaceData = {
  players: [],
  tournaments: [],
  notices: [],
  "rating-state": null,
};

function finalMatchKey(match: Pick<MatchRecord | ScheduledMatch,
  "round-name" | "player-1-management-id" | "player-2-management-id"
>): string {
  const playerIds = [
    match["player-1-management-id"],
    match["player-2-management-id"],
  ].sort();
  return `${match["round-name"]}:${playerIds.join(":")}`;
}

function createPendingFinalMatch(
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

function finalizedBundlesAscending(tournaments: TournamentBundle[]): TournamentBundle[] {
  return tournaments
    .filter((bundle) => !!bundle.tournament["finalized-at"])
    .sort((left, right) => {
      return left.tournament["held-on"].localeCompare(right.tournament["held-on"])
        || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
    });
}

function replaceTournamentBundle(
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

function createPreliminaryMatches(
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

function participantKey(playerIds: string[]): string {
  return [...playerIds].sort().join(":");
}

function placementIdsForParticipants(
  placementPlayerIds: string[],
  participantIds: string[],
): string[] {
  return placementPlayerIds.filter((playerId) => participantIds.includes(playerId));
}

function playerSyncKey(player: PlayerRecord): string {
  return JSON.stringify({
    "management-id": player["management-id"],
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

function dirtyPlayerIds(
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

function mergeCommittedAuthFields(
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
    return {
      ...player,
      "firebase-uid": committed["firebase-uid"] || player["firebase-uid"],
      "is-rating-participant": player["is-rating-participant"] !== false,
      "is-login-enabled": player["is-login-enabled"] ?? committed["is-login-enabled"],
    };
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


/** 大会・お知らせの編集は端末内、公開データはHosting、Firestoreは認証・選手・鍵に限定します。 */
export function WorkspaceShell({ user }: WorkspaceShellProps) {
  const [data, setData] = useState<WorkspaceData>(EMPTY_DATA);
  const [committedPlayers, setCommittedPlayers] = useState<PlayerRecord[]>([]);
  const [publishedRatingState, setPublishedRatingState] = useState<RatingStateDocument | null>(null);
  const [pendingCredentials, setPendingCredentials] = useState<PendingLoginCredential[]>([]);
  const [partsData, setPartsData] = useState<PartsData | null>(null);
  const [partsDirty, setPartsDirty] = useState(false);
  const [statisticsDraft, setStatisticsDraft] = useState(loadStatisticsDraft);
  const [currentPage, setCurrentPage] = useState<WorkspacePageKey>("players");
  const [selectedTournamentId, setSelectedTournamentId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function refreshData() {
    setError("");
    setIsLoading(true);
    try {
      const [committed, loadedParts, localDraft, currentPublishedRatingState] = await Promise.all([
        loadCommittedPlayers(),
        loadPartsDraft(),
        loadWorkspaceDraft(),
        loadPublishedRatingState().catch(() => null),
      ]);
      setCommittedPlayers(committed);
      setPublishedRatingState(currentPublishedRatingState);
      setPartsData(loadedParts);
      setPartsDirty(isPartsDraftDirty());

      let loadedData: WorkspaceData;
      if (localDraft) {
        loadedData = {
          ...localDraft,
          players: mergeCommittedAuthFields(localDraft.players, committed),
        };
      } else {
        let published: Pick<WorkspaceData, "tournaments" | "notices" | "rating-state"> = {
          tournaments: [],
          notices: [],
          "rating-state": null,
        };
        try {
          const keyDocument = await ensurePrivateDataKeyDocument();
          published = await loadPublishedWorkspaceData(keyDocument);
        } catch {
          // 初回セットアップではまだ静的データが無いため、空の大会状態から開始します。
        }
        loadedData = {
          players: committed,
          tournaments: published.tournaments,
          notices: published.notices,
          "rating-state": published["rating-state"],
        };
        if (!loadedData["rating-state"]) {
          loadedData = recalculateWorkspaceData(loadedData);
        }
      }

      setData(loadedData);
      if (!selectedTournamentId && loadedData.tournaments.length) {
        setSelectedTournamentId(loadedData.tournaments[0].tournament["tournament-id"]);
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "データを取得できませんでした。");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
  }, []);

  useEffect(() => {
    if (isLoading) {
      return;
    }
    void saveWorkspaceDraft(data).catch((caughtError) => {
      setError(caughtError instanceof Error ? caughtError.message : "端末内へ自動保存できませんでした。");
    });
  }, [data, isLoading]);

  const fallbackCalculation = useMemo(() => {
    if (data["rating-state"]) {
      return null;
    }
    return recalculateRatings(data.players, data.tournaments);
  }, [data]);
  const currentRatingStates: Record<string, RatingState> = data["rating-state"]?.players
    ?? fallbackCalculation?.["current-states"]
    ?? {};

  const usedPartIds = useMemo(() => {
    const ids = new Set<string>();
    for (const bundle of data.tournaments) {
      for (const beys of Object.values(bundle.tournament["bey-entries"] ?? {})) {
        for (const bey of beys) {
          for (const partId of bey.parts) {
            ids.add(partId);
          }
        }
      }
    }
    return ids;
  }, [data.tournaments]);

  const unsyncedPlayerIds = useMemo(() => {
    return dirtyPlayerIds(data.players, committedPlayers);
  }, [data.players, committedPlayers]);

  const protectedPlayerIds = useMemo(() => {
    const playerIds = new Set<string>();
    for (const bundle of data.tournaments) {
      for (const playerId of bundle.tournament["participant-ids"]) {
        playerIds.add(playerId);
      }
    }
    return playerIds;
  }, [data.tournaments]);

  const currentStatisticsSourceKey = useMemo(() => {
    return partsData ? statisticsSourceKey(data.tournaments, partsData) : "";
  }, [data.tournaments, partsData]);

  async function runBusy(action: () => Promise<void>, successMessage: string) {
    setError("");
    setStatus("");
    setIsBusy(true);
    try {
      await action();
      setStatus(successMessage);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "処理を完了できませんでした。");
      throw caughtError;
    } finally {
      setIsBusy(false);
    }
  }

  function handleSavePlayerDraft(
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
  ) {
    setData((currentData) => {
      const hasExistingPlayer = currentData.players.some((candidate) => {
        return candidate["management-id"] === player["management-id"];
      });
      const players = hasExistingPlayer
        ? currentData.players.map((candidate) => {
            return candidate["management-id"] === player["management-id"]
              ? player
              : candidate;
          })
        : [...currentData.players, player];
      players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
      return recalculateWorkspaceData({ ...currentData, players });
    });
    setPendingCredentials((current) => {
      const withoutPlayer = current.filter((item) => item["player-id"] !== player["management-id"]);
      return credential ? [...withoutPlayer, credential] : withoutPlayer;
    });
    setStatus("選手変更を端末内へ保存しました。Firestoreにはまだ反映していません。");
  }

  function handleDeletePlayerDraft(playerId: string) {
    if (protectedPlayerIds.has(playerId)) {
      setError("過去大会への参加履歴がある選手は削除できません。大会参加候補から外す設定で対応してください。");
      return;
    }
    const target = data.players.find((player) => player["management-id"] === playerId);
    if (!target) {
      return;
    }
    if (!!target["firebase-uid"]) {
      setError("ログインアカウント発行済みの選手は削除できません。ログイン無効化で対応してください。");
      return;
    }

    const wasCommitted = committedPlayers.some((player) => {
      return player["management-id"] === playerId;
    });
    setData((currentData) => recalculateWorkspaceData({
      ...currentData,
      players: currentData.players.filter((player) => player["management-id"] !== playerId),
    }));
    setPendingCredentials((current) => {
      return current.filter((credential) => credential["player-id"] !== playerId);
    });
    setError("");
    setStatus(wasCommitted
      ? `${target["player-name"]} を削除予定にしました。「Firestoreに反映」でクラウド側も削除されます。公開JSONは次の「公開」で更新されます。`
      : `${target["player-name"]} を端末内の下書きから削除しました。`);
  }

  async function handleApplyPlayers() {
    if (!unsyncedPlayerIds.length) {
      setStatus("Firestoreへ反映する選手変更はありません。");
      return;
    }
    await runBusy(async () => {
      const updatedPlayers = await applyPlayersToFirebase(
        data.players,
        committedPlayers,
        unsyncedPlayerIds,
        pendingCredentials,
        protectedPlayerIds,
      );
      setCommittedPlayers(updatedPlayers);
      setPendingCredentials((current) => {
        const syncedIds = new Set(unsyncedPlayerIds);
        return current.filter((credential) => !syncedIds.has(credential["player-id"]));
      });
      setData((currentData) => recalculateWorkspaceData({
        ...currentData,
        players: updatedPlayers,
      }));
    }, `${unsyncedPlayerIds.length}件の選手変更をFirestoreへ反映しました。`);
  }

  async function handleCreateTournament(bundle: TournamentBundle) {
    await runBusy(async () => {
      const tournamentFormat = bundle.tournament["tournament-format"] ?? "league-and-tournament";
      const createdBundle = tournamentFormat === "tournament-only"
        ? ensureNextFinalMatch(bundle)
        : bundle;
      setData((currentData) => ({
        ...currentData,
        tournaments: [createdBundle, ...currentData.tournaments],
      }));
      setSelectedTournamentId(createdBundle.tournament["tournament-id"]);
      setCurrentPage("matches");
    }, "大会の対戦構造を端末内へ作成しました。結果入力を開始できます。採用ベイは後から登録できます。");
  }

  async function handleUpdateTournament(input: TournamentUpdateInput) {
    const targetBundle = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === input["tournament-id"];
    });
    if (!targetBundle) {
      throw new Error("修正対象の大会が見つかりません。");
    }

    const participantsChanged = participantKey(targetBundle.tournament["participant-ids"])
      !== participantKey(input["participant-ids"]);
    const currentTournamentFormat = targetBundle.tournament["tournament-format"] ?? "league-and-tournament";
    const formatChanged = currentTournamentFormat !== input["tournament-format"];
    const seedChanged = (targetBundle.tournament["tournament-seed-player-ids"] ?? []).join(":")
      !== input["tournament-seed-player-ids"].join(":");
    const leagueCountChanged = targetBundle.tournament["preliminary-league-count"]
      !== input["preliminary-league-count"];
    const matchCountChanged = targetBundle.tournament["preliminary-match-count"]
      !== input["preliminary-match-count"]
      || JSON.stringify(targetBundle.tournament["preliminary-match-counts-by-league-size"] ?? {})
        !== JSON.stringify(input["preliminary-match-counts-by-league-size"]);
    const finalsModeChanged = targetBundle.tournament["finals-advance-mode"]
      !== input["finals-advance-mode"];
    const groupAssignmentsChanged = PRELIMINARY_GROUPS.some((groupName) => {
      return (targetBundle.tournament["preliminary-groups"][groupName] ?? []).join(":")
        !== (input["preliminary-groups"][groupName] ?? []).join(":");
    });
    const structureChanged = formatChanged
      || seedChanged
      || participantsChanged
      || leagueCountChanged
      || matchCountChanged
      || finalsModeChanged
      || groupAssignmentsChanged;
    const dateChanged = targetBundle.tournament["held-on"] !== input["held-on"];
    let successMessage = "大会情報を端末内へ保存しました。";
    if (structureChanged) {
      successMessage = "大会形式を変更し、対戦構造を再生成しました。結果入力を開始できます。採用ベイは後から登録できます。";
    } else if (dateChanged && targetBundle.tournament["finalized-at"]) {
      successMessage = "開催日を変更し、全確定大会のレートを再計算しました。";
    }

    await runBusy(async () => {
      const timestamp = currentTimestamp();
      const wasFinalized = !!targetBundle.tournament["finalized-at"];

      if (structureChanged) {
        const retainedBeyEntries: TournamentBeyEntries = {};
        for (const playerId of input["participant-ids"]) {
          const existingBeys = targetBundle.tournament["bey-entries"][playerId];
          if (!existingBeys) {
            continue;
          }
          retainedBeyEntries[playerId] = existingBeys.map((bey) => ({
            parts: [...bey.parts],
          }));
        }
        const resetTournament: TournamentRecord = {
          ...targetBundle.tournament,
          "tournament-name": input["tournament-name"],
          "held-on": input["held-on"],
          "participant-ids": [...input["participant-ids"]],
          "tournament-format": input["tournament-format"],
          "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
          "preliminary-league-count": input["preliminary-league-count"],
          "preliminary-match-count": input["preliminary-match-count"],
          "preliminary-match-counts-by-league-size": structuredClone(
            input["preliminary-match-counts-by-league-size"],
          ),
          "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
          "finals-advance-mode": input["finals-advance-mode"],
          "preliminary-groups": Object.fromEntries(
            PRELIMINARY_GROUPS.map((groupName) => [
              groupName,
              [...(input["preliminary-groups"][groupName] ?? [])],
            ]),
          ),
          "group-janken-orders": {},
          "confirmed-preliminary-rankings": {},
          "preliminary-finalized-at": "",
          "placement-player-ids": [],
          "bey-entries": retainedBeyEntries,
          "public-ratings": undefined,
          "finalized-at": "",
          "updated-at": timestamp,
          revision: targetBundle.tournament.revision + 1,
        };
        const baseResetBundle: TournamentBundle = {
          tournament: resetTournament,
          matches: createPreliminaryMatches(resetTournament, timestamp),
        };
        const resetBundle = input["tournament-format"] === "tournament-only"
          ? ensureNextFinalMatch(baseResetBundle)
          : baseResetBundle;
        let nextData = replaceTournamentBundle(data, resetBundle);
        if (wasFinalized) {
          nextData = recalculateWorkspaceData(nextData);
        }
        setData(nextData);
        setSelectedTournamentId(resetTournament["tournament-id"]);
        setCurrentPage("matches");
        return;
      }

      const updatedTournament: TournamentRecord = {
        ...targetBundle.tournament,
        "tournament-name": input["tournament-name"],
        "held-on": input["held-on"],
        "participant-ids": [...input["participant-ids"]],
        "tournament-format": input["tournament-format"],
        "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
        "preliminary-league-count": input["preliminary-league-count"],
        "preliminary-match-count": input["preliminary-match-count"],
        "preliminary-match-counts-by-league-size": structuredClone(
          input["preliminary-match-counts-by-league-size"],
        ),
        "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
        "finals-advance-mode": input["finals-advance-mode"],
        "placement-player-ids": placementIdsForParticipants(
          input["placement-player-ids"],
          input["participant-ids"],
        ),
        "updated-at": timestamp,
        revision: targetBundle.tournament.revision + 1,
      };
      let nextData = replaceTournamentBundle(data, {
        tournament: updatedTournament,
        matches: targetBundle.matches,
      });
      if (wasFinalized && dateChanged) {
        nextData = recalculateWorkspaceData(nextData);
      }
      setData(nextData);
    }, successMessage);
  }

  async function handleSaveBeyTournament(tournament: TournamentRecord) {
    await runBusy(async () => {
      const existingBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournament["tournament-id"];
      });
      if (!existingBundle) {
        throw new Error("大会が見つかりません。");
      }
      const updatedTournament: TournamentRecord = {
        ...tournament,
        "updated-at": currentTimestamp(),
        revision: tournament.revision + 1,
      };
      setData((currentData) => replaceTournamentBundle(currentData, {
        tournament: updatedTournament,
        matches: existingBundle.matches,
      }));
    }, tournament["finalized-at"]
      ? "採用ベイを修正しました。レート再計算は不要です。次回公開時に月別JSONへ反映します。"
      : "採用ベイを端末内へ保存しました。");
  }

  async function handleDeleteTournament(bundle: TournamentBundle) {
    await runBusy(async () => {
      const wasFinalized = !!bundle.tournament["finalized-at"];
      let nextData: WorkspaceData = {
        ...data,
        tournaments: data.tournaments.filter((candidate) => {
          return candidate.tournament["tournament-id"] !== bundle.tournament["tournament-id"];
        }),
      };
      if (wasFinalized) {
        nextData = recalculateWorkspaceData(nextData);
      }
      setData(nextData);
      if (selectedTournamentId === bundle.tournament["tournament-id"]) {
        setSelectedTournamentId(nextData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
      }
    }, bundle.tournament["finalized-at"]
      ? "大会を削除し、全確定大会のレートを再計算しました。"
      : "未確定大会を削除しました。");
  }

  function ensureNextFinalMatch(bundle: TournamentBundle): TournamentBundle {
    const nextMatch = nextFinalsMatch(bundle.tournament, bundle.matches);
    if (!nextMatch) {
      return bundle;
    }
    const nextMatchKey = finalMatchKey(nextMatch);
    const hasExistingMatch = bundle.matches.some((match) => finalMatchKey(match) === nextMatchKey);
    if (hasExistingMatch) {
      return bundle;
    }
    const pendingMatch = createPendingFinalMatch(nextMatch, bundle.matches);
    return { ...bundle, matches: [...bundle.matches, pendingMatch] };
  }

  async function handleSaveMatch(tournamentId: string, match: MatchRecord) {
    await runBusy(async () => {
      const targetBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournamentId;
      });
      if (!targetBundle) {
        throw new Error("大会が見つかりません。");
      }
      let updatedBundle: TournamentBundle = {
        ...targetBundle,
        matches: targetBundle.matches.map((candidate) => {
          return candidate["match-id"] === match["match-id"] ? match : candidate;
        }),
      };

      if (updatedBundle.tournament["finalized-at"]) {
        const placements = derivePlacements(updatedBundle.tournament, updatedBundle.matches);
        const expectedPlacementCount = Math.min(
          4,
          updatedBundle.tournament["participant-ids"].length,
        );
        updatedBundle = {
          ...updatedBundle,
          tournament: {
            ...updatedBundle.tournament,
            ...(placements.length === expectedPlacementCount
              ? { "placement-player-ids": placements }
              : {}),
            "updated-at": currentTimestamp(),
            revision: updatedBundle.tournament.revision + 1,
          },
        };
        const nextData = recalculateWorkspaceData(replaceTournamentBundle(data, updatedBundle));
        setData(nextData);
        return;
      }

      const tournamentFormat = updatedBundle.tournament["tournament-format"] ?? "league-and-tournament";
      const canAdvanceFinalTournament = tournamentFormat === "tournament-only"
        || !!updatedBundle.tournament["preliminary-finalized-at"];
      if (canAdvanceFinalTournament && match["round-name"] !== PRELIMINARY_ROUND) {
        updatedBundle = ensureNextFinalMatch(updatedBundle);
      }
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, data.tournaments.find((bundle) => bundle.tournament["tournament-id"] === tournamentId)?.tournament["finalized-at"]
      ? "確定済み結果を修正し、全確定大会のレートを再計算しました。"
      : "結果を端末内へ保存しました。");
  }

  async function handleFinalizePreliminary(tournament: TournamentRecord, matches: MatchRecord[]) {
    const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
    const successMessage = tournamentFormat === "league-only"
      ? "総当たり順位を確定しました。大会順位を確認して確定してください。"
      : "予選順位を確定し、決勝カードを作成しました。";
    await runBusy(async () => {
      let updatedBundle: TournamentBundle = { tournament, matches };
      updatedBundle = ensureNextFinalMatch(updatedBundle);
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, successMessage);
  }

  async function handleFinalizeTournament(bundle: TournamentBundle) {
    await runBusy(async () => {
      const placements = derivePlacements(bundle.tournament, bundle.matches);
      const expectedPlacementCount = Math.min(
        4,
        bundle.tournament["participant-ids"].length,
      );
      if (placements.length !== expectedPlacementCount) {
        throw new Error("決勝トーナメントの結果を確認してください。");
      }
      const timestamp = currentTimestamp();
      const finalizedTournament: TournamentRecord = {
        ...bundle.tournament,
        "placement-player-ids": placements,
        "finalized-at": timestamp,
        "updated-at": timestamp,
        revision: bundle.tournament.revision + 1,
      };
      const nextData = recalculateWorkspaceData(replaceTournamentBundle(data, {
        tournament: finalizedTournament,
        matches: bundle.matches,
      }));
      setData(nextData);
    }, "大会を確定し、レートを更新しました。スコアと採用ベイは公開時に月単位で暗号化されます。");
  }

  function handleSavePartsDraft(nextPartsData: PartsData) {
    const saved = savePartsDraft(nextPartsData);
    setPartsData(saved);
    setPartsDirty(true);
    setStatus("パーツ変更を端末内へ保存しました。公開サイトへの反映は「公開」から実行してください。");
  }

  function handleSaveNotice(input: NoticeDraftInput) {
    const timestamp = currentTimestamp();
    setData((currentData) => {
      const existing = currentData.notices.find((notice) => {
        return notice["notice-id"] === input["notice-id"];
      });
      const notice: NoticeEntry = {
        "notice-id": existing?.["notice-id"] || `notice-${crypto.randomUUID()}`,
        "published-on": input["published-on"],
        title: input.title,
        url: input.url,
        "created-at": existing?.["created-at"] || timestamp,
        "updated-at": timestamp,
      };
      const nextNotices = existing
        ? currentData.notices.map((candidate) => {
            return candidate["notice-id"] === notice["notice-id"] ? notice : candidate;
          })
        : [...currentData.notices, notice];
      return { ...currentData, notices: sortNotices(nextNotices) };
    });
    setStatus(input["notice-id"]
      ? "お知らせの変更を端末内へ保存しました。公開から反映してください。"
      : "お知らせを端末内へ追加しました。公開から反映してください。");
  }

  function handleDeleteNotice(noticeId: string) {
    setData((currentData) => ({
      ...currentData,
      notices: currentData.notices.filter((notice) => notice["notice-id"] !== noticeId),
    }));
    setStatus("お知らせを端末内から削除しました。公開から反映してください。");
  }

  async function handleRestoreTerminalDataFromCloud() {
    const shouldRestore = window.confirm(
      "端末内の大会・お知らせ・選手・パーツ下書きを、現在公開中の静的JSONとFirestoreの内容で置き換えます。端末だけにある未公開変更は失われます。続けますか？",
    );
    if (!shouldRestore) {
      return;
    }

    await runBusy(async () => {
      const [committed, keyDocument, publishedParts] = await Promise.all([
        loadCommittedPlayers(),
        ensurePrivateDataKeyDocument(),
        loadPublishedPartsData(),
      ]);
      const published = await loadPublishedWorkspaceData(keyDocument);
      const restoredData: WorkspaceData = {
        players: committed,
        tournaments: published.tournaments,
        notices: published.notices,
        "rating-state": published["rating-state"],
      };

      replacePartsDraftFromPublished(publishedParts);
      setCommittedPlayers(committed);
      setPublishedRatingState(published["rating-state"]);
      setPartsData(publishedParts);
      setPartsDirty(false);
      setPendingCredentials([]);
      setData(restoredData);
      setSelectedTournamentId(restoredData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
    }, "静的JSONとFirestoreから端末保存データを復元しました。");
  }

  function handleGenerateStatistics(settings: StatisticsTopNSettings) {
    if (!partsData) {
      setError("パーツマスターを読み込めていません。");
      return;
    }
    const draft = {
      "source-key": statisticsSourceKey(data.tournaments, partsData),
      data: buildPublicStatisticsData(
        data.tournaments,
        partsData,
        settings,
        currentTimestamp(),
      ),
    };
    saveStatisticsDraft(draft);
    setStatisticsDraft(draft);
    setError("");
    setStatus("公開用の統計データを生成しました。「公開」からHostingへ反映できます。");
  }

  async function handlePublishStaticData(
    accessToken: string,
    onProgress: (message: string) => void,
  ) {
    if (!partsData) {
      throw new Error("パーツマスターを読み込めていません。");
    }
    if (unsyncedPlayerIds.length) {
      throw new Error("選手変更をFirestoreへ反映してから公開してください。");
    }
    if (!statisticsDraft) {
      throw new Error("「統計」で公開用統計データを生成してから公開してください。");
    }
    if (statisticsDraft["source-key"] !== currentStatisticsSourceKey) {
      throw new Error("大会・採用ベイ・結果・パーツが統計生成後に変更されています。統計を再生成してください。");
    }
    setIsBusy(true);
    setError("");
    try {
      const publishData = data["rating-state"] ? data : recalculateWorkspaceData(data);
      const ratingState = publishData["rating-state"];
      if (!ratingState) {
        throw new Error("レート状態を生成できませんでした。");
      }
      onProgress("共通復号鍵を確認しています…");
      const keyDocument = await ensurePrivateDataKeyDocument();
      onProgress("月別大会JSONを生成・暗号化しています…");
      const files = await buildStaticDataFiles(
        publishData.players,
        publishData.tournaments,
        partsData,
        ratingState,
        keyDocument,
      );
      files[STATIC_DATA_PATHS.notices] = JSON.stringify(buildNoticesData(publishData.notices));
      files[STATIC_DATA_PATHS.statistics] = JSON.stringify(statisticsDraft.data);
      onProgress("お知らせ・統計JSONを追加しています…");
      await deployStaticDataToHosting(files, accessToken, onProgress);
      markPartsDraftPublished();
      setPartsDirty(false);
      setPublishedRatingState(buildPublicRatingStateData(publishData.players, ratingState));
      setData(publishData);
    } finally {
      setIsBusy(false);
    }
  }

  function openTournament(tournamentId: string) {
    setSelectedTournamentId(tournamentId);
    setCurrentPage("matches");
  }

  function openResults(tournamentId: string) {
    setSelectedTournamentId(tournamentId);
    setCurrentPage("matches");
  }

  if (isLoading) {
    return <main className="workspace-loading" role="status">読み込み中…</main>;
  }
  if (!partsData) {
    return (
      <main className="workspace-loading">
        <div className="load-error-card" role="alert">
          <strong>データを読み込めませんでした。</strong>
          <span>{error || "パーツマスターを取得できませんでした。"}</span>
          <button className="secondary-action" type="button" onClick={() => void refreshData()}>
            再読み込み
          </button>
        </div>
      </main>
    );
  }

  const finalizedCount = data.tournaments.filter((bundle) => !!bundle.tournament["finalized-at"]).length;

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div><span className="workspace-mark">W</span><strong>BEYRate Workspace {packageJson.version}</strong></div>
        <div className="header-actions">
          <button type="button" disabled={isBusy} onClick={() => void handleRestoreTerminalDataFromCloud()}>クラウドから端末復元</button>
          <button type="button" onClick={() => void refreshData()}>再読込</button>
          <button type="button" onClick={() => void signOutWorkspace()}>終了</button>
        </div>
      </header>

      <nav className="workspace-nav workspace-nav--nine" aria-label="操作メニュー">
        <button className={currentPage === "players" ? "active" : ""} type="button" onClick={() => setCurrentPage("players")}>選手</button>
        <button className={currentPage === "parts" ? "active" : ""} type="button" onClick={() => setCurrentPage("parts")}>パーツ</button>
        <button className={currentPage === "tournaments" ? "active" : ""} type="button" onClick={() => setCurrentPage("tournaments")}>大会</button>
        <button className={currentPage === "beys" ? "active" : ""} type="button" onClick={() => setCurrentPage("beys")}>ベイ登録</button>
        <button className={currentPage === "matches" ? "active" : ""} type="button" onClick={() => setCurrentPage("matches")}>結果</button>
        <button className={currentPage === "export" ? "active" : ""} type="button" onClick={() => setCurrentPage("export")}>出力</button>
        <button className={currentPage === "notices" ? "active" : ""} type="button" onClick={() => setCurrentPage("notices")}>お知らせ</button>
        <button className={currentPage === "statistics" ? "active" : ""} type="button" onClick={() => setCurrentPage("statistics")}>統計</button>
        <button className={currentPage === "publish" ? "active" : ""} type="button" onClick={() => setCurrentPage("publish")}>公開</button>
      </nav>

      <main className="workspace-main">
        {!!error && <p className="workspace-error" role="alert">{error}</p>}
        {!!status && <p className="workspace-status" role="status">{status}</p>}

        {currentPage === "players" && (
          <PlayersView
            players={data.players}
            committedPlayers={committedPlayers}
            pendingCredentials={pendingCredentials}
            dirtyPlayerIds={unsyncedPlayerIds}
            protectedPlayerIds={protectedPlayerIds}
            publishedRatingState={publishedRatingState}
            isBusy={isBusy}
            onSaveDraft={handleSavePlayerDraft}
            onDeleteDraft={handleDeletePlayerDraft}
            onApply={handleApplyPlayers}
          />
        )}
        {currentPage === "parts" && (
          <PartsView
            partsData={partsData}
            isDirty={partsDirty}
            isBusy={isBusy}
            usedPartIds={usedPartIds}
            onSaveDraft={handleSavePartsDraft}
          />
        )}
        {currentPage === "tournaments" && (
          <TournamentsView
            players={data.players}
            ratingStates={currentRatingStates}
            tournaments={data.tournaments}
            isBusy={isBusy}
            onCreate={handleCreateTournament}
            onOpen={openTournament}
            onDelete={handleDeleteTournament}
            onUpdate={handleUpdateTournament}
          />
        )}
        {currentPage === "beys" && (
          <BeyRegistrationView
            players={data.players}
            tournaments={data.tournaments}
            selectedTournamentId={selectedTournamentId}
            partsData={partsData}
            isBusy={isBusy}
            onSelectTournament={setSelectedTournamentId}
            onSaveTournament={handleSaveBeyTournament}
            onOpenResults={openResults}
          />
        )}
        {currentPage === "matches" && (
          <MatchEntryView
            players={data.players}
            tournaments={data.tournaments}
            selectedTournamentId={selectedTournamentId}
            isBusy={isBusy}
            onSelectTournament={setSelectedTournamentId}
            onSaveMatch={handleSaveMatch}
            onFinalizePreliminary={handleFinalizePreliminary}
            onFinalizeTournament={handleFinalizeTournament}
          />
        )}
        {currentPage === "export" && (
          <ExportView players={data.players} />
        )}
        {currentPage === "notices" && (
          <NoticesView
            notices={data.notices}
            isBusy={isBusy}
            onSave={handleSaveNotice}
            onDelete={handleDeleteNotice}
          />
        )}
        {currentPage === "statistics" && (
          <StatisticsAdminView
            draft={statisticsDraft}
            currentSourceKey={currentStatisticsSourceKey}
            isBusy={isBusy}
            onGenerate={handleGenerateStatistics}
          />
        )}
        {currentPage === "publish" && (
          <PublishView
            isBusy={isBusy}
            partsDirty={partsDirty}
            finalizedTournamentCount={finalizedCount}
            statisticsGeneratedAt={statisticsDraft?.data["generated-at"] ?? ""}
            statisticsIsCurrent={!!statisticsDraft && statisticsDraft["source-key"] === currentStatisticsSourceKey}
            onPublish={handlePublishStaticData}
          />
        )}
      </main>

      <footer className="workspace-footer">
        <span>{user.email?.split("@").at(0)}</span>
        <span>端末内 = 大会・お知らせ作業 / Hosting = 公開データ / Firestore = 認証・選手・鍵</span>
      </footer>
    </div>
  );
}
