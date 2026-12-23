import { useEffect, useMemo, useState } from "react";
import { nextPendingInResultOrder, sortMatchesForResultEntry } from "@core/schedule/resultEntry";
import type { TournamentBundle } from "@workspace/types/workspaceType";

/** 対戦の表示順、選択中の試合、保存結果が反映された後の選択を管理する。 */
export function useMatchEntrySelection(bundle: TournamentBundle | null) {
  const [currentMatchId, setCurrentMatchId] = useState("");
  const [advanceAfterMatchId, setAdvanceAfterMatchId] = useState("");
  const [shouldSelectFirstPending, setShouldSelectFirstPending] = useState(false);

  const tournament = bundle?.tournament;
  const matches = bundle?.matches;
  const inputOrderedMatches = useMemo(
    () => tournament && matches ? sortMatchesForResultEntry(tournament, matches) : [],
    [tournament, matches],
  );
  const currentMatch = inputOrderedMatches.find((match) => {
    return match["match-id"] === currentMatchId;
  }) ?? null;

  useEffect(() => {
    if (!bundle) {
      setCurrentMatchId("");
      setAdvanceAfterMatchId("");
      setShouldSelectFirstPending(false);
      return;
    }

    const firstPendingMatch = inputOrderedMatches.find((match) => {
      return match.status === "pending";
    }) ?? null;

    if (advanceAfterMatchId) {
      const savedMatchIndex = inputOrderedMatches.findIndex((match) => {
        return match["match-id"] === advanceAfterMatchId;
      });
      const savedMatch = inputOrderedMatches[savedMatchIndex] ?? null;
      const isSavedResultReflected = savedMatch?.status === "completed";
      if (isSavedResultReflected) {
        const nextPendingMatch = nextPendingInResultOrder(inputOrderedMatches, savedMatchIndex);
        if (nextPendingMatch) {
          setCurrentMatchId(nextPendingMatch["match-id"]);
        }
        setAdvanceAfterMatchId("");
        return;
      }
    }

    if (shouldSelectFirstPending && firstPendingMatch) {
      setCurrentMatchId(firstPendingMatch["match-id"]);
      setShouldSelectFirstPending(false);
      return;
    }

    if (!currentMatch) {
      setCurrentMatchId(
        firstPendingMatch?.["match-id"]
          ?? inputOrderedMatches.at(0)?.["match-id"]
          ?? "",
      );
    }
  }, [
    advanceAfterMatchId,
    bundle,
    currentMatchId,
    currentMatch,
    inputOrderedMatches,
    shouldSelectFirstPending,
  ]);

  function selectMatch(matchId: string) {
    setAdvanceAfterMatchId("");
    setShouldSelectFirstPending(false);
    setCurrentMatchId(matchId);
  }

  return { inputOrderedMatches, currentMatch, currentMatchId, selectMatch, setAdvanceAfterMatchId, setShouldSelectFirstPending };
}
