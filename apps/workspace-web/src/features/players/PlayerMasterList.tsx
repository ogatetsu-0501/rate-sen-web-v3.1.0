import type { PlayerRecord, RatingStateDocument } from "@shared/types";

interface PlayerMasterListProps {
  players: PlayerRecord[];
  selectedPlayerId: string;
  dirtyIdSet: ReadonlySet<string>;
  integrated: boolean;
  publishedRatingState: RatingStateDocument | null;
  onSelect: (playerId: string) => void;
}

export function PlayerMasterList({
  players, selectedPlayerId, dirtyIdSet, integrated, publishedRatingState, onSelect,
}: PlayerMasterListProps) {
  return (
    <div className="list-panel">
      {!players.length ? (
        <p className="empty-message">選手はまだ登録されていません。</p>
      ) : (
        players.map((player) => (
          <button
            className={
              player["management-id"] === selectedPlayerId
                ? "record-button record-button--selected"
                : "record-button"
            }
            type="button"
            key={player["management-id"]}
            onClick={() => onSelect(player["management-id"])}
          >
            <span>
              {player["management-id"]}
              {dirtyIdSet.has(player["management-id"]) ? " ●" : ""}
            </span>
            <strong>{player["player-name"]}</strong>
            <small>
              {player["is-anonymous"] ? "匿名公開" : "通常公開"}
              {player["is-active"] ? " / 大会候補" : " / 大会対象外"}
              {player["is-rating-participant"] ? " / レート公開" : " / レート対象外"}
              {!integrated && (player["firebase-uid"]
                ? ` / ログイン${player["is-login-enabled"] ? "有効" : "無効"}`
                : player["login-id"] ? " / 初回パスワード設定待ち" : "")}
              {publishedRatingState?.players[player["management-id"]]
                ? ` / R ${publishedRatingState.players[player["management-id"]].rating.toFixed(1)}`
                : ""}
            </small>
          </button>
        ))
      )}
    </div>
  );
}
