import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScope } from "@public/lib/personalScope";
import { noVisiblePlayersMessage } from "@public/lib/personalScopeDisplay";
import type { PersonalScope, PersonalScopePlayer } from "@public/lib/personalScopeTypes";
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
  role: PersonalScope["role"];
  isLoading: boolean;
  loadError: string;
}

type StatisticsRequest = {
  user: User;
  tournamentIndex: PublicTournamentIndexEntry[];
  revision: number | undefined;
};

type StatisticsLoad =
  | { kind: "loading" }
  | { kind: "error"; request: StatisticsRequest; message: string }
  | { kind: "ready"; request: StatisticsRequest; linkedPlayers: PersonalScopePlayer[]; tournaments: DecryptedTournamentData[]; role: PersonalScope["role"] };

const LOADING: StatisticsLoad = { kind: "loading" };
const NO_PLAYERS: PersonalScopePlayer[] = [];
const NO_TOURNAMENTS: DecryptedTournamentData[] = [];

export function useAuthenticatedStatisticsData(
  user: User,
  tournamentIndex: PublicTournamentIndexEntry[],
  revision?: number,
): AuthenticatedStatisticsDataState {
  const [load, setLoad] = useState<StatisticsLoad>(LOADING);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");

  useEffect(() => {
    let cancelled = false;
    const request = { user, tournamentIndex, revision };
    setLoad(LOADING);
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
        setLoad({ kind: "ready", request, linkedPlayers: visiblePlayers, tournaments: loadedTournaments, role });
        setSelectedPlayerId((currentPlayerId) => {
          return visiblePlayers.some((player) => player["management-id"] === currentPlayerId)
            ? currentPlayerId
            : visiblePlayers[0]["management-id"];
        });
      }).catch((caughtError: unknown) => {
        if (cancelled) return;
        const message = caughtError instanceof Error && caughtError.message.trim()
          ? caughtError.message
          : "ログインユーザー向け統計を読み込めませんでした。";
        setLoad({ kind: "error", request, message });
      });

    return () => {
      cancelled = true;
    };
  }, [tournamentIndex, user, revision]);

  // Effectより先に新しい入力で描画する場合も、旧利用者・旧公開版の状態は使わない。
  const current = load.kind !== "loading"
    && load.request.user === user && load.request.tournamentIndex === tournamentIndex
    && Object.is(load.request.revision, revision) ? load : LOADING;
  const isReady = current.kind === "ready";
  return {
    linkedPlayers: isReady ? current.linkedPlayers : NO_PLAYERS,
    selectedPlayerId: isReady ? selectedPlayerId : "",
    setSelectedPlayerId,
    tournaments: isReady ? current.tournaments : NO_TOURNAMENTS,
    role: isReady ? current.role : null,
    isLoading: current.kind === "loading",
    loadError: current.kind === "error" ? current.message : "",
  };
}
