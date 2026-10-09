import { useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import type { BeyDefinition } from "@shared/types";
import { formatHeldOn } from "../../lib/date";
import {
  signInWithLoginId,
  signOutCurrentUser,
  userIdFromEmail,
} from "../../lib/firebase";
import {
  buildOwnPartUsage,
  buildPersonalMatchRows,
  buildPersonalOverview,
  buildPersonalRatingHistory,
  summarizePersonalMatches,
} from "./personalStats";
import { setInitialPasswordForLoginId } from "./initialPassword";
import type {
  PersonalResultsViewProps,
} from "./types";
import { PersonalAnalyticsDashboard } from "./PersonalAnalyticsDashboard";
import { usePersonalResultsData } from "./usePersonalResultsData";
import "./personal-results.css";

function displayLoginId(user: User): string {
  return user.email ? userIdFromEmail(user.email) : "user";
}

function beyText(
  bey: BeyDefinition,
  partNames: Map<string, string>,
): string {
  return bey.parts.map((partId) => partNames.get(partId) ?? partId).join(" / ");
}

function ratingChangeText(value: number): string {
  if (value > 0) {
    return `+${value}`;
  }
  if (value < 0) {
    return `${value}`;
  }
  return "±0";
}

function signedNumber(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

/**
 * ログイン後、参加大会の月別JSONだけを取得してprivate-dataを月1回復号します。
 * スコアも採用ベイも大会単位のデータから画面上で本人分へ絞り込みます。
 */
export function PersonalResultsView({ firebaseError, publicData, user }: PersonalResultsViewProps) {
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [isInitialPasswordMode, setIsInitialPasswordMode] = useState(false);
  const [initialPassword, setInitialPassword] = useState("");
  const [initialPasswordConfirmation, setInitialPasswordConfirmation] = useState("");
  const [isSettingInitialPassword, setIsSettingInitialPassword] = useState(false);
  const [initialPasswordError, setInitialPasswordError] = useState("");

  const playerNames = useMemo(() => new Map(
    publicData.players.players.map((player) => [player["player-id"], player["public-name"]]),
  ), [publicData.players.players]);
  const partNames = useMemo(() => new Map(
    publicData.parts.parts.map((part) => [part["part-id"], part.name]),
  ), [publicData.parts.parts]);

  const {
    linkedPlayers,
    selectedPlayerId,
    setSelectedPlayerId,
    personalData,
    isLoading,
    loadError,
  } = usePersonalResultsData(user, publicData.tournaments.tournaments);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setIsSigningIn(true);

    try {
      await signInWithLoginId(loginId.trim(), password);
      setPassword("");
    } catch {
      setLoginError(
        "認証できませんでした。IDまたはパスワードを確認してください。パスワード未設定の場合は初回パスワード設定を利用してください。",
      );
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleInitialPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInitialPasswordError("");

    if (initialPassword !== initialPasswordConfirmation) {
      setInitialPasswordError("パスワード確認が一致していません。");
      return;
    }

    setIsSettingInitialPassword(true);
    try {
      await setInitialPasswordForLoginId(loginId.trim(), initialPassword);
      setPassword("");
      setInitialPassword("");
      setInitialPasswordConfirmation("");
    } catch (caughtError) {
      setInitialPasswordError(
        caughtError instanceof Error
          ? caughtError.message
          : "初回パスワードを設定できませんでした。",
      );
    } finally {
      setIsSettingInitialPassword(false);
    }
  }

  const matchRows = useMemo(
    () => personalData ? buildPersonalMatchRows(personalData) : [],
    [personalData],
  );
  const matchSummary = useMemo(
    () => summarizePersonalMatches(matchRows),
    [matchRows],
  );
  const ratingHistory = useMemo(
    () => personalData
      ? buildPersonalRatingHistory(personalData.tournaments, personalData.playerId)
      : [],
    [personalData],
  );
  const overview = useMemo(
    () => personalData ? buildPersonalOverview(publicData, personalData, ratingHistory) : null,
    [personalData, publicData, ratingHistory],
  );
  const adoptionStats = useMemo(
    () => personalData
      ? buildOwnPartUsage(personalData.tournaments, personalData.playerId)
      : [],
    [personalData],
  );

  if (!user) {
    return (
      <section className="page-section" aria-labelledby="personal-title">
        <header className="page-heading">
          <div>
            <p className="eyebrow">MEMBER LOGIN</p>
            <h1 id="personal-title">{isInitialPasswordMode ? "初回パスワード設定" : "ログイン"}</h1>
          </div>
          <p className="page-lead">
            {isInitialPasswordMode
              ? "運営から受け取ったログインIDに、自分で最初のパスワードを設定します。"
              : "登録済みのログインIDで、自分の対戦結果と採用ベイの記録を確認できます。"}
          </p>
        </header>
        <div className="data-panel login-panel">
          {isInitialPasswordMode ? (
            <form className="login-form" onSubmit={handleInitialPassword}>
              <label>
                <span>ログインID</span>
                <input
                  value={loginId}
                  autoComplete="username"
                  onChange={(event) => setLoginId(event.target.value)}
                />
              </label>
              <label>
                <span>新しいパスワード</span>
                <input
                  type="password"
                  value={initialPassword}
                  autoComplete="new-password"
                  onChange={(event) => setInitialPassword(event.target.value)}
                />
              </label>
              <label>
                <span>新しいパスワード確認</span>
                <input
                  type="password"
                  value={initialPasswordConfirmation}
                  autoComplete="new-password"
                  onChange={(event) => setInitialPasswordConfirmation(event.target.value)}
                />
              </label>
              <p className="login-mode-note">
                ログインIDだけ発行済みで、まだパスワードを設定していない方が対象です。
              </p>
              {!!firebaseError && <p className="form-error">{firebaseError}</p>}
              {!!initialPasswordError && <p className="form-error">{initialPasswordError}</p>}
              <button
                className="primary-button"
                type="submit"
                disabled={
                  isSettingInitialPassword
                  || !loginId
                  || !initialPassword
                  || !initialPasswordConfirmation
                }
              >
                {isSettingInitialPassword ? "設定中…" : "パスワードを設定してログイン"}
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => {
                  setIsInitialPasswordMode(false);
                  setInitialPassword("");
                  setInitialPasswordConfirmation("");
                  setInitialPasswordError("");
                }}
              >
                通常ログインへ戻る
              </button>
            </form>
          ) : (
            <form className="login-form" onSubmit={handleSignIn}>
              <label><span>ログインID</span><input value={loginId} autoComplete="username" onChange={(event) => setLoginId(event.target.value)} /></label>
              <label><span>パスワード</span><input type="password" value={password} autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} /></label>
              {!!firebaseError && <p className="form-error">{firebaseError}</p>}
              {!!loginError && <p className="form-error">{loginError}</p>}
              <button className="primary-button" type="submit" disabled={isSigningIn || !loginId || !password}>{isSigningIn ? "ログイン中…" : "ログイン"}</button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => {
                  setIsInitialPasswordMode(true);
                  setLoginError("");
                  setPassword("");
                }}
              >
                パスワード未設定の方はこちら
              </button>
            </form>
          )}
        </div>
      </section>
    );
  }

  const rowsByTournament = new Map<string, typeof matchRows>();
  for (const row of matchRows) {
    const list = rowsByTournament.get(row.tournamentId) ?? [];
    list.push(row);
    rowsByTournament.set(row.tournamentId, list);
  }

  const tournamentById = new Map(
    personalData?.tournaments.map((tournament) => [tournament.index["tournament-id"], tournament]) ?? [],
  );
  const selectedPlayer = linkedPlayers.find((player) => {
    return player["management-id"] === selectedPlayerId;
  });
  const publicName = selectedPlayer?.["player-name"]
    ?? (personalData
      ? playerNames.get(personalData.playerId) ?? personalData.playerId
      : displayLoginId(user));

  return (
    <section className="page-section" aria-labelledby="personal-title">
      <header className="page-heading personal-heading">
        <div>
          <p className="eyebrow">MY PAGE</p>
          <h1 id="personal-title">マイページ</h1>
          <p className="signed-in-user">{displayLoginId(user)} としてログイン中</p>
          {!!linkedPlayers.length && (
            <label className="personal-player-switcher">
              <span>ブレーダーネーム</span>
              <select
                value={selectedPlayerId}
                disabled={linkedPlayers.length === 1 || isLoading}
                onChange={(event) => setSelectedPlayerId(event.target.value)}
              >
                {linkedPlayers.map((player) => (
                  <option key={player["management-id"]} value={player["management-id"]}>
                    {player["player-name"]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button className="secondary-button" type="button" onClick={() => void signOutCurrentUser()}>ログアウト</button>
      </header>

      {isLoading && <div className="data-panel loading-state">月別戦績データを読み込んでいます…</div>}
      {!!loadError && <p className="form-error" role="alert">{loadError}</p>}

      {personalData && overview && !isLoading && (
        <>
          <article className="data-panel personal-profile-panel">
            <div className="personal-profile-panel__identity">
              <span>PLAYER PROFILE</span>
              <h2>{publicName}</h2>
              <small>参加大会と本人の戦績データから表示しています。</small>
            </div>
            <dl className="personal-profile-panel__metrics">
              <div>
                <dt>現在レート</dt>
                <dd>{overview.standing?.rating ?? "—"}</dd>
                {!!overview.standing && (
                  <small className={overview.standing["rating-change"] > 0 ? "personal-value--up" : overview.standing["rating-change"] < 0 ? "personal-value--down" : ""}>
                    前回比 {ratingChangeText(overview.standing["rating-change"])}
                  </small>
                )}
              </div>
              <div><dt>現在順位</dt><dd>{overview.standing ? `${overview.standing.rank}位` : "—"}</dd></div>
              <div><dt>自己最高レート</dt><dd>{overview["peak-rating"] ?? "—"}</dd></div>
              <div><dt>参加大会</dt><dd>{overview["tournament-count"]}回</dd></div>
            </dl>
          </article>

          <div className="personal-stat-grid personal-stat-grid--expanded">
            <article className="data-panel stat-card"><span>通算試合</span><strong>{matchSummary.matches}</strong><small>{matchSummary.wins}勝 {matchSummary.losses}敗</small></article>
            <article className="data-panel stat-card"><span>通算勝率</span><strong>{matchSummary["win-rate"]}%</strong><small>{matchSummary.wins} / {matchSummary.matches}</small></article>
            <article className="data-panel stat-card"><span>予選勝率</span><strong>{matchSummary.qualifying["win-rate"]}%</strong><small>{matchSummary.qualifying.wins}勝 {matchSummary.qualifying.losses}敗</small></article>
            <article className="data-panel stat-card"><span>決勝勝率</span><strong>{matchSummary.final["win-rate"]}%</strong><small>{matchSummary.final.wins}勝 {matchSummary.final.losses}敗</small></article>
            <article className="data-panel stat-card"><span>得点</span><strong>{matchSummary["points-for"]}</strong><small>失点 {matchSummary["points-against"]}</small></article>
            <article className="data-panel stat-card"><span>得失点差</span><strong>{signedNumber(matchSummary["point-difference"])}</strong><small>全完了試合</small></article>
            <article className="data-panel stat-card"><span>直近10試合</span><strong>{matchSummary.recent["win-rate"]}%</strong><small>{matchSummary.recent.wins}勝 {matchSummary.recent.losses}敗</small></article>
            <article className="data-panel stat-card"><span>レート記録大会</span><strong>{ratingHistory.length}</strong><small>レート対象大会</small></article>
          </div>

          <PersonalAnalyticsDashboard
            key={personalData.playerId}
            personalData={personalData}
            parts={publicData.parts}
            playerNames={playerNames}
            partNames={partNames}
          />

          <section className="personal-subsection">
            <h2>レート推移</h2>
            {!ratingHistory.length ? (
              <div className="data-panel empty-state"><p>レート履歴はまだありません。</p></div>
            ) : (
              <div className="data-panel table-scroll">
                <table className="ranking-table personal-rating-history-table">
                  <thead><tr><th>開催日</th><th>大会</th><th>順位</th><th>大会後レート</th><th>変動</th></tr></thead>
                  <tbody>{ratingHistory.map((row) => (
                    <tr key={row.tournamentId}>
                      <td>{formatHeldOn(row.heldOn)}</td>
                      <th scope="row">{row.tournamentName}</th>
                      <td>{row.placement ? `${row.placement}位` : "—"}</td>
                      <td className="rating-number">{row.rating}</td>
                      <td className={row.ratingChange > 0 ? "personal-value--up" : row.ratingChange < 0 ? "personal-value--down" : ""}>
                        {ratingChangeText(row.ratingChange)}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>

          <section className="personal-subsection">
            <h2>過去の戦績</h2>
            {!rowsByTournament.size ? (
              <div className="data-panel empty-state"><p>戦績はまだありません。</p></div>
            ) : (
              <div className="personal-tournament-list">
                {[...rowsByTournament.entries()].map(([tournamentId, rows]) => {
                  const tournament = tournamentById.get(tournamentId);
                  const ownBeys = tournament?.privateData["bey-entries"][personalData.playerId] ?? [];
                  const wins = rows.filter((row) => row.isWin).length;
                  const placementIndex = tournament?.publicData["placement-player-ids"].indexOf(personalData.playerId) ?? -1;
                  const placement = placementIndex >= 0 ? placementIndex + 1 : null;

                  return (
                    <article className="data-panel personal-results-panel" key={tournamentId}>
                      <header className="personal-tournament-header">
                        <p>{tournament ? formatHeldOn(tournament.index["held-on"]) : ""}</p>
                        <h2>{tournament?.index["tournament-name"] ?? tournamentId}</h2>
                        <span>{rows.length}試合 / {wins}勝{rows.length - wins}敗{placement ? ` / ${placement}位` : ""}</span>
                      </header>
                      <div className="registered-beys">
                        <strong>自分の登録ベイ</strong>
                        {ownBeys.length
                          ? ownBeys.map((bey, index) => <span key={index}>#{index + 1} {beyText(bey, partNames)}</span>)
                          : <span>この大会ではベイ登録なし</span>}
                      </div>
                      <div className="table-scroll">
                        <table className="personal-table">
                          <thead><tr><th>区分</th><th>対戦相手</th><th>スコア</th><th>結果</th><th>相手の登録ベイ</th></tr></thead>
                          <tbody>{rows.map((row) => {
                            const opponentBeys = tournament?.privateData["bey-entries"][row.opponentId] ?? [];
                            return (
                              <tr key={row.matchId}>
                                <td>{row.phaseLabel}</td>
                                <th scope="row">{playerNames.get(row.opponentId) ?? row.opponentId}</th>
                                <td>{row.ownScore} - {row.opponentScore}</td>
                                <td><span className={row.isWin ? "result-badge result-badge--win" : "result-badge result-badge--loss"}>{row.isWin ? "勝ち" : "負け"}</span></td>
                                <td>{opponentBeys.length
                                  ? opponentBeys.map((bey, index) => <span className="bey-line" key={index}>#{index + 1} {beyText(bey, partNames)}</span>)
                                  : <span className="bey-line">登録なし</span>}
                                </td>
                              </tr>
                            );
                          })}</tbody>
                        </table>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="personal-subsection">
            <h2>自分の採用パーツ</h2>
            <p className="personal-subsection-note">本人が大会で登録したベイだけを集計しています。</p>
            {!adoptionStats.length ? (
              <div className="data-panel empty-state"><p>ベイ登録データはまだありません。</p></div>
            ) : (
              <div className="data-panel table-scroll">
                <table className="ranking-table">
                  <thead><tr><th>パーツ</th><th>採用ベイ数</th><th>採用率</th></tr></thead>
                  <tbody>{adoptionStats.map((stat) => (
                    <tr key={stat.partId}>
                      <th scope="row">{partNames.get(stat.partId) ?? stat.partId}</th>
                      <td>{stat.count}</td>
                      <td>{stat.rate}%</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
