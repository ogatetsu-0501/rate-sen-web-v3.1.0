import { memo, useMemo, useRef, useState } from "react";
import { PAGE_LABELS } from "@public/constants";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import type { MonthlyTournamentEntry, PublicTournamentIndexEntry } from "@shared/types";
import { PublicErrorNotice } from "../../components/PublicErrorNotice";
import { formatHeldOn } from "../../lib/date";
import { loadTournamentDetail } from "../../lib/publicData";
import type { TournamentHistoryViewProps } from "./types";

type TournamentDetailState =
  | { status: "idle" | "loading" }
  | { status: "failed"; error: string }
  | { status: "loaded"; detail: MonthlyTournamentEntry };

function TournamentCard({
  tournament,
  playerNames,
}: {
  tournament: PublicTournamentIndexEntry;
  playerNames: Map<string, string>;
}) {
  const summaryRef = useRef<HTMLElement>(null);
  const [detailState, setDetailState] = useState<TournamentDetailState>({ status: "idle" });

  async function loadDetail() {
    if (detailState.status === "loaded" || detailState.status === "loading") {
      return;
    }
    setDetailState({ status: "loading" });
    try {
      setDetailState({ status: "loaded", detail: await loadTournamentDetail(tournament) });
    } catch (caughtError) {
      const error = caughtError instanceof Error ? caughtError.message : "";
      setDetailState({ status: "failed", error: error || "大会詳細を取得できませんでした。" });
    }
  }

  const detail = detailState.status === "loaded" ? detailState.detail : null;
  const participantIds = tournament["participant-ids"];
  const participantRatings = useMemo(() => {
    if (!detail) return [];
    const participantIdSet = new Set(participantIds);
    return detail.ratings.filter((rating) => participantIdSet.has(rating["player-id"]));
  }, [detail, participantIds]);
  // 公開詳細に予選順位がない場合も、利用できるレートの表示は続けます。
  const preliminaryRanks = detail ? PRELIMINARY_GROUPS.flatMap((groupName) => {
    const playerIds: unknown = detail["confirmed-preliminary-rankings"]?.[groupName];
    return Array.isArray(playerIds) && playerIds.length > 0
      && playerIds.every((id): id is string => typeof id === "string")
      ? [{ groupName, playerIds }]
      : [];
  }) : [];

  return (
    <article className="tournament-card">
      <header className="tournament-card__header">
        <div><p className="tournament-date">{formatHeldOn(tournament["held-on"])}</p><h2>{tournament["tournament-name"]}</h2></div>
        <span className="tournament-mark" aria-hidden="true">RESULT</span>
      </header>

      <ol className="placement-list">
        {tournament["top-four"].map((playerId, index) => (
          <li key={`${playerId}-${index}`}>
            <span className={`placement-medal placement-medal--${index + 1}`}>{index + 1}</span>
            <span className="placement-name">{playerNames.get(playerId) ?? playerId}</span>
          </li>
        ))}
      </ol>

      <details className="rating-change-details" onToggle={(event) => {
        if (event.currentTarget.open) {
          void loadDetail();
        }
      }}>
        <summary ref={summaryRef}>大会詳細 <span>{tournament["participant-ids"].length}名参加</span></summary>
        <div className="tournament-participants">
          <strong>参加者</strong>
          <p>{tournament["participant-ids"].map((playerId) => playerNames.get(playerId) ?? playerId).join(" / ")}</p>
        </div>
        {detailState.status === "loading" && <p className="loading-state" role="status">大会詳細を読み込み中…</p>}
        {detailState.status === "failed" && (
          <PublicErrorNotice message={detailState.error}
            retry={{
              label: "大会詳細を再読み込み",
              onClick: () => {
                summaryRef.current?.focus();
                void loadDetail();
              },
            }} />
        )}
        {detail && (
          <>
            {!!preliminaryRanks.length && (
              <section className="preliminary-rankings" aria-label="予選順位">
                <h3>予選順位</h3>
                <div className="preliminary-ranking-grid">
                  {preliminaryRanks.map(({ groupName, playerIds }) => (
                    <section className="preliminary-ranking-group" key={groupName}>
                      <h4>{preliminaryLeagueDisplayName(detail["preliminary-league-count"], groupName)}</h4>
                      <ol>
                        {playerIds.map((playerId, index) => (
                          <li key={playerId}>
                            <span className="preliminary-rank-number">{index + 1}位</span>
                            <span>{playerNames.get(playerId) ?? playerId}</span>
                          </li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </div>
              </section>
            )}

            <div className="table-scroll">
              <table className="rating-change-table">
                <thead><tr><th>選手</th><th>大会終了時レート</th><th>変動</th></tr></thead>
                <tbody>{participantRatings.map((rating) => (
                    <tr key={rating["player-id"]}>
                      <th scope="row">{playerNames.get(rating["player-id"]) ?? rating["player-id"]}</th>
                      <td>{rating.rating}</td>
                      <td className={rating["rating-change"] >= 0 ? "rating-change-value rating-change-value--up" : "rating-change-value rating-change-value--down"}>
                        {rating["rating-change"] > 0 ? `+${rating["rating-change"]}` : rating["rating-change"]}
                      </td>
                    </tr>
                  ))}</tbody>
              </table>
            </div>
          </>
        )}
      </details>
    </article>
  );
}

/** 大会を開くと、大会別JSONまたは旧形式の月別JSONから詳細を読み込みます。 */
export const TournamentHistoryView = memo(function TournamentHistoryView({ tournaments, catalogVersion, playerNames }: TournamentHistoryViewProps) {
  return (
    <section className="page-section" aria-labelledby="history-title">
      <header className="page-heading">
        <div><p className="eyebrow">TOURNAMENT ARCHIVE</p><h1 id="history-title">{PAGE_LABELS["tournament-history"]}</h1></div>
        <p className="page-lead">これまでの大会結果を確認できます。</p>
      </header>
      {!tournaments.length
        ? <div className="data-panel empty-state"><p>確定済みの大会はまだありません。</p></div>
        : (
          <div className="tournament-list">
            {tournaments.map((tournament) => (
              <TournamentCard
                // 公開版をまたいで、開いた詳細や通信中の旧結果を引き継がない。
                key={JSON.stringify([
                  catalogVersion, tournament["tournament-id"], tournament["held-on"], tournament["asset-path"],
                ])}
                tournament={tournament}
                playerNames={playerNames}
              />
            ))}
          </div>
        )}
    </section>
  );
});
