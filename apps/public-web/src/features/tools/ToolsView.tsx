import { useMemo, useState } from "react";
import { PAGE_LABELS } from "@public/constants";
import { PublicErrorNotice } from "../../components/PublicErrorNotice";
import { PublicLoadingPanel } from "../../components/PublicLoadingPanel";
import { GuestLeagueSheet } from "./GuestLeagueSheet";
import { TeamBuilder } from "./TeamBuilder";
import type { ToolsViewProps } from "./types";
import {
  buildGuestLeagueTemplate,
  defaultGuestMatchCount,
  guestMatchCounts,
  MAX_GUEST_PARTICIPANTS,
  MIN_GUEST_PARTICIPANTS,
} from "./guestLeagueTemplate";
import "./styles.css";

const DEFAULT_PARTICIPANT_COUNT = 6;
const PARTICIPANT_COUNT_OPTIONS = Array.from(
  { length: MAX_GUEST_PARTICIPANTS - MIN_GUEST_PARTICIPANTS + 1 },
  (_, index) => MIN_GUEST_PARTICIPANTS + index,
);

/** ログイン不要で使える大会運営補助ツールをまとめます。 */
export function ToolsView({ roster }: ToolsViewProps) {
  const [title, setTitle] = useState("");
  const [heldOn, setHeldOn] = useState("");
  const [participantCount, setParticipantCount] = useState(DEFAULT_PARTICIPANT_COUNT);
  const [matchCount, setMatchCount] = useState(() => {
    return defaultGuestMatchCount(DEFAULT_PARTICIPANT_COUNT);
  });

  const availableMatchCounts = useMemo(() => {
    return guestMatchCounts(participantCount);
  }, [participantCount]);
  const template = useMemo(() => {
    return buildGuestLeagueTemplate(participantCount, matchCount);
  }, [participantCount, matchCount]);

  function changeParticipantCount(value: string) {
    const selected = PARTICIPANT_COUNT_OPTIONS.find((count) => String(count) === value);
    if (selected === undefined) return;
    setParticipantCount(selected);
    setMatchCount(defaultGuestMatchCount(selected));
  }

  function changeMatchCount(value: string) {
    const selected = availableMatchCounts.find((count) => String(count) === value);
    if (selected !== undefined) setMatchCount(selected);
  }

  function printSheet() {
    function finishPrint() {
      document.body.classList.remove("print-guest-league-tool");
    }

    document.body.classList.add("print-guest-league-tool");
    window.addEventListener("afterprint", finishPrint, { once: true });
    try {
      window.print();
    } catch (caughtError) {
      window.removeEventListener("afterprint", finishPrint);
      finishPrint();
      throw caughtError;
    }
  }

  return (
    <section className="content-section tools-page" aria-labelledby="tools-page-title">
      <header className="page-hero page-hero--compact tools-page__hero">
        <p className="eyebrow">TOOLS / EVENT SUPPORT</p>
        <h1 id="tools-page-title">{PAGE_LABELS.tools}</h1>
        <p>ログインなしで使える、大会・交流会向けの補助ツールです。</p>
      </header>

      {(roster.error || !roster.players) && (
        <div className="no-guest-tool-print">
          {roster.error ? <PublicErrorNotice message={roster.error}
            retry={{ label: "選手一覧を再試行", onClick: () => void roster.retry() }} />
            : <PublicLoadingPanel message="選手一覧を読み込んでいます…" />}
        </div>
      )}
      {roster.players && <TeamBuilder players={roster.players.players} />}

      <section className="data-panel guest-tool-card no-guest-tool-print" aria-labelledby="round-robin-tool-title">
        <div className="guest-tool-card__heading">
          <div>
            <p className="eyebrow">ROUND ROBIN SHEET</p>
            <h2 id="round-robin-tool-title">空の総当たり表を作成</h2>
            <p>
              1枚分だけ作成します。参加者欄はA・B・C…で表示し、名前は印刷後に書き込めます。
            </p>
          </div>
          <span className="guest-tool-card__badge">A4 LANDSCAPE</span>
        </div>

        <div className="guest-tool-form">
          <label>
            <span>大会名・イベント名（任意）</span>
            <input
              type="text"
              value={title}
              maxLength={60}
              placeholder="例：交流大会"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label>
            <span>開催日（任意）</span>
            <input
              type="date"
              value={heldOn}
              onChange={(event) => setHeldOn(event.target.value)}
            />
          </label>

          <label>
            <span>参加人数</span>
            <select
              value={participantCount}
              onChange={(event) => changeParticipantCount(event.target.value)}
            >
              {PARTICIPANT_COUNT_OPTIONS.map((value) => (
                <option value={value} key={value}>{value}人</option>
              ))}
            </select>
            <small>{MIN_GUEST_PARTICIPANTS}〜{MAX_GUEST_PARTICIPANTS}人 / A〜{String.fromCharCode(64 + participantCount)}で表示</small>
          </label>

          <label>
            <span>1人あたりの試合数</span>
            <select
              value={matchCount}
              onChange={(event) => changeMatchCount(event.target.value)}
            >
              {availableMatchCounts.map((value) => (
                <option value={value} key={value}>{value}試合</option>
              ))}
            </select>
            <small>初期値は6試合です。全員の試合数を揃えられる場合は7試合以上も選べます。</small>
          </label>
        </div>

        <div className="guest-tool-actions">
          <button className="primary-button" type="button" disabled={!template} onClick={printSheet}>
            A4横で印刷・PDF保存
          </button>
          <p>このツールへの入力内容は保存・送信されません。</p>
        </div>
      </section>

      {!!template && (
        <section className="guest-tool-preview" aria-label="総当たり表プレビュー">
          <div className="guest-tool-preview__heading no-guest-tool-print">
            <p className="eyebrow">PREVIEW</p>
            <h2>印刷プレビュー</h2>
          </div>
          <div className="guest-league-sheet-shell">
            <GuestLeagueSheet
              title={title}
              heldOn={heldOn}
              participantIds={template.participantIds}
              matches={template.matches}
            />
          </div>
        </section>
      )}
    </section>
  );
}
