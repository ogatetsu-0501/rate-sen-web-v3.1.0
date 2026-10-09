import type { TournamentBundle } from "@workspace/types/workspaceType";
import { tournamentStructureLabel } from "./tournamentFormModel";

interface TournamentListProps {
  tournaments: TournamentBundle[];
  isBusy: boolean;
  onOpen: (tournamentId: string) => void;
  onEdit: (tournamentId: string) => void;
  onDelete: (bundle: TournamentBundle) => Promise<void>;
}

export function TournamentList({ tournaments, isBusy, onOpen, onEdit, onDelete }: TournamentListProps) {
  if (!tournaments.length) {
    return <p className="empty-message">大会はまだありません。</p>;
  }

  return tournaments.map((bundle) => {
    const tournament = bundle.tournament;
    return (
      <article className="tournament-record" key={tournament["tournament-id"]}>
        <button className="record-button" type="button" onClick={() => onOpen(tournament["tournament-id"])}>
          <span>{tournament["held-on"]}</span>
          <strong>{tournament["tournament-name"]}</strong>
          <small>
            {tournament["participant-ids"].length}名 / {tournamentStructureLabel(tournament)} / {tournament["finalized-at"] ? "確定" : "入力中"}
          </small>
        </button>
        <button className="secondary-link" type="button" onClick={() => onEdit(tournament["tournament-id"])}>修正</button>
        <button
          className="danger-link"
          type="button"
          disabled={isBusy}
          onClick={() => {
            if (window.confirm(`${tournament["tournament-name"]}を削除しますか？`)) {
              void onDelete(bundle);
            }
          }}
        >
          削除
        </button>
      </article>
    );
  });
}
