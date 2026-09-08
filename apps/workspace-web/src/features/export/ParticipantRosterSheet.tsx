import { buildParticipantRosterPages } from "./participantRoster";
import type { ParticipantRosterSheetProps } from "./types";

const ROSTER_BODY_HEIGHT_MM = 245;

/** A4縦で印刷する受付用の参加者名簿です。 */
export function ParticipantRosterSheet({
  tournamentName,
  heldOn,
  participants,
  rowsPerPage,
}: ParticipantRosterSheetProps) {
  const pages = buildParticipantRosterPages(participants, rowsPerPage);
  const rowHeightMm = ROSTER_BODY_HEIGHT_MM / rowsPerPage;

  return (
    <div className="participant-roster-sheets">
      {pages.map((page) => (
        <article className="participant-roster-sheet" key={page["page-number"]}>
          <header className="participant-roster-sheet__header">
            <div>
              <p className="participant-roster-sheet__kicker">参加者名簿</p>
              <h3>{tournamentName || "大会名"}</h3>
              <span>{heldOn || "開催日"}</span>
            </div>
            <div className="participant-roster-sheet__page-info">
              <strong>{participants.length}名</strong>
              <span>{page["page-number"]} / {pages.length}</span>
            </div>
          </header>

          <table className="participant-roster-table">
            <colgroup>
              <col className="participant-roster-table__number-col" />
              <col className="participant-roster-table__name-col" />
              <col className="participant-roster-table__anonymous-col" />
              <col className="participant-roster-table__attendance-col" />
              <col className="participant-roster-table__blader-id-col" />
            </colgroup>
            <thead>
              <tr>
                <th>No.</th>
                <th>ブレーダーネーム</th>
                <th>匿名希望</th>
                <th>出欠確認</th>
                <th>ブレーダーID（12桁）</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((participant, rowIndex) => {
                const rosterNumber = ((page["page-number"] - 1) * rowsPerPage) + rowIndex + 1;
                const rowKey = participant?.["management-id"] ?? `blank-${rosterNumber}`;

                return (
                  <tr key={rowKey} style={{ height: `${rowHeightMm}mm` }}>
                    <td className="participant-roster-table__number">{rosterNumber}</td>
                    <td className="participant-roster-table__name">{participant?.["player-name"] ?? ""}</td>
                    <td className="participant-roster-table__check-cell" aria-label="匿名希望チェック欄">
                      <span className="participant-roster-table__checkbox" aria-hidden="true" />
                    </td>
                    <td className="participant-roster-table__check-cell" aria-label="出欠確認チェック欄">
                      <span className="participant-roster-table__checkbox" aria-hidden="true" />
                    </td>
                    <td className="participant-roster-table__blader-id">
                      <span
                        className="participant-roster-table__id-write-space"
                        aria-label="12桁のブレーダーID記入欄"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </article>
      ))}
    </div>
  );
}
