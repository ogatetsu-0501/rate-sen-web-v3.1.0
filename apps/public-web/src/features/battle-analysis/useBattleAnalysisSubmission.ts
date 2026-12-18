import { useState } from "react";
import { formErrorMessage } from "@shared/formErrorMessage";
import { submitBattleAnalysisBatch } from "./battleAnalysisStore";
import type { BattleAnalysisBatch, BattleAnalysisDraft } from "./types";

export function useBattleAnalysisSubmission(
  onSubmitted: (batch: BattleAnalysisBatch, eventCount: number) => void,
  onError: (message: string) => void,
) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(ownerId: string, draft: BattleAnalysisDraft) {
    setIsSubmitting(true);
    onError("");
    const batch: BattleAnalysisBatch = {
      version: 1,
      "owner-id": ownerId,
      "left-bey": draft["left-bey"],
      "right-bey": draft["right-bey"],
      events: draft.events,
      "created-at": new Date().toISOString(),
    };
    try {
      const saved = await submitBattleAnalysisBatch(batch);
      onSubmitted(saved, batch.events.length);
    } catch (error) {
      onError(formErrorMessage(error, "送信に失敗しました。"));
    } finally {
      setIsSubmitting(false);
    }
  }

  return { isSubmitting, submit };
}
