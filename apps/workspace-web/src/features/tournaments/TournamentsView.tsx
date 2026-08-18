import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type {
  MatchRecord,
  PlayerRecord,
  RatingState,
  TournamentRecord,
} from "@shared/types";
import {
  assignPreliminaryGroups,
  buildPreliminarySchedule,
  validateTournament,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { TournamentUpdateInput } from "./types";

interface TournamentsViewProps {
  players: PlayerRecord[];
  tournaments: TournamentBundle[];
  currentStates: Record<string, RatingState>;
  isBusy: boolean;
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onOpen: (tournamentId: string) => void;
  onDelete: (bundle: TournamentBundle) => Promise<void>;
  onUpdate: (input: TournamentUpdateInput) => Promise<void>;
}

function createTournamentId(heldOn: string): string {
  const datePart = heldOn.replaceAll("-", "") || "undated";
  return `tournament-${datePart}-${crypto.randomUUID().slice(0, 8)}`;
}

/** 大会作成、参加者選択、リーグ自動編成を行います。 */
export function TournamentsView({
  players,
  tournaments,
  currentStates,
  isBusy,
  onCreate,
  onOpen,
  onDelete,
  onUpdate,
}: TournamentsViewProps) {
  const [name, setName] = useState("");
  const [heldOn, setHeldOn] = useState(new Date().toISOString().slice(0, 10));
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [editTournamentId, setEditTournamentId] = useState("");
  const [editName, setEditName] = useState("");
  const [editHeldOn, setEditHeldOn] = useState("");
  const [editParticipantIds, setEditParticipantIds] = useState<string[]>([]);
  const [editPlacements, setEditPlacements] = useState<string[]>(["", "", "", ""]);
  const activePlayers = useMemo(() => {
    return players.filter((player) => player["is-active"]);
  }, [players]);


  const editBundle = tournaments.find((bundle) => {
    return bundle.tournament["tournament-id"] === editTournamentId;
  }) ?? null;

  useEffect(() => {
    if (!tournaments.length) {
      setEditTournamentId("");
      return;
    }
    const target = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === editTournamentId;
    }) ?? tournaments.at(0);
    if (!target) {
      return;
    }
    setEditTournamentId(target.tournament["tournament-id"]);
    setEditName(target.tournament["tournament-name"]);
    setEditHeldOn(target.tournament["held-on"]);
    setEditParticipantIds([...target.tournament["participant-ids"]]);
    setEditPlacements(Array.from({ length: 4 }, (_, index) => {
      return target.tournament["placement-player-ids"][index] ?? "";
    }));
  }, [tournaments, editTournamentId]);

  function selectEditTournament(tournamentId: string) {
    const target = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === tournamentId;
    });
    if (!target) {
      return;
    }
    setEditTournamentId(tournamentId);
    setEditName(target.tournament["tournament-name"]);
    setEditHeldOn(target.tournament["held-on"]);
    setEditParticipantIds([...target.tournament["participant-ids"]]);
    setEditPlacements(Array.from({ length: 4 }, (_, index) => {
      return target.tournament["placement-player-ids"][index] ?? "";
    }));
  }

  function toggleEditParticipant(playerId: string) {
    setEditParticipantIds((current) => {
      return current.includes(playerId)
        ? current.filter((candidateId) => candidateId !== playerId)
        : [...current, playerId];
    });
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editBundle) {
      return;
    }
    setError("");
    const placementPlayerIds = editPlacements.filter((playerId) => !!playerId);
    const hasDuplicatePlacement = new Set(placementPlayerIds).size !== placementPlayerIds.length;
    if (hasDuplicatePlacement) {
      setError("ベスト4に同じ選手を複数指定できません。");
      return;
    }
    const hasOutsidePlacement = placementPlayerIds.some((playerId) => {
      return !editParticipantIds.includes(playerId);
    });
    if (hasOutsidePlacement) {
      setError("ベスト4は大会参加者から選択してください。");
      return;
    }

    const nextTournament: TournamentRecord = {
      ...editBundle.tournament,
      "tournament-name": editName.trim(),
      "held-on": editHeldOn,
      "participant-ids": editParticipantIds,
      "placement-player-ids": placementPlayerIds,
    };
    try {
      validateTournament(nextTournament);
      const oldParticipantKey = [...editBundle.tournament["participant-ids"]].sort().join(":");
      const nextParticipantKey = [...editParticipantIds].sort().join(":");
      const participantsChanged = oldParticipantKey !== nextParticipantKey;
      if (participantsChanged) {
        const shouldReset = window.confirm(
          "参加者を変更すると総当たり表・対戦順・入力済み結果・順位確定・決勝を再生成します。確定済み大会は一度未確定へ戻り、公開対象から外してレートを再計算します。続けますか？",
        );
        if (!shouldReset) {
          return;
        }
      }
      await onUpdate({
        "tournament-id": editBundle.tournament["tournament-id"],
        "tournament-name": editName.trim(),
        "held-on": editHeldOn,
        "participant-ids": editParticipantIds,
        "placement-player-ids": placementPlayerIds,
      });
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "大会情報を更新できませんでした。");
    }
  }

  function toggleParticipant(playerId: string) {
    const isSelected = participantIds.includes(playerId);
    setParticipantIds(
      isSelected
        ? participantIds.filter((candidateId) => candidateId !== playerId)
        : [...participantIds, playerId],
    );
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const timestamp = currentTimestamp();
    const tournamentId = createTournamentId(heldOn);
    const tournament: TournamentRecord = {
      "tournament-id": tournamentId,
      "tournament-name": name.trim(),
      "held-on": heldOn,
      "participant-ids": participantIds,
      "preliminary-groups": {},
      "group-janken-orders": {},
      "confirmed-preliminary-rankings": {},
      "preliminary-finalized-at": "",
      "placement-player-ids": [],
      "bey-entries": {},
      "finalized-at": "",
      "created-at": timestamp,
      "updated-at": timestamp,
      revision: 1,
    };
    try {
      validateTournament(tournament);
      tournament["preliminary-groups"] = assignPreliminaryGroups(
        participantIds,
        currentStates,
        tournamentId,
      );
      const schedule = buildPreliminarySchedule(tournament);
      const matches: MatchRecord[] = schedule.map((scheduledMatch) => ({
        "match-id": `match-${crypto.randomUUID()}`,
        "player-1-management-id": scheduledMatch["player-1-management-id"],
        "player-2-management-id": scheduledMatch["player-2-management-id"],
        "player-1-score": null,
        "player-2-score": null,
        "round-name": PRELIMINARY_ROUND,
        "group-name": scheduledMatch["group-name"],
        "is-forfeit": false,
        "match-order": scheduledMatch["match-order"],
        status: "pending",
        "created-at": timestamp,
        "updated-at": timestamp,
      }));
      await onCreate({ tournament, matches });
      setName("");
      setParticipantIds([]);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "作成できませんでした。");
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="tournaments-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">TOURNAMENTS</p>
          <h2 id="tournaments-title">大会</h2>
        </div>
      </header>

      <div className="split-layout">
        <div className="list-panel">
          {!tournaments.length ? (
            <p className="empty-message">大会はまだありません。</p>
          ) : (
            tournaments.map((bundle) => (
              <article className="tournament-record" key={bundle.tournament["tournament-id"]}>
                <button
                  className="record-button"
                  type="button"
                  onClick={() => onOpen(bundle.tournament["tournament-id"])}
                >
                  <span>{bundle.tournament["held-on"]}</span>
                  <strong>{bundle.tournament["tournament-name"]}</strong>
                  <small>
                    {bundle.tournament["participant-ids"].length}名 / {
                      bundle.tournament["finalized-at"] ? "確定" : "入力中"
                    }
                  </small>
                </button>
                <button
                  className="secondary-link"
                  type="button"
                  onClick={() => selectEditTournament(bundle.tournament["tournament-id"])}
                >
                  修正
                </button>
                <button
                  className="danger-link"
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    const shouldDelete = window.confirm(
                      `${bundle.tournament["tournament-name"]}を削除しますか？`,
                    );
                    if (shouldDelete) {
                      void onDelete(bundle);
                    }
                  }}
                >
                  削除
                </button>
              </article>
            ))
          )}
        </div>

        <form className="editor-card" onSubmit={handleCreate}>
          <h3>新しい大会</h3>
          <div className="form-grid">
            <label>
              <span>大会名</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              <span>開催日</span>
              <input type="date" value={heldOn} onChange={(event) => setHeldOn(event.target.value)} />
            </label>
          </div>

          <fieldset className="participant-fieldset">
            <legend>参加者（{participantIds.length}名）</legend>
            <div className="participant-grid">
              {activePlayers.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={participantIds.includes(player["management-id"])}
                    onChange={() => toggleParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-action" type="submit" disabled={isBusy}>
            {isBusy ? "作成中…" : "リーグと対戦順を作成"}
          </button>
        </form>
      </div>

      {!!editBundle && (
        <form className="editor-card tournament-edit-card" onSubmit={handleUpdate}>
          <div className="section-heading">
            <div>
              <p className="section-kicker">EDIT TOURNAMENT</p>
              <h3>大会情報を修正</h3>
            </div>
            <select value={editTournamentId} onChange={(event) => selectEditTournament(event.target.value)}>
              {tournaments.map((bundle) => (
                <option key={bundle.tournament["tournament-id"]} value={bundle.tournament["tournament-id"]}>
                  {bundle.tournament["held-on"]}｜{bundle.tournament["tournament-name"]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-grid">
            <label><span>大会名</span><input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
            <label><span>開催日</span><input type="date" value={editHeldOn} onChange={(event) => setEditHeldOn(event.target.value)} /></label>
          </div>
          <fieldset className="participant-fieldset">
            <legend>参加者（{editParticipantIds.length}名）</legend>
            <div className="participant-grid">
              {players.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input type="checkbox" checked={editParticipantIds.includes(player["management-id"])} onChange={() => toggleEditParticipant(player["management-id"])} />
                  <span>{player["management-id"]}｜{player["player-name"]}{player["is-active"] ? "" : "（無効）"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="placement-fieldset">
            <legend>ベスト4（必要な場合だけ修正）</legend>
            <div className="form-grid form-grid--four">
              {["1位", "2位", "3位", "4位"].map((label, index) => (
                <label key={label}>
                  <span>{label}</span>
                  <select value={editPlacements[index] ?? ""} onChange={(event) => setEditPlacements((current) => current.map((value, currentIndex) => currentIndex === index ? event.target.value : value))}>
                    <option value="">未設定</option>
                    {editParticipantIds.map((playerId) => (
                      <option value={playerId} key={playerId}>{players.find((player) => player["management-id"] === playerId)?.["player-name"] ?? playerId}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="field-note">参加者変更だけは対戦構造が変わるため大会を未確定へ戻して再生成します。大会名・ベスト4・開催順が変わらない日付修正はレートを再計算しません。</p>
          <button className="primary-action" type="submit" disabled={isBusy}>大会情報を保存</button>
        </form>
      )}
    </section>
  );
}
