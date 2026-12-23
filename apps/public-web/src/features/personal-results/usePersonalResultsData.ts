import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScopeWithRecovery } from "@public/lib/personalScopeRecovery";
import { noVisiblePlayersMessage } from "@public/lib/personalScopeDisplay";
import type { PersonalScope, PersonalScopePlayer } from "@public/lib/personalScopeTypes";
import { loadPrivateDataKeys } from "@public/lib/firebase";
import { loadPersonalTournamentData } from "./personalDataLoader";
import type { LoadedPersonalData, PersonalResultsDataState } from "./types";

type ScopeRequest = {
  user: User;
  tournaments: PublicTournamentIndexEntry[];
  revision: number | undefined;
};

type AccountLoad =
  | { kind: "idle" }
  | { kind: "error"; request: ScopeRequest; message: string }
  | { kind: "ready"; request: ScopeRequest; scope: PersonalScope };

type TournamentLoad =
  | { kind: "idle" }
  | { kind: "error"; scope: PersonalScope; playerId: string; message: string }
  | { kind: "ready"; scope: PersonalScope; playerId: string; data: LoadedPersonalData };

const ACCOUNT_IDLE: AccountLoad = { kind: "idle" };
const TOURNAMENT_IDLE: TournamentLoad = { kind: "idle" };
const NO_PLAYERS: PersonalScopePlayer[] = [];

function readErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

export function usePersonalResultsData(
  user: User | null,
  tournaments: PublicTournamentIndexEntry[],
  revision?: number,
): PersonalResultsDataState {
  const [accountLoad, setAccountLoad] = useState<AccountLoad>(ACCOUNT_IDLE);
  const [selection, setSelection] = useState<{ scope: PersonalScope; playerId: string } | null>(null);
  const [tournamentLoad, setTournamentLoad] = useState<TournamentLoad>(TOURNAMENT_IDLE);

  const [recoveringRequest, setRecoveringRequest] = useState<ScopeRequest | null>(null);

  useEffect(() => {
    setRecoveringRequest(null);
    setAccountLoad(ACCOUNT_IDLE);
    setSelection(null);
    if (!user) return;

    let isCancelled = false;
    const controller = new AbortController();
    const request = { user, tournaments, revision };
    void loadPersonalScopeWithRecovery(user, tournaments, revision, controller.signal, () => {
      if (!isCancelled) setRecoveringRequest(request);
    }).then((scope) => {
      if (isCancelled) return;
      if (!scope.visiblePlayers.length) {
        throw new Error(noVisiblePlayersMessage(scope.role));
      }
      setAccountLoad({ kind: "ready", request, scope });
    }).catch((error: unknown) => {
      if (!isCancelled) {
        setAccountLoad({
          kind: "error", request,
          message: readErrorMessage(error, "ログインアカウントを読み込めませんでした。"),
        });
      }
    });

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [user, tournaments, revision]);

  // 新しい利用者・公開版の初回描画でも、直前の利用者の範囲は表示しない。
  const account = accountLoad.kind !== "idle"
    && accountLoad.request.user === user && accountLoad.request.tournaments === tournaments
    && Object.is(accountLoad.request.revision, revision) ? accountLoad : ACCOUNT_IDLE;
  const scope = account.kind === "ready" ? account.scope : null;
  const selectedPlayerId = scope
    ? (selection?.scope === scope ? selection.playerId : scope.visiblePlayers[0]["management-id"])
    : "";

  function setSelectedPlayerId(playerId: string) {
    if (scope?.visiblePlayers.some((player) => player["management-id"] === playerId)) {
      setSelection({ scope, playerId });
    }
  }

  useEffect(() => {
    setTournamentLoad(TOURNAMENT_IDLE);
    if (!scope || !selectedPlayerId) return;

    const participatingTournaments = scope.managedTournaments.filter(
      tournament => tournament["participant-ids"].includes(selectedPlayerId),
    );
    if (participatingTournaments.length === 0) {
      setTournamentLoad({
        kind: "ready", scope, playerId: selectedPlayerId,
        data: { playerId: selectedPlayerId, tournaments: [] },
      });
      return;
    }

    let isCancelled = false;
    void loadPrivateDataKeys().then(async (keyDocument) => {
      if (isCancelled) return;
      const data = await loadPersonalTournamentData(participatingTournaments, selectedPlayerId, keyDocument);
      if (!isCancelled) {
        setTournamentLoad({ kind: "ready", scope, playerId: selectedPlayerId, data });
      }
    }).catch((error: unknown) => {
      if (!isCancelled) {
        setTournamentLoad({
          kind: "error", scope, playerId: selectedPlayerId,
          message: readErrorMessage(error, "戦績を読み込めませんでした。"),
        });
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [scope, selectedPlayerId]);

  const results = tournamentLoad.kind !== "idle"
    && tournamentLoad.scope === scope && tournamentLoad.playerId === selectedPlayerId
    ? tournamentLoad : TOURNAMENT_IDLE;

  return {
    linkedPlayers: scope?.visiblePlayers ?? NO_PLAYERS,
    selectedPlayerId,
    setSelectedPlayerId,
    personalData: results.kind === "ready" ? results.data : null,
    role: scope?.role ?? null,
    isPublicationUpdating: !!recoveringRequest && recoveringRequest.user === user
      && recoveringRequest.tournaments === tournaments && Object.is(recoveringRequest.revision, revision),
    isLoading: (!!user && account.kind === "idle") || (!!selectedPlayerId && results.kind === "idle"),
    loadError: account.kind === "error" ? account.message : results.kind === "error" ? results.message : "",
  };
}
