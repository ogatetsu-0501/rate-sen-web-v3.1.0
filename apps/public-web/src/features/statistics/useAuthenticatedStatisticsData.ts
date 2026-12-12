import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScope } from "@public/lib/personalScope";
import { noVisiblePlayersMessage } from "@public/lib/personalScopeDisplay";
import type { PersonalScopePlayer } from "@public/lib/personalScopeTypes";
import { loadPrivateDataKeys } from "@public/lib/firebase";
import {
  loadDecryptedTournamentData,
  type DecryptedTournamentData,
} from "@public/lib/privateTournamentData";

interface AuthenticatedStatisticsDataState {
  linkedPlayers: PersonalScopePlayer[];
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
  revision?: number,
): AuthenticatedStatisticsDataState {
  const [linkedPlayers, setLinkedPlayers] = useState<PersonalScopePlayer[]>([]);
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

    setLinkedPlayers([]);
    setSelectedPlayerId("");
    void Promise.all([loadPersonalScope(user, tournamentIndex, revision), loadPrivateDataKeys()])
      .then(async ([{ role, visiblePlayers, managedTournaments }, keyDocument]) => {
        if (cancelled) {
          return;
        }
        if (!visiblePlayers.length) {
          throw new Error(noVisiblePlayersMessage(role));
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
  }, [tournamentIndex, user, revision]);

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
