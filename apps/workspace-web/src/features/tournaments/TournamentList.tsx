export interface TournamentListItem {
  id: string;
  heldOn: string;
  name: string;
  participantCount: number;
  structureLabel: string;
  isFinalized: boolean;
  isEditable: boolean;
}

interface TournamentListProps {
  items: readonly TournamentListItem[];
  isBusy: boolean;
  onOpen: (tournamentId: string) => void;
  onEdit: (tournamentId: string) => void;
  onDelete: (tournamentId: string) => Promise<void>;
}

export function TournamentList({ items, isBusy, onOpen, onEdit, onDelete }: TournamentListProps) {
  if (!items.length) {
    return <p className="empty-message">大会はまだありません。</p>;
  }

  return items.map(({ id, heldOn, name, participantCount, structureLabel, isFinalized, isEditable }) => (
    <article className="tournament-record" key={id}>
      <button className="record-button" type="button" onClick={() => onOpen(id)}>
        <span>{heldOn}</span>
        <strong>{name}</strong>
        <small>{participantCount}名 / {structureLabel} / {isFinalized ? "確定" : "入力中"}</small>
      </button>
      {isEditable && <button className="secondary-link" type="button" onClick={() => onEdit(id)}>修正</button>}
      {isEditable && <button
        className="danger-link"
        type="button"
        disabled={isBusy}
        onClick={() => {
          if (window.confirm(`${name}を削除しますか？`)) {
            void onDelete(id);
          }
        }}
      >
        削除
      </button>}
    </article>
  ));
}
