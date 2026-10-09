import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PlayerRecord, PublicTournamentIndexEntry } from "@shared/types";
import {
  loadLinkedPlayers,
  loadPersonalAccount,
  loadPrivateDataKeys,
} from "@public/lib/firebase";
import { loadPersonalTournamentData } from "./personalDataLoader";
import type { LoadedPersonalData } from "./types";

interface PersonalResultsDataState {
  linkedPlayers: PlayerRecord[];
  selectedPlayerId: string;
  setSelectedPlayerId: (playerId: string) => void;
  personalData: LoadedPersonalData | null;
  isLoading: boolean;
  loadError: string;
}

export function usePersonalResultsData(
  user: User | null,
  tournaments: PublicTournamentIndexEntry[],
): PersonalResultsDataState {
  const [linkedPlayers, setLinkedPlayers] = useState<PlayerRecord[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [personalData, setPersonalData] = useState<LoadedPersonalData | null>(null);
  const [isLoadingAccount, setIsLoadingAccount] = useState(false);
  const [isLoadingTournaments, setIsLoadingTournaments] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!user) {
      setLinkedPlayers([]);
      setSelectedPlayerId("");
      setPersonalData(null);
      setLoadError("");
      return;
    }

    let cancelled = false;
    setLinkedPlayers([]);
    setSelectedPlayerId("");
    setPersonalData(null);
    setIsLoadingAccount(true);
    setLoadError("");

    void Promise.all([
      loadPersonalAccount(user.uid),
      loadLinkedPlayers(user.uid),
    ]).then(([, players]) => {
      if (!players.length) {
        throw new Error("このアカウントに表示できるブレーダーが登録されていません。");
      }
      if (cancelled) {
        return;
      }
      setLinkedPlayers(players);
      setSelectedPlayerId((currentPlayerId) => {
        return players.some((player) => player["management-id"] === currentPlayerId)
          ? currentPlayerId
          : players[0]["management-id"];
      });
    }).catch((caughtError: unknown) => {
      if (!cancelled) {
        setLoadError(
          caughtError instanceof Error
            ? caughtError.message
            : "ログインアカウントを読み込めませんでした。",
        );
      }
    }).finally(() => {
      if (!cancelled) {
        setIsLoadingAccount(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !selectedPlayerId) {
      return;
    }

    let cancelled = false;
    setIsLoadingTournaments(true);
    setLoadError("");
    setPersonalData(null);

    void loadPrivateDataKeys()
      .then((keyDocument) => loadPersonalTournamentData(tournaments, selectedPlayerId, keyDocument))
      .then((loadedData) => {
        if (!cancelled) {
          setPersonalData(loadedData);
        }
      })
      .catch((caughtError: unknown) => {
        if (!cancelled) {
          setLoadError(caughtError instanceof Error ? caughtError.message : "戦績を読み込めませんでした。");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingTournaments(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPlayerId, tournaments, user]);

  return {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    personalData,
    isLoading: isLoadingAccount || isLoadingTournaments,
    loadError,
  };
}
