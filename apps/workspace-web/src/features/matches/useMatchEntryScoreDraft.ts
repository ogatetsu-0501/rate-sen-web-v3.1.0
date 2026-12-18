import { useEffect, useState } from "react";
import type { MatchRecord } from "@shared/types";

/** 保存済みスコアと、現在の試合で編集している値だけを同期する。 */
export function useMatchEntryScoreDraft(match: MatchRecord | null | undefined) {
  const [player1Score, setPlayer1Score] = useState<number | null>(null);
  const [player2Score, setPlayer2Score] = useState<number | null>(null);
  const [isForfeit, setIsForfeit] = useState(false);

  const scoreSourceKey = match ? JSON.stringify([
    match["match-id"],
    match["player-1-management-id"],
    match["player-2-management-id"],
    match["round-name"],
    match["group-name"],
    match.status,
  ]) : "";
  const savedPlayer1Score = match?.["player-1-score"] ?? null;
  const savedPlayer2Score = match?.["player-2-score"] ?? null;
  const savedIsForfeit = match?.["is-forfeit"] ?? false;

  useEffect(() => {
    // 試合一覧だけが更新されても、表示中の試合と保存済み結果が同じなら編集中の値を保持します。
    setPlayer1Score(savedPlayer1Score);
    setPlayer2Score(savedPlayer2Score);
    setIsForfeit(savedIsForfeit);
  }, [scoreSourceKey, savedPlayer1Score, savedPlayer2Score, savedIsForfeit]);

  return { player1Score, player2Score, isForfeit, setPlayer1Score, setPlayer2Score, setIsForfeit };
}
