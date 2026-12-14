import { useRef } from "react";
import { currentTimestamp } from "@shared/date";
import { formErrorMessage } from "@shared/formErrorMessage";
import type { MatchRecord } from "@shared/types";
import { prepareMatchScoreSubmission, type MatchEntryScores } from "./matchEntryScoreSubmission";

interface MatchEntryScoreSubmission {
  onSaveMatch: (tournamentId: string, match: MatchRecord) => Promise<void>;
  onError: (message: string) => void;
  onAdvanceAfter: (matchId: string) => void;
}

export function useMatchEntryScoreSubmission({ onSaveMatch, onError, onAdvanceAfter }: MatchEntryScoreSubmission) {
  const generation = useRef(0);

  function invalidate() {
    // 外部への保存自体は取り消さず、古い結果による画面更新だけを止める。
    generation.current += 1;
  }

  async function submit(tournamentId: string, match: MatchRecord, scores: MatchEntryScores) {
    onError("");
    const active = ++generation.current;
    const timestamp = currentTimestamp();
    try {
      const updatedMatch = prepareMatchScoreSubmission(match, scores, timestamp);
      await onSaveMatch(tournamentId, updatedMatch);
      if (generation.current !== active) return;
      onAdvanceAfter(updatedMatch["match-id"]);
    } catch (error) {
      if (generation.current !== active) return;
      onAdvanceAfter("");
      onError(formErrorMessage(error, "結果を保存できませんでした。"));
    }
  }

  return { submit, invalidate };
}
