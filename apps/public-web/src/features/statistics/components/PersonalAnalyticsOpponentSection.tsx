import { useEffect, useState } from "react";
import { formatPercentValue } from "@shared/numberDisplay";
import { formatHeldOn } from "../../../lib/date";
import type { PersonalOpponentSummary } from "../types/personalAnalyticsType";

function scoreClass(isWin: boolean): string {
  return isWin
    ? "personal-analytics-result personal-analytics-result--win"
    : "personal-analytics-result personal-analytics-result--loss";
}

function beyText(
  parts: { parts: string[] },
  partNames: ReadonlyMap<string, string>,
): string {
  return parts.parts.map((partId) => partNames.get(partId) ?? partId).join(" / ");
}

function OpponentDetail({
  summary,
  playerNames,
  partNames,
}: {
  summary: PersonalOpponentSummary;
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}) {
  const opponentName = playerNames.get(summary.opponentId) ?? summary.opponentId;

  return (
    <article className="data-panel personal-opponent-detail">
      <header className="personal-opponent-detail__header">
        <div>
          <span>OPPONENT DETAIL</span>
          <h3>{opponentName}</h3>
        </div>
        <dl>
          <div><dt>対戦</dt><dd>{summary.matches}</dd></div>
          <div><dt>勝敗</dt><dd>{summary.wins}-{summary.losses}</dd></div>
          <div><dt>勝率</dt><dd>{formatPercentValue(summary.winRate)}</dd></div>
          <div><dt>得失点</dt><dd>{summary.pointsFor}-{summary.pointsAgainst}</dd></div>
        </dl>
      </header>

      <div className="personal-opponent-meetings">
        {summary.meetings.map((meeting) => (
          <section key={meeting.matchId}>
            <div className="personal-opponent-meeting__summary">
              <div>
                <strong>{formatHeldOn(meeting.heldOn)}｜{meeting.tournamentName}</strong>
                <span>{meeting.phase === "qualifying" ? "予選" : "決勝"} / 相手開始レート {meeting.opponentStartRating ?? "—"}</span>
              </div>
              <div>
                <strong>{meeting.ownScore} - {meeting.opponentScore}</strong>
                <span className={scoreClass(meeting.isWin)}>{meeting.isWin ? "勝ち" : "負け"}</span>
              </div>
            </div>
            <div className="personal-opponent-meeting__beys">
              <strong>相手の登録ベイ</strong>
              {meeting.opponentBeys.length ? meeting.opponentBeys.map((bey, index) => (
                <span key={`${meeting.matchId}:${index}`}>#{index + 1} {beyText(bey, partNames)}</span>
              )) : <span>登録なし</span>}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}

interface PersonalAnalyticsOpponentSectionProps {
  opponents: PersonalOpponentSummary[];
  playerNames: ReadonlyMap<string, string>;
  partNames: ReadonlyMap<string, string>;
}

export function PersonalAnalyticsOpponentSection({ opponents, playerNames, partNames }: PersonalAnalyticsOpponentSectionProps) {
  const [selectedOpponentId, setSelectedOpponentId] = useState("");
  const selectedOpponent = opponents.find((row) => row.opponentId === selectedOpponentId) ?? null;

  useEffect(() => {
    if (selectedOpponentId && !opponents.some((row) => row.opponentId === selectedOpponentId)) {
      setSelectedOpponentId("");
    }
  }, [opponents, selectedOpponentId]);

  return (
    <>
      <div className="personal-analytics-section-heading">
        <div>
          <span>HEAD TO HEAD</span>
          <h3>対戦相手別</h3>
        </div>
        <p>相手を選ぶと、大会ごとのスコア・相手開始レート・その大会での登録ベイを確認できます。</p>
      </div>

      {!opponents.length ? (
        <div className="data-panel empty-state"><p>現在の条件に該当する対戦はありません。</p></div>
      ) : (
        <>
          <div className="data-panel table-scroll">
            <table className="personal-analytics-table personal-opponent-table">
              <thead>
                <tr><th>対戦相手</th><th>対戦</th><th>勝敗</th><th>勝率</th><th>得失点</th><th>詳細</th></tr>
              </thead>
              <tbody>
                {opponents.map((opponent) => (
                  <tr key={opponent.opponentId}>
                    <th scope="row">{playerNames.get(opponent.opponentId) ?? opponent.opponentId}</th>
                    <td>{opponent.matches}</td>
                    <td>{opponent.wins}-{opponent.losses}</td>
                    <td>{formatPercentValue(opponent.winRate)}</td>
                    <td>{opponent.pointsFor}-{opponent.pointsAgainst}</td>
                    <td>
                      <button
                        className="personal-analytics-detail-button"
                        type="button"
                        aria-pressed={selectedOpponentId === opponent.opponentId}
                        onClick={() => {
                          setSelectedOpponentId((current) => {
                            return current === opponent.opponentId ? "" : opponent.opponentId;
                          });
                        }}
                      >
                        {selectedOpponentId === opponent.opponentId ? "閉じる" : "見る"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedOpponent && (
            <OpponentDetail
              summary={selectedOpponent}
              playerNames={playerNames}
              partNames={partNames}
            />
          )}
        </>
      )}
    </>
  );
}
