import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScopeWithRecovery } from "@public/lib/personalScopeRecovery";
import { noVisiblePlayersMessage } from "@public/lib/personalScopeDisplay";
import type { PersonalScope, PersonalScopePlayer } from "@public/lib/personalScopeTypes";
import { PrivateDataKeyNotReadyError } from "@public/lib/privateDataKeyError";
import { loadPrivateDataKeys } from "@public/lib/firebase";
import { loadDecryptedTournamentData } from "@public/lib/privateTournamentData";
import type { DecryptedTournamentData } from "@public/lib/privateTournamentData";
import type { AuthenticatedStatisticsDataState } from "./types";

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

  const [recoveringRequest, setRecoveringRequest] = useState<StatisticsRequest | null>(null);

  useEffect(() => {
    setRecoveringRequest(null);
    let isCancelled = false;
    const controller = new AbortController();
    const request = { user, tournamentIndex, revision };
    setLoad(LOADING);
    setSelectedPlayerId("");
    void loadPersonalScopeWithRecovery(user, tournamentIndex, revision, controller.signal, () => {
      if (!isCancelled) setRecoveringRequest(request);
    })
      .then(async ({ role, visiblePlayers, managedTournaments }) => {
        if (isCancelled) {
          return;
        }
        if (!visiblePlayers.length) {
          throw new Error(noVisiblePlayersMessage(role));
        }
        let loadedTournaments = NO_TOURNAMENTS;
        if (managedTournaments.length > 0) {
          const keyDocument = await loadPrivateDataKeys().catch((error: unknown) => {
            if (error instanceof PrivateDataKeyNotReadyError) throw error;
            // Firebaseの内部理由は表示せず、統計画面の案内に置き換える。
            throw new Error("ログインユーザー向け統計を読み込めませんでした。");
          });
          if (isCancelled) return;
          loadedTournaments = await loadDecryptedTournamentData(managedTournaments, keyDocument);
          if (isCancelled) return;
        }
        setLoad({ kind: "ready", request, linkedPlayers: visiblePlayers, tournaments: loadedTournaments, role });
        setSelectedPlayerId((currentPlayerId) => {
          return visiblePlayers.some((player) => player["management-id"] === currentPlayerId)
            ? currentPlayerId
            : visiblePlayers[0]["management-id"];
        });
      }).catch((caughtError: unknown) => {
        if (isCancelled) return;
        const message = caughtError instanceof Error && caughtError.message.trim()
          ? caughtError.message
          : "ログインユーザー向け統計を読み込めませんでした。";
        setLoad({ kind: "error", request, message });
      });

    return () => {
      isCancelled = true;
      controller.abort();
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
    setSelectedPlayerId: (playerId) => {
      if (isReady && current.linkedPlayers.some(player => player["management-id"] === playerId)) {
        setSelectedPlayerId(playerId);
      }
    },
    tournaments: isReady ? current.tournaments : NO_TOURNAMENTS,
    role: isReady ? current.role : null,
    isPublicationUpdating: !!recoveringRequest && recoveringRequest.user === user
      && recoveringRequest.tournamentIndex === tournamentIndex && Object.is(recoveringRequest.revision, revision),
    isLoading: current.kind === "loading",
    loadError: current.kind === "error" ? current.message : "",
  };
}
