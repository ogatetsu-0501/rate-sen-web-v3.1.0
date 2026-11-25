import { isDeepStrictEqual } from "node:util";
import { validateRatingHistory } from "./rating-history.mjs";
import { validateSnapshot } from "./validate.mjs";

/**
 * 一度限りの移行処理。復号済み月別データを通常の公開候補入力へ変換します。
 * 通信・再計算・R2書き込みは行いません。鍵や原本は呼び出し元で管理します。
 */
export function buildInitialMigrationInput({ index, months, privateMonths, ratingState, statistics, masters, history }) {
  const entries = index?.tournaments;
  const hasIndex = index?.version === 1 && Array.isArray(entries) && !!entries.length;
  if (!hasIndex) throw new Error("移行元の大会一覧が不正です。");
  const ids = new Set(entries.map(entry => entry["tournament-id"]));
  if (ids.size !== entries.length) throw new Error("大会一覧に重複があります。");

  // 最新の原本から大会の管理情報・試合スコア・既存の派生レートを復元します。
  const snapshots = entries.map(entry => {
    const id = entry["tournament-id"];
    const month = entry.month;
    const source = months[month]?.tournaments?.[id];
    const privateEntry = privateMonths[month]?.tournaments?.[id];
    const isMatching = !!source && !!privateEntry && source["held-on"] === entry["held-on"]
      && source["held-on"].slice(0, 7) === month;
    if (!isMatching) throw new Error("移行元の大会原本が不足しています。");
    const { matches: publicMatches, ratings, ...settings } = source;
    const tournament = {
      ...settings,
      "tournament-id": id,
      "created-by-uid": source["created-by-uid"] ?? privateEntry["created-by-uid"],
      "owner-uid": source["owner-uid"] ?? privateEntry["owner-uid"],
      "manager-uids": source["manager-uids"] ?? privateEntry["manager-uids"],
      "tournament-format": source["tournament-format"] ?? "league-and-tournament",
      "tournament-seed-player-ids": source["tournament-seed-player-ids"] ?? [],
      "preliminary-match-counts-by-league-size": source["preliminary-match-counts-by-league-size"] ?? {},
      "finals-third-place-match": source["finals-third-place-match"] ?? true,
      "collect-bey-data": source["collect-bey-data"] ?? true,
      "grants-next-placement-rating-protection": !!privateEntry["grants-next-placement-rating-protection"],
      "bey-entries": privateEntry["bey-entries"],
      "public-ratings": ratings,
    };
    const hasPrivateData = Array.isArray(publicMatches) && Array.isArray(ratings)
      && !!privateEntry.results && !!privateEntry["bey-entries"];
    if (!hasPrivateData) throw new Error("移行元の詳細データが不足しています。");
    const matchIds = new Set(publicMatches.map(match => match["match-id"]));
    const hasMatchingResults = matchIds.size === publicMatches.length
      && Object.keys(privateEntry.results).length === matchIds.size;
    if (!hasMatchingResults) throw new Error("試合結果の件数が一致しません。");
    const matches = publicMatches.map(match => {
      const score = privateEntry.results[match["match-id"]];
      const hasScore = Array.isArray(score) && score.length === 2 && score.every(Number.isFinite);
      if (!hasScore) throw new Error("移行元の試合スコアが不正です。");
      return {
        "match-id": match["match-id"],
        "player-1-management-id": match["player-1-id"],
        "player-2-management-id": match["player-2-id"],
        "player-1-score": score[0],
        "player-2-score": score[1],
        "round-name": match.round,
        "group-name": match.group,
        "is-forfeit": !!match["is-forfeit"],
        "match-order": match["match-order"],
        status: "completed",
        "created-at": source["created-at"],
        "updated-at": source["updated-at"],
      };
    });
    return {
      version: 1, tournament, matches,
      "rating-changes-by-match": privateEntry["rating-changes-by-match"],
      "rating-state": ratingState, statistics,
    };
  });

  // 移行専用の例外を通常運用に持ち込まず、共通履歴と大会の一致を検証します。
  validateRatingHistory(history, snapshots);
  if (history.resets.length) throw new Error("初回移行には未確認のリセット履歴を含められません。");
  const latest = history.checkpoints.at(-1);
  const latestId = JSON.parse(latest["event-key"])[1];
  const existingStates = Object.fromEntries(Object.entries(latest.players).map(([id, state]) => {
    const { "last-participated-on": date, ...original } = state;
    return [id, original];
  }));
  const isMatchingState = latestId === ratingState["last-tournament-id"]
    && isDeepStrictEqual(existingStates, ratingState.players);
  if (!isMatchingState) throw new Error("最新レートと移行済み計算履歴が一致しません。");

  // 最終参加日も公開候補の計算状態へ引き継ぎ、全大会で同じ全体結果を使います。
  const migratedState = { ...ratingState, players: latest.players };
  for (const snapshot of snapshots) {
    snapshot["rating-state"] = migratedState;
    validateSnapshot(snapshot);
  }
  const playerIds = new Set(masters?.players?.players?.map(player => player["player-id"]));
  const calculationPlayers = masters?.["calculation-players"];
  const participants = masters?.["rating-participant-ids"];
  const hasMasters = !!playerIds.size && Array.isArray(masters.parts?.parts)
    && Array.isArray(masters.notices?.notices)
    && Array.isArray(calculationPlayers) && calculationPlayers.length === playerIds.size
    && new Set(calculationPlayers.map(player => player["management-id"])).size === playerIds.size
    && calculationPlayers.every(player => playerIds.has(player["management-id"]) && Number.isFinite(Date.parse(player["created-at"])))
    && Array.isArray(participants) && participants.every(id => playerIds.has(id))
    && Object.keys(latest.players).every(id => playerIds.has(id) && participants.includes(id));
  if (!hasMasters) throw new Error("最新選手マスターまたは計算対象選手の照合が必要です。");

  // 通常のスーパー管理者用保存APIに渡す形式。配信番号はまだ確定しません。
  return { "expected-revision": 0, "rating-replay-history": history, masters, snapshots };
}
