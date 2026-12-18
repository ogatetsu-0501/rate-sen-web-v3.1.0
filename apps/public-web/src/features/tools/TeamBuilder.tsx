import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { APP_NAME } from "@shared/constants";
import { canUseTeamCount, makeTeamGrouping, MAX_TEAM_COUNT, MIN_TEAM_COUNT } from "./teamGrouping";
import type { TeamBuilderProps, TeamParticipant, TeamRound } from "./types";
import "./team-builder.css";

// v6.2.0旧版で保存した履歴も引き継ぎます。
const HISTORY_STORAGE_KEY = "beyrate-team-builder-history-v1";
const MAX_SAVED_ROUNDS = 200;
const TEAM_COUNTS = Array.from(
  { length: MAX_TEAM_COUNT - MIN_TEAM_COUNT + 1 },
  (_, index) => MIN_TEAM_COUNT + index,
);

function localDate(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function loadRounds(): TeamRound[] {
  try {
    const json = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed: unknown = json === null || json === "" ? [] : JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is TeamRound => {
      if (item === null || typeof item !== "object") return false;
      const round = item as Partial<TeamRound>;
      return typeof round.id === "string" && typeof round.date === "string"
        && typeof round.createdAt === "string" && Array.isArray(round.teams)
        && round.teams.every((team) => Array.isArray(team)
          && team.every((id) => typeof id === "string"));
    }).slice(-MAX_SAVED_ROUNDS);
  } catch {
    return [];
  }
}

function teamName(index: number): string {
  return `チーム${String.fromCharCode(65 + index)}`;
}

/** 公開名簿に載っている選手だけを使います。レートの取得・計算・表示はしません。 */
export function TeamBuilder({ players }: TeamBuilderProps) {
  const [date, setDate] = useState(localDate);
  const [teamCount, setTeamCount] = useState(MIN_TEAM_COUNT);
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rounds, setRounds] = useState<TeamRound[]>(loadRounds);
  const [message, setMessage] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  const roster = useMemo(() => players
    .map((player) => ({
      id: player["player-id"],
      name: player["public-name"],
      active: player["is-active"],
    }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "ja")),
  [players]);

  const byId = useMemo(() => new Map(roster.map((p) => [p.id, p])), [roster]);
  const selected = useMemo<TeamParticipant[]>(() => selectedIds
    .map((id) => byId.get(id))
    .filter((item): item is NonNullable<typeof item> => item !== undefined), [byId, selectedIds]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const available = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return roster.filter(player => (showInactive || player.active)
      && (normalizedQuery === "" || player.name.toLocaleLowerCase().includes(normalizedQuery)));
  }, [roster, query, showInactive]);

  const dayRounds = useMemo(() => rounds.filter((round) => round.date === date), [date, rounds]);
  const latest = dayRounds.at(-1) ?? null;
  const hasDayRounds = dayRounds.length > 0;
  const generateButton = useRef<HTMLButtonElement>(null);
  const playerSearch = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    if (hasDayRounds) return;
    const target = generateButton.current?.disabled ? playerSearch.current : generateButton.current;
    target?.focus();
  }, [rounds, hasDayRounds]);

  const copyGeneration = useRef(0);
  useLayoutEffect(() => () => {
    // 取り消しや日付切替後に、以前の組み分けの通知を出さない。
    copyGeneration.current += 1;
  }, [latest]);
  const canGroup = canUseTeamCount(teamCount, selected.length);
  const teamCountError = canGroup ? "" : "チーム数以上の参加者を選択してください。";

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(rounds.slice(-MAX_SAVED_ROUNDS)));
    } catch {
      // 保存が制限されても今開いているタブでは使用可能。
    }
  }, [rounds]);

  useEffect(() => {
    const refreshDay = () => setDate(localDate());
    document.addEventListener("visibilitychange", refreshDay);
    return () => document.removeEventListener("visibilitychange", refreshDay);
  }, []);

  function setPlayerChecked(id: string, checked: boolean) {
    setMessage("");
    setSelectedIds((current) => {
      if (!checked) return current.filter((item) => item !== id);
      return current.includes(id) ? current : [...current, id];
    });
  }

  function generate() {
    if (!canGroup) return;
    const today = localDate();
    setDate(today);
    try {
      const result = makeTeamGrouping(selected, teamCount, today, rounds);
      const createdAt = new Date().toISOString();
      const round: TeamRound = {
        id: `${createdAt}-${Math.random().toString(36).slice(2)}`,
        date: today,
        createdAt,
        teams: result.groups.map((team) => team.map((player) => player.id)),
      };
      setRounds((current) => [...current, round].slice(-MAX_SAVED_ROUNDS));
      const sameDayCount = date === today
        ? dayRounds.length
        : rounds.reduce((count, item) => count + (item.date === today ? 1 : 0), 0);
      setMessage(`第${sameDayCount + 1}回を記録しました。以前一緒だったペア：${result.repeatedPairs}組。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "チーム分けに失敗しました。");
    }
  }

  function undoLast() {
    if (latest === null) return;
    restoreFocus.current = true;
    setRounds((current) => current.filter((round) => round.id !== latest.id));
    setMessage("直前のチーム分けを取り消しました。");
  }

  function clearDay() {
    if (!hasDayRounds || !window.confirm(`本日（${date}）の履歴 ${dayRounds.length} 回を消去しますか？`)) return;
    restoreFocus.current = true;
    setRounds((current) => current.filter((round) => round.date !== date));
    setMessage("本日の履歴を消去しました。");
  }

  async function copyResult() {
    if (latest === null) return;
    const generation = ++copyGeneration.current;
    const text = [
      `${APP_NAME} ランダムチーム分け / ${latest.date} / 第${dayRounds.length}回`,
      ...latest.teams.flatMap((team, index) => [
        "",
        `${teamName(index)}（${team.length}人）`,
        ...team.map((id) => byId.get(id)?.name ?? id),
      ]),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      if (copyGeneration.current === generation) {
        setMessage("チーム分け結果をコピーしました。");
      }
    } catch {
      if (copyGeneration.current === generation) {
        setMessage("コピーできませんでした。HTTPSまたはlocalhostでお試しください。");
      }
    }
  }

  return (
    <section className="data-panel team-builder no-guest-tool-print" aria-labelledby="team-builder-title">
      <header className="team-builder__intro">
        <p className="eyebrow">RANDOM TEAM BUILDER</p>
        <h2 id="team-builder-title">ランダムチーム分け</h2>
        <p>参加者にチェックを入れてチーム数を選ぶだけ。同じ日に一緒だったペアが、なるべく次も同じチームにならないようにします。</p>
      </header>

      <div className="team-builder__settings">
        <label>
          <span>チーム数</span>
          <select
            aria-label="チーム数"
            value={teamCount}
            onChange={(event) => {
              const count = TEAM_COUNTS.find((option) => String(option) === event.target.value);
              if (count !== undefined && canUseTeamCount(count, selected.length)) setTeamCount(count);
            }}
          >
            {TEAM_COUNTS.map((count) => (
              <option key={count} value={count} disabled={!canUseTeamCount(count, selected.length)}>{count}チーム</option>
            ))}
          </select>
        </label>
        <p>本日：{date} ／ チーム分け済み：{dayRounds.length}回</p>
      </div>

      <div className="team-builder__pick-heading">
        <h3>参加者を選択 <span>{selected.length}人</span></h3>
        <div className="team-builder__pick-actions">
          <button type="button" className="secondary-button" onClick={() => setSelectedIds((current) => [...new Set([...current, ...available.map((p) => p.id)])])}>表示中を全選択</button>
          <button type="button" className="secondary-button" onClick={() => { setSelectedIds([]); setMessage(""); }}>選択解除</button>
        </div>
      </div>
      <div className="team-builder__search">
        <input ref={playerSearch} aria-label="選手を検索" value={query} placeholder="ブレーダーネームで検索" onChange={(event) => setQuery(event.target.value)} />
        <label><input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />休止中の選手も表示</label>
      </div>
      <div className="team-builder__players" role="group" aria-label="参加者一覧">
        {available.length > 0 ? available.map((player) => (
          <label key={player.id} className={selectedIdSet.has(player.id) ? "team-builder__player team-builder__player--checked" : "team-builder__player"}>
            <input type="checkbox" checked={selectedIdSet.has(player.id)} onChange={(event) => setPlayerChecked(player.id, event.target.checked)} />
            <strong>{player.name}</strong>
          </label>
        )) : <p className="team-builder__empty">該当する選手はいません。</p>}
      </div>

      <div className="team-builder__actions">
        <button ref={generateButton} className="primary-button" type="button" disabled={!canGroup} onClick={generate}>
          {hasDayRounds ? `もう一度チーム分け（第${dayRounds.length + 1}回）` : "ランダムにチーム分け"}
        </button>
        <span>{teamCountError || "本日の履歴を考慮してランダムにチーム分けします。"}</span>
      </div>
      <p className="team-builder__message" role="status" aria-atomic="true">{message}</p>

      {latest !== null && (
        <section className="team-builder__output" aria-label="最新のチーム分け結果">
          <div className="team-builder__result-header">
            <h3>第{dayRounds.length}回のチーム分け</h3>
            <div className="team-builder__result-buttons">
              <button type="button" className="secondary-button" onClick={() => void copyResult()}>結果をコピー</button>
              <button type="button" className="secondary-button" onClick={undoLast}>直前の結果を取り消す</button>
            </div>
          </div>
          <div className="team-builder__teams">
            {latest.teams.map((team, index) => (
              <article className="team-builder__team" key={`${latest.id}:${index}`}>
                <header><h4>{teamName(index)}</h4><span>{team.length}人</span></header>
                <ol>{team.map((id) => <li key={id}><span>{byId.get(id)?.name ?? id}</span></li>)}</ol>
              </article>
            ))}
          </div>
        </section>
      )}

      {hasDayRounds && (
        <div className="team-builder__history">
          <button type="button" className="secondary-button" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
            {showHistory ? "履歴を閉じる" : `本日のチーム分け履歴（${dayRounds.length}回）`}
          </button>
          {showHistory && (
            <div className="team-builder__history-panel">
              <ol>{dayRounds.map((round, index) => (
                <li key={round.id}>第{index + 1}回：{round.teams.map((team, teamIndex) =>
                  `${teamName(teamIndex)}［${team.map((id) => byId.get(id)?.name ?? id).join("、")}］`).join(" / ")}</li>
              ))}</ol>
              <button type="button" className="secondary-button" onClick={clearDay}>本日の履歴を消去</button>
            </div>
          )}
        </div>
      )}
      <p className="team-builder__footnote">チームの人数差は最大1人。ペアの再発は少なくしますが、人数とチーム数によっては避け切れません。履歴はこのブラウザだけに保存し、翌日は重複判定をリセットします。</p>
    </section>
  );
}
