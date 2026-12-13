import { formErrorMessage } from "@workspace/lib/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
  MAX_MATCH_SCORE,
} from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type {
  MatchRecord,
  PlayerRecord,
  PreliminaryGroupName,
  TournamentRecord,
} from "@shared/types";
import { buildConfirmedPreliminaryRankings, calculateGroupStandings, unresolvedJankenGroups, validatePreliminaryResultsComplete } from "@core/standings";
import { derivePlacements, tournamentFormatOf, tournamentHasPreliminary } from "@core/bracket";
import { nextPendingInResultOrder, sortMatchesForResultEntry } from "@core/schedule/resultEntry";
import { validateCompletedMatch } from "@core/validation";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";

interface MatchEntryViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  selectedTournamentId: string;
  isBusy: boolean;
  canEditTournament?: (tournament: TournamentRecord) => boolean;
  onSelectTournament: (tournamentId: string) => void;
  onSaveMatch: (tournamentId: string, match: MatchRecord) => Promise<void>;
  onFinalizePreliminary: (
    tournament: TournamentRecord,
    matches: MatchRecord[],
  ) => Promise<void>;
  onFinalizeTournament: (bundle: TournamentBundle) => Promise<void>;
}

function playerName(playersById: Map<string, PlayerRecord>, playerId: string): string {
  const player = playersById.get(playerId);
  return player ? `${player["management-id"]}｜${player["player-name"]}` : playerId;
}

function shortPlayerName(
  playersById: Map<string, PlayerRecord>,
  playerId: string,
): string {
  return playersById.get(playerId)?.["player-name"] ?? playerId;
}

/** 1試合ずつ大きく表示し、予選順位確定から大会確定まで操作します。 */
export function MatchEntryView(props: MatchEntryViewProps) {
  // 大会が変われば、保存中の結果に紐づく選択やエラーを次の大会へ引き継ぎません。
  return <TournamentMatchEntry key={props.selectedTournamentId} {...props} />;
}

function TournamentMatchEntry({
  players,
  tournaments,
  selectedTournamentId,
  isBusy,
  canEditTournament,
  onSelectTournament,
  onSaveMatch,
  onFinalizePreliminary,
  onFinalizeTournament,
}: MatchEntryViewProps) {
  const bundle = tournaments.find((item) => {
    return item.tournament["tournament-id"] === selectedTournamentId;
  }) ?? null;
  const isEditable = !bundle || !canEditTournament || canEditTournament(bundle.tournament);
  const playersById = useMemo(() => {
    return new Map(players.map((player) => [player["management-id"], player]));
  }, [players]);
  const [currentMatchId, setCurrentMatchId] = useState("");
  const [player1Score, setPlayer1Score] = useState<number | null>(null);
  const [player2Score, setPlayer2Score] = useState<number | null>(null);
  const [isForfeit, setIsForfeit] = useState(false);
  const [error, setError] = useState("");
  const [jankenDrafts, setJankenDrafts] = useState<Partial<Record<PreliminaryGroupName, string[]>>>({});
  const [isJankenOpen, setIsJankenOpen] = useState(false);
  const entryTitleRef = useRef<HTMLHeadingElement>(null);
  const jankenTitleRef = useRef<HTMLHeadingElement>(null);
  const jankenTriggerRef = useRef<HTMLButtonElement>(null);
  const jankenFinalizedRef = useRef(false);
  const movedJankenButtonRef = useRef<HTMLButtonElement | null>(null);
  const matchSaveGeneration = useRef(0);
  const [advanceAfterMatchId, setAdvanceAfterMatchId] = useState("");
  const [shouldSelectFirstPending, setShouldSelectFirstPending] = useState(false);

  const inputOrderedMatches = useMemo(() => {
    if (!bundle) {
      return [];
    }
    return sortMatchesForResultEntry(bundle.tournament, bundle.matches);
  }, [bundle]);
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
    const selectedMatch = inputOrderedMatches.find((match) => {
      return match["match-id"] === currentMatchId;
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

    if (!selectedMatch) {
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
    inputOrderedMatches,
    shouldSelectFirstPending,
  ]);

  const scoreSourceKey = currentMatch ? JSON.stringify([
    currentMatch["match-id"],
    currentMatch["player-1-management-id"],
    currentMatch["player-2-management-id"],
    currentMatch["round-name"],
    currentMatch["group-name"],
    currentMatch.status,
  ]) : "";
  const savedPlayer1Score = currentMatch?.["player-1-score"] ?? null;
  const savedPlayer2Score = currentMatch?.["player-2-score"] ?? null;
  const savedIsForfeit = currentMatch?.["is-forfeit"] ?? false;

  useEffect(() => {
    // 試合一覧だけが更新されても、表示中の試合と保存済み結果が同じなら編集中の値を保持します。
    setPlayer1Score(savedPlayer1Score);
    setPlayer2Score(savedPlayer2Score);
    setIsForfeit(savedIsForfeit);
  }, [scoreSourceKey, savedPlayer1Score, savedPlayer2Score, savedIsForfeit]);

  async function handleSaveMatch() {
    if (!bundle || !currentMatch) {
      return;
    }
    setError("");
    const generation = ++matchSaveGeneration.current;
    const updatedMatch: MatchRecord = {
      ...currentMatch,
      "player-1-score": player1Score,
      "player-2-score": player2Score,
      "is-forfeit": isForfeit,
      status: "completed",
      "updated-at": currentTimestamp(),
    };
    try {
      validateCompletedMatch(updatedMatch);
      await onSaveMatch(bundle.tournament["tournament-id"], updatedMatch);
      if (matchSaveGeneration.current !== generation) return;
      setAdvanceAfterMatchId(updatedMatch["match-id"]);
    } catch (caughtError) {
      if (matchSaveGeneration.current !== generation) return;
      setAdvanceAfterMatchId("");
      setError(formErrorMessage(caughtError, "結果を保存できませんでした。"));
    }
  }

  function openPreliminaryFinalization() {
    if (!bundle) {
      return;
    }
    setError("");
    try {
      validatePreliminaryResultsComplete(bundle.tournament, bundle.matches);
      const unresolved = unresolvedJankenGroups(bundle.tournament, bundle.matches);
      if (Object.keys(unresolved).length) {
        jankenFinalizedRef.current = false;
        setJankenDrafts(unresolved);
        setIsJankenOpen(true);
        return;
      }
      void finalizePreliminary(bundle.tournament);
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "予選順位を確定できませんでした。"));
    }
  }

  async function finalizePreliminary(baseTournament: TournamentRecord) {
    if (!bundle) {
      return;
    }
    setError("");
    try {
      const timestamp = currentTimestamp();
      const tournamentWithJanken: TournamentRecord = {
        ...baseTournament,
        "group-janken-orders": {
          ...baseTournament["group-janken-orders"],
          ...jankenDrafts,
        },
      };
      const rankings = buildConfirmedPreliminaryRankings(
        tournamentWithJanken,
        bundle.matches,
      );
      const finalizedTournament: TournamentRecord = {
        ...tournamentWithJanken,
        "confirmed-preliminary-rankings": rankings,
        "preliminary-finalized-at": timestamp,
        "updated-at": timestamp,
        revision: tournamentWithJanken.revision + 1,
      };
      await onFinalizePreliminary(finalizedTournament, bundle.matches);
      if (isJankenOpen) jankenFinalizedRef.current = true;
      setShouldSelectFirstPending(true);
      setIsJankenOpen(false);
      setJankenDrafts({});
    } catch (caughtError) {
      setShouldSelectFirstPending(false);
      setError(formErrorMessage(caughtError, "予選順位を確定できませんでした。"));
    }
  }

  useLayoutEffect(() => {
    if (!isJankenOpen) return;

    const trigger = jankenTriggerRef.current;
    const entryTitle = entryTitleRef.current;
    jankenTitleRef.current?.focus();
    return () => {
      if (!jankenFinalizedRef.current && trigger?.isConnected && !trigger.disabled) {
        trigger.focus();
      } else if (entryTitle?.isConnected) {
        entryTitle.focus();
      }
    };
  }, [isJankenOpen]);

  useLayoutEffect(() => {
    const movedButton = movedJankenButtonRef.current;
    movedJankenButtonRef.current = null;
    if (!movedButton?.isConnected) return;

    const nextButton = movedButton.disabled
      ? movedButton.parentElement?.querySelector<HTMLButtonElement>("button:enabled")
      : movedButton;
    nextButton?.focus();
  }, [jankenDrafts]);

  function handleJankenKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setIsJankenOpen(false);
      return;
    }
    if (event.key !== "Tab") return;

    // 操作できない並べ替えボタンは、移動先に含めない。
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const current = buttons.findIndex(button => button === document.activeElement);
    const next = event.shiftKey
      ? buttons[(current <= 0 ? buttons.length : current) - 1]
      : buttons[(current + 1) % buttons.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  function moveJankenPlayer(
    groupName: PreliminaryGroupName,
    playerIndex: number,
    direction: -1 | 1,
    control: HTMLButtonElement,
  ) {
    const values = [...(jankenDrafts[groupName] ?? [])];
    const targetIndex = playerIndex + direction;
    const isOutside = targetIndex < 0 || targetIndex >= values.length;
    if (isOutside) {
      return;
    }
    if (document.activeElement === control) movedJankenButtonRef.current = control;
    const currentValue = values[playerIndex];
    values[playerIndex] = values[targetIndex];
    values[targetIndex] = currentValue;
    setJankenDrafts({ ...jankenDrafts, [groupName]: values });
  }

  if (!bundle) {
    return (
      <section className="workspace-section">
        <header className="section-heading">
          <div><p className="section-kicker">RESULTS</p><h2>結果入力</h2></div>
        </header>
        <label className="wide-select">
          <span>大会</span>
          <select value={selectedTournamentId} onChange={(event) => onSelectTournament(event.target.value)}>
            <option value="">選択してください</option>
            {tournaments.map((item) => (
              <option value={item.tournament["tournament-id"]} key={item.tournament["tournament-id"]}>
                {item.tournament["held-on"]}｜{item.tournament["tournament-name"]}
              </option>
            ))}
          </select>
        </label>
      </section>
    );
  }

  const tournamentFormat = tournamentFormatOf(bundle.tournament);
  const hasPreliminary = tournamentHasPreliminary(bundle.tournament);

  let preliminaryCount = 0;
  let completedPreliminaryCount = 0;
  let completedCount = 0;
  for (const match of inputOrderedMatches) {
    const isCompleted = match.status === "completed";
    if (isCompleted) completedCount += 1;
    if (match["round-name"] === PRELIMINARY_ROUND) {
      preliminaryCount += 1;
      if (isCompleted) completedPreliminaryCount += 1;
    }
  }
  const placements = derivePlacements(bundle.tournament, inputOrderedMatches);
  const expectedPlacementCount = Math.min(4, bundle.tournament["participant-ids"].length);
  const canFinalizeTournament = placements.length === expectedPlacementCount
    && !bundle.tournament["finalized-at"];
  const currentInputIndex = currentMatch
    ? inputOrderedMatches.findIndex((match) => match["match-id"] === currentMatch["match-id"])
    : -1;

  return (
    <section className="workspace-section" aria-labelledby="matches-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">RESULTS</p>
          <h2 id="matches-title" ref={entryTitleRef} tabIndex={-1}>結果入力</h2>
        </div>
        <span className="status-chip">
          {completedCount}/{inputOrderedMatches.length}入力済み
        </span>
      </header>

      <label className="wide-select">
        <span>大会</span>
        <select value={selectedTournamentId} onChange={(event) => onSelectTournament(event.target.value)}>
          {tournaments.map((item) => (
            <option value={item.tournament["tournament-id"]} key={item.tournament["tournament-id"]}>
              {item.tournament["held-on"]}｜{item.tournament["tournament-name"]}
            </option>
          ))}
        </select>
      </label>

      {!isEditable && <p className="field-note">この大会は閲覧専用です。結果の変更はできません。</p>}
      <div className="result-layout">
        <div className="match-list-panel">
          {inputOrderedMatches.map((match, index) => {
            const isPreliminary = match["round-name"] === PRELIMINARY_ROUND;
            const groupName = match["group-name"];
            const hasGroupName = !!groupName;
            const contextLabel = isPreliminary && hasGroupName
              ? preliminaryLeagueDisplayName(bundle.tournament["preliminary-league-count"], groupName)
              : match["round-name"];
            return (
              <button
                className={match["match-id"] === currentMatchId
                  ? "match-row match-row--selected"
                  : "match-row"}
                type="button"
                key={match["match-id"]}
                onClick={() => {
                  // 保存を取り消すのではなく、手動で選んだ試合を古い応答より優先します。
                  if (match["match-id"] !== currentMatchId) {
                    matchSaveGeneration.current += 1;
                    setError("");
                  }
                  setAdvanceAfterMatchId("");
                  setShouldSelectFirstPending(false);
                  setCurrentMatchId(match["match-id"]);
                }}
              >
                <span className="match-row__index">{index + 1}</span>
                <span className="match-row__content">
                  <strong>{contextLabel}</strong>
                  <span className="match-row__players">
                    {shortPlayerName(playersById, match["player-1-management-id"])}
                    <b>vs</b>
                    {shortPlayerName(playersById, match["player-2-management-id"])}
                  </span>
                </span>
                <span className="match-row__state">
                  {isPreliminary && <small>対戦順 #{match["match-order"]}</small>}
                  <small>{match.status === "completed" ? "入力済み" : "未入力"}</small>
                </span>
              </button>
            );
          })}
        </div>

        {currentMatch ? (
          <div className="score-card">
            <div className="score-card__meta">
              <span>入力 {currentInputIndex + 1}/{inputOrderedMatches.length}</span>
              <strong>{currentMatch["group-name"]
                ? `${preliminaryLeagueDisplayName(
                    bundle.tournament["preliminary-league-count"],
                    currentMatch["group-name"],
                  )}・対戦順 #${currentMatch["match-order"]}`
                : currentMatch["round-name"]}</strong>
            </div>

            <div className="score-matchup-label">
              <strong>{shortPlayerName(playersById, currentMatch["player-1-management-id"])}</strong>
              <span>vs</span>
              <strong>{shortPlayerName(playersById, currentMatch["player-2-management-id"])}</strong>
            </div>

            <div className="score-player">
              <h3>{playerName(playersById, currentMatch["player-1-management-id"])}</h3>
              <div className="score-buttons" aria-label="対戦者1のスコア">
                {Array.from({ length: MAX_MATCH_SCORE + 1 }, (_, score) => (
                  <button
                    className={player1Score === score ? "score-button score-button--selected" : "score-button"}
                    type="button"
                    key={score}
                    disabled={!isEditable}
                    onClick={() => setPlayer1Score(score)}
                  >{score}</button>
                ))}
              </div>
            </div>

            <div className="versus-mark">VS</div>

            <div className="score-player">
              <h3>{playerName(playersById, currentMatch["player-2-management-id"])}</h3>
              <div className="score-buttons" aria-label="対戦者2のスコア">
                {Array.from({ length: MAX_MATCH_SCORE + 1 }, (_, score) => (
                  <button
                    className={player2Score === score ? "score-button score-button--selected" : "score-button"}
                    type="button"
                    key={score}
                    disabled={!isEditable}
                    onClick={() => setPlayer2Score(score)}
                  >{score}</button>
                ))}
              </div>
            </div>

            <label className="check-field">
              <input type="checkbox" checked={isForfeit} disabled={!isEditable} onChange={(event) => setIsForfeit(event.target.checked)} />
              <span>不戦試合（予選順位には含め、レート計算から除外）</span>
            </label>
            {!isJankenOpen && <WorkspaceFormError message={error} />}
            <button className="primary-action" type="button" disabled={isBusy || !isEditable} onClick={() => void handleSaveMatch()}>
              {isBusy ? "保存中…" : "結果を保存して次へ"}
            </button>
          </div>
        ) : (
          <div className="editor-card"><p className="empty-message">試合がありません。</p></div>
        )}
      </div>

      {hasPreliminary && (
        <div className="workflow-panel">
          <div>
            <strong>{tournamentFormat === "league-only" ? "総当たり" : "予選"}</strong>
            <span>{completedPreliminaryCount}/{preliminaryCount}試合</span>
          </div>
          {!bundle.tournament["preliminary-finalized-at"] ? (
            <button className="secondary-action" type="button" disabled={isBusy || !isEditable} ref={jankenTriggerRef} onClick={openPreliminaryFinalization}>
              {tournamentFormat === "league-only" ? "総当たり順位を確認・確定" : "予選順位を確認・確定"}
            </button>
          ) : (
            <span className="complete-label">順位確定済み</span>
          )}
        </div>
      )}

      {hasPreliminary && !!bundle.tournament["preliminary-finalized-at"] && (
        <div className="standings-grid">
          {PRELIMINARY_GROUPS.map((groupName) => {
            const groupPlayers = bundle.tournament["preliminary-groups"][groupName] ?? [];
            if (!groupPlayers.length) {
              return null;
            }
            const standings = calculateGroupStandings(bundle.tournament, bundle.matches, groupName);
            return (
              <article className="standings-card" key={groupName}>
                <h3>{preliminaryLeagueDisplayName(bundle.tournament["preliminary-league-count"], groupName)}</h3>
                <ol>
                  {standings.map((standing) => (
                    <li key={standing["management-id"]}>
                      <span>{standing.rank}</span>
                      <strong>{playerName(playersById, standing["management-id"])}</strong>
                      <small>{standing.wins}勝 / 得失点{standing["point-difference"] >= 0 ? "+" : ""}{standing["point-difference"]}</small>
                    </li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      )}

      {canFinalizeTournament && (
        <div className="publish-panel">
          <div>
            <strong>1〜4位を自動確定できます</strong>
            <p>{placements.map((playerId, index) => `${index + 1}位 ${playerName(playersById, playerId)}`).join(" / ")}</p>
          </div>
          <button className="primary-action" type="button" disabled={isBusy || !isEditable} onClick={() => void onFinalizeTournament(bundle)}>
            大会を確定してレートを更新
          </button>
        </div>
      )}

      {!!bundle.tournament["finalized-at"] && (
        <p className="published-message">この大会は確定済みです。</p>
      )}

      {isJankenOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="janken-title" onKeyDown={handleJankenKeys}>
          <div className="modal-card">
            <h2 id="janken-title" ref={jankenTitleRef} tabIndex={-1}>じゃんけん後の順</h2>
            <p>同率になった選手を、紙で決めた上位順へ並べてください。</p>
            {PRELIMINARY_GROUPS.map((groupName) => {
              const playerIds = jankenDrafts[groupName] ?? [];
              if (!playerIds.length) {
                return null;
              }
              return (
                <div className="janken-group" key={groupName}>
                  <h3>{preliminaryLeagueDisplayName(bundle.tournament["preliminary-league-count"], groupName)}</h3>
                  {playerIds.map((playerId, index) => (
                    <div className="janken-row" key={playerId}>
                      <span>{index + 1}</span>
                      <strong>{playerName(playersById, playerId)}</strong>
                      <button type="button" disabled={!index}
                        aria-label={`${playerName(playersById, playerId)}を上へ`}
                        onClick={(event) => moveJankenPlayer(groupName, index, -1, event.currentTarget)}>↑</button>
                      <button type="button" disabled={index === playerIds.length - 1}
                        aria-label={`${playerName(playersById, playerId)}を下へ`}
                        onClick={(event) => moveJankenPlayer(groupName, index, 1, event.currentTarget)}>↓</button>
                    </div>
                  ))}
                </div>
              );
            })}
            {<WorkspaceFormError message={error} />}
            <div className="modal-actions">
              <button className="secondary-action" type="button" onClick={() => setIsJankenOpen(false)}>戻る</button>
              <button className="primary-action" type="button" disabled={isBusy || !isEditable} onClick={() => void finalizePreliminary(bundle.tournament)}>この順で確定</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
