import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";
import { canManageTournamentByUid } from "@shared/access";
import {
  loadPublicWorkspaceRole,
  loadAllPlayersForAdmin,
  loadLinkedPlayers,
  loadPersonalAccount,
  loadPrivateDataKeys,
} from "@public/lib/firebase";
import {
  loadDecryptedTournamentData,
  type DecryptedTournamentData,
} from "@public/lib/privateTournamentData";

interface AuthenticatedStatisticsDataState {
  linkedPlayers: PlayerRecord[];
  selectedPlayerId: string;
  setSelectedPlayerId: (playerId: string) => void;
  tournaments: DecryptedTournamentData[];
  isAdmin: boolean;
  isLoading: boolean;
  loadError: string;
}

export function useAuthenticatedStatisticsData(
  user: User,
  tournamentIndex: PublicTournamentIndexEntry[],
): AuthenticatedStatisticsDataState {
  const [linkedPlayers, setLinkedPlayers] = useState<PlayerRecord[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [tournaments, setTournaments] = useState<DecryptedTournamentData[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError("");
    setTournaments([]);

    void loadPublicWorkspaceRole(user.uid).then(async (role) => {
      const isAdmin = !!role;
      const managedTournaments = role === "admin"
        ? tournamentIndex.filter((entry) => canManageTournamentByUid(user.uid, entry))
        : tournamentIndex;
      const participantIds = new Set(
        managedTournaments.flatMap((entry) => entry["participant-ids"]),
      );
      const [players, keyDocument] = await Promise.all([
        isAdmin
          ? loadAllPlayersForAdmin()
          : Promise.all([
              loadPersonalAccount(user.uid),
              loadLinkedPlayers(user.uid),
            ]).then(([, linkedPlayers]) => linkedPlayers),
        loadPrivateDataKeys(),
      ]);
      // 通常管理者には自身の公開大会の参加選手だけを提供します。
      const visiblePlayers = role === "admin"
        ? players.filter((player) => participantIds.has(player["management-id"]))
        : players;
      return { role, visiblePlayers, managedTournaments, keyDocument };
    }).then(async ({ role, visiblePlayers, managedTournaments, keyDocument }) => {
      if (!visiblePlayers.length) {
        throw new Error(role === "admin"
          ? "担当する公開大会の参加選手がまだ登録されていません。"
          : role === "super-admin"
            ? "管理対象のプレイヤーが登録されていません。"
            : "このアカウントに表示できるブレーダーが登録されていません。");
      }
      const loadedTournaments = await loadDecryptedTournamentData(managedTournaments, keyDocument);
      if (cancelled) {
        return;
      }
      setIsAdmin(!!role);
      setLinkedPlayers(visiblePlayers);
      setSelectedPlayerId((currentPlayerId) => {
        return visiblePlayers.some((player) => player["management-id"] === currentPlayerId)
          ? currentPlayerId
          : visiblePlayers[0]["management-id"];
      });
      setTournaments(loadedTournaments);
    }).catch((caughtError: unknown) => {
      if (!cancelled) {
        setLoadError(
          caughtError instanceof Error
            ? caughtError.message
            : "ログインユーザー向け統計を読み込めませんでした。",
        );
      }
    }).finally(() => {
      if (!cancelled) {
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [tournamentIndex, user.uid]);

  return {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    tournaments,
    isAdmin,
    isLoading,
    loadError,
  };
}
