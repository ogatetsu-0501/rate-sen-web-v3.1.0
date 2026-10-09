import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";
import {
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
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError("");
    setTournaments([]);

    void Promise.all([
      loadPersonalAccount(user.uid),
      loadLinkedPlayers(user.uid),
      loadPrivateDataKeys(),
    ]).then(async ([, players, keyDocument]) => {
      if (!players.length) {
        throw new Error("このアカウントに表示できるブレーダーが登録されていません。");
      }
      const loadedTournaments = await loadDecryptedTournamentData(tournamentIndex, keyDocument);
      if (cancelled) {
        return;
      }
      setLinkedPlayers(players);
      setSelectedPlayerId((currentPlayerId) => {
        return players.some((player) => player["management-id"] === currentPlayerId)
          ? currentPlayerId
          : players[0]["management-id"];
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
    isLoading,
    loadError,
  };
}
