import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { decryptJson } from "@shared/crypto";
import type {
  BeyDefinition,
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateEntry,
  MonthlyTournamentPrivateData,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { formatHeldOn } from "../../lib/date";
import {
  loadPersonalAccount,
  loadPrivateDataKeys,
  observePublicUser,
  signInWithLoginId,
  signOutCurrentUser,
  userIdFromEmail,
} from "../../lib/firebase";
import { loadMonthlyTournamentData } from "../../lib/publicData";
import type { PersonalResultsViewProps } from "./types";

interface LoadedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentEntry;
  privateData: MonthlyTournamentPrivateEntry;
}

interface LoadedPersonalData {
  playerId: string;
  tournaments: LoadedTournamentData[];
}

function displayLoginId(user: User): string {
  return user.email ? userIdFromEmail(user.email) : "user";
}

function beyText(
  bey: BeyDefinition,
  partNames: Map<string, string>,
): string {
  return bey.parts.map((partId) => partNames.get(partId) ?? partId).join(" / ");
}

/**
 * ログイン後、参加大会の月別JSONだけを取得してprivate-dataを月1回復号します。
 * スコアも採用ベイも大会単位のデータから画面上で本人分へ絞り込みます。
 */
export function PersonalResultsView({ firebaseError, publicData }: PersonalResultsViewProps) {
  const [user, setUser] = useState<User | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [personalData, setPersonalData] = useState<LoadedPersonalData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const playerNames = useMemo(() => new Map(
    publicData.players.players.map((player) => [player["player-id"], player["public-name"]]),
  ), [publicData.players.players]);
  const partNames = useMemo(() => new Map(
    publicData.parts.parts.map((part) => [part["part-id"], part.name]),
  ), [publicData.parts.parts]);

  useEffect(() => {
    if (firebaseError) {
      return;
    }
    return observePublicUser(setUser);
  }, [firebaseError]);

  useEffect(() => {
    if (!user) {
      setPersonalData(null);
      return;
    }
    const userUid = user.uid;
    let isCancelled = false;

    async function load() {
      setIsLoading(true);
      setLoadError("");
      try {
        const [account, keyDocument] = await Promise.all([
          loadPersonalAccount(userUid),
          loadPrivateDataKeys(),
        ]);
        const participantTournaments = publicData.tournaments.tournaments.filter((tournament) => {
          return tournament["participant-ids"].includes(account["player-id"]);
        });
        const months = [...new Set(participantTournaments.map((tournament) => tournament.month))];
        const monthlyFiles = await Promise.all(
          months.map((month) => loadMonthlyTournamentData(month)),
        );
        const monthlyByMonth = new Map(monthlyFiles.map((data) => [data.month, data]));
        const privateByMonth = new Map<string, MonthlyTournamentPrivateData>();

        for (const monthlyData of monthlyFiles) {
          const keyId = monthlyData["private-data"]["key-id"];
          const key = keyDocument.keys[keyId];
          if (!key) {
            throw new Error(`${monthlyData.month} の復号鍵 ${keyId} が見つかりません。`);
          }
          privateByMonth.set(
            monthlyData.month,
            await decryptJson<MonthlyTournamentPrivateData>(monthlyData["private-data"], key),
          );
        }

        const tournaments: LoadedTournamentData[] = [];
        for (const index of participantTournaments) {
          const monthly = monthlyByMonth.get(index.month);
          const privateMonth = privateByMonth.get(index.month);
          const tournament = monthly?.tournaments[index["tournament-id"]];
          const privateTournament = privateMonth?.tournaments[index["tournament-id"]];
          if (!tournament || !privateTournament) {
            continue;
          }
          tournaments.push({
            index,
            publicData: tournament,
            privateData: privateTournament,
          });
        }

        if (!isCancelled) {
          setPersonalData({
            playerId: account["player-id"],
            tournaments,
          });
        }
      } catch (caughtError) {
        if (!isCancelled) {
          setLoadError(caughtError instanceof Error ? caughtError.message : "戦績を読み込めませんでした。");
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void load();
    return () => {
      isCancelled = true;
    };
  }, [publicData.tournaments.tournaments, user]);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    setIsSigningIn(true);
    try {
      await signInWithLoginId(loginId.trim(), password);
      setPassword("");
    } catch {
      setLoginError("認証できませんでした。IDまたはパスワードを確認してください。");
    } finally {
      setIsSigningIn(false);
    }
  }

  const matchRows = useMemo(() => {
    if (!personalData) {
      return [];
    }
    const rows: Array<{
      tournamentId: string;
      matchId: string;
      matchOrder: number;
      opponentId: string;
      ownScore: number;
      opponentScore: number;
      isWin: boolean;
      phaseLabel: string;
    }> = [];

    for (const tournament of personalData.tournaments) {
      for (const match of tournament.publicData.matches) {
        const isPlayer1 = match["player-1-id"] === personalData.playerId;
        const isPlayer2 = match["player-2-id"] === personalData.playerId;
        if (!isPlayer1 && !isPlayer2) {
          continue;
        }
        const score = tournament.privateData.results[match["match-id"]];
        if (!score) {
          continue;
        }
        const opponentId = isPlayer1 ? match["player-2-id"] : match["player-1-id"];
        const ownScore = isPlayer1 ? score[0] : score[1];
        const opponentScore = isPlayer1 ? score[1] : score[0];
        rows.push({
          tournamentId: tournament.index["tournament-id"],
          matchId: match["match-id"],
          matchOrder: match["match-order"],
          opponentId,
          ownScore,
          opponentScore,
          isWin: ownScore > opponentScore,
          phaseLabel: match.phase === "qualifying"
            ? `${match.group}グループ・予選`
            : match.round,
        });
      }
    }
    return rows.sort((left, right) => {
      const leftTournament = personalData.tournaments.find((item) => item.index["tournament-id"] === left.tournamentId);
      const rightTournament = personalData.tournaments.find((item) => item.index["tournament-id"] === right.tournamentId);
      const dateDifference = (rightTournament?.index["held-on"] ?? "").localeCompare(leftTournament?.index["held-on"] ?? "");
      return dateDifference || left.matchOrder - right.matchOrder;
    });
  }, [personalData]);

  const adoptionStats = useMemo(() => {
    if (!personalData) {
      return [];
    }
    let totalBeys = 0;
    const countByPart = new Map<string, number>();
    for (const tournament of personalData.tournaments) {
      for (const beys of Object.values(tournament.privateData["bey-entries"])) {
        for (const bey of beys) {
          totalBeys += 1;
          for (const partId of bey.parts) {
            countByPart.set(partId, (countByPart.get(partId) ?? 0) + 1);
          }
        }
      }
    }
    return [...countByPart.entries()]
      .map(([partId, count]) => ({
        partId,
        count,
        rate: totalBeys ? Math.round((count / totalBeys) * 1000) / 10 : 0,
      }))
      .sort((left, right) => right.count - left.count || left.partId.localeCompare(right.partId));
  }, [personalData]);

  if (!user) {
    return (
      <section className="page-section" aria-labelledby="personal-title">
        <header className="page-heading">
          <div><p className="eyebrow">MEMBER LOGIN</p><h1 id="personal-title">ログイン</h1></div>
          <p className="page-lead">登録済みのログインIDで、自分の対戦結果と採用ベイの記録を確認できます。</p>
        </header>
        <div className="data-panel login-panel">
          <form className="login-form" onSubmit={handleSignIn}>
            <label><span>ログインID</span><input value={loginId} autoComplete="username" onChange={(event) => setLoginId(event.target.value)} /></label>
            <label><span>パスワード</span><input type="password" value={password} autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} /></label>
            {!!firebaseError && <p className="form-error">{firebaseError}</p>}
            {!!loginError && <p className="form-error">{loginError}</p>}
            <button className="primary-button" type="submit" disabled={isSigningIn || !loginId || !password}>{isSigningIn ? "ログイン中…" : "ログイン"}</button>
          </form>
        </div>
      </section>
    );
  }

  const winCount = matchRows.filter((row) => row.isWin).length;
  const winRate = matchRows.length ? Math.round((winCount / matchRows.length) * 1000) / 10 : 0;
  const rowsByTournament = new Map<string, typeof matchRows>();
  for (const row of matchRows) {
    const list = rowsByTournament.get(row.tournamentId) ?? [];
    list.push(row);
    rowsByTournament.set(row.tournamentId, list);
  }
  const tournamentById = new Map(
    personalData?.tournaments.map((tournament) => [tournament.index["tournament-id"], tournament]) ?? [],
  );

  return (
    <section className="page-section" aria-labelledby="personal-title">
      <header className="page-heading personal-heading">
        <div>
          <p className="eyebrow">MY MATCHES</p>
          <h1 id="personal-title">マイページ</h1>
          <p className="signed-in-user">{displayLoginId(user)} としてログイン中</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => void signOutCurrentUser()}>ログアウト</button>
      </header>

      {isLoading && <div className="data-panel loading-state">月別戦績データを読み込んでいます…</div>}
      {!!loadError && <p className="form-error" role="alert">{loadError}</p>}
      {personalData && !isLoading && (
        <>
          <div className="personal-stat-grid">
            <article className="data-panel stat-card"><span>試合</span><strong>{matchRows.length}</strong></article>
            <article className="data-panel stat-card"><span>勝利</span><strong>{winCount}</strong></article>
            <article className="data-panel stat-card"><span>勝率</span><strong>{winRate}%</strong></article>
          </div>

          <section className="personal-subsection">
            <h2>過去の戦績</h2>
            {!rowsByTournament.size ? (
              <div className="data-panel empty-state"><p>戦績はまだありません。</p></div>
            ) : (
              <div className="personal-tournament-list">
                {[...rowsByTournament.entries()].map(([tournamentId, rows]) => {
                  const tournament = tournamentById.get(tournamentId);
                  const ownBeys = tournament?.privateData["bey-entries"][personalData.playerId] ?? [];
                  return (
                    <article className="data-panel personal-results-panel" key={tournamentId}>
                      <header className="personal-tournament-header">
                        <p>{tournament ? formatHeldOn(tournament.index["held-on"]) : ""}</p>
                        <h2>{tournament?.index["tournament-name"] ?? tournamentId}</h2>
                        <span>{rows.length}試合</span>
                      </header>
                      <div className="registered-beys">
                        <strong>自分の登録ベイ</strong>
                        {ownBeys.map((bey, index) => <span key={index}>#{index + 1} {beyText(bey, partNames)}</span>)}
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
                                <td>{opponentBeys.map((bey, index) => <span className="bey-line" key={index}>#{index + 1} {beyText(bey, partNames)}</span>)}</td>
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
            <h2>採用ベイ統計</h2>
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
          </section>
        </>
      )}
    </section>
  );
}
