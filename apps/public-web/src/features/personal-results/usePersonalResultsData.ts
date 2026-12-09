import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScope } from "@public/lib/personalScope";
import type { PersonalScopePlayer } from "@public/lib/personalScopeTypes";
import { loadPrivateDataKeys } from "@public/lib/firebase";
import { loadPersonalTournamentData } from "./personalDataLoader";
import type { LoadedPersonalData } from "./types";

interface PersonalResultsDataState {
  linkedPlayers: PersonalScopePlayer[];
  selectedPlayerId: string;
  setSelectedPlayerId: (playerId: string) => void;
  personalData: LoadedPersonalData | null;
  isAdmin: boolean;
  isLoading: boolean;
  loadError: string;
}

export function usePersonalResultsData(
  user: User | null,
  tournaments: PublicTournamentIndexEntry[],
  revision?: number,
): PersonalResultsDataState {
  const [linkedPlayers, setLinkedPlayers] = useState<PersonalScopePlayer[]>([]);
  const [visibleTournaments, setVisibleTournaments] = useState<PublicTournamentIndexEntry[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [personalData, setPersonalData] = useState<LoadedPersonalData | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoadingAccount, setIsLoadingAccount] = useState(false);
  const [isLoadingTournaments, setIsLoadingTournaments] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!user) {
      setLinkedPlayers([]);
      setSelectedPlayerId("");
      setPersonalData(null);
      setVisibleTournaments([]);
      setIsAdmin(false);
      setIsLoadingAccount(false);
      setLoadError("");
      return;
    }

    let cancelled = false;
    setLinkedPlayers([]);
    setSelectedPlayerId("");
    setPersonalData(null);
    setIsLoadingAccount(true);
    setLoadError("");

    void loadPersonalScope(user, tournaments, revision).then(({ role, managedTournaments, visiblePlayers }) => {
      if (!visiblePlayers.length) {
        throw new Error(role === "admin"
          ? "担当する公開大会の参加選手がまだ登録されていません。"
          : role === "super-admin"
            ? "管理対象のプレイヤーが登録されていません。"
            : "このアカウントに表示できるブレーダーが登録されていません。");
      }
      if (cancelled) {
        return;
      }
      setIsAdmin(!!role);
      setVisibleTournaments(managedTournaments);
      setLinkedPlayers(visiblePlayers);
      setSelectedPlayerId((currentPlayerId) => {
        return visiblePlayers.some((player) => player["management-id"] === currentPlayerId)
          ? currentPlayerId
          : visiblePlayers[0]["management-id"];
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
  }, [user, tournaments, revision]);

  useEffect(() => {
    if (!user || !selectedPlayerId) {
      setIsLoadingTournaments(false);
      return;
    }

    let cancelled = false;
    setIsLoadingTournaments(true);
    setLoadError("");
    setPersonalData(null);

    void loadPrivateDataKeys()
      .then((keyDocument) => loadPersonalTournamentData(visibleTournaments, selectedPlayerId, keyDocument))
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
  }, [selectedPlayerId, visibleTournaments, user]);

  return {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    personalData,
    isAdmin,
    isLoading: isLoadingAccount || isLoadingTournaments,
    loadError,
  };
}
