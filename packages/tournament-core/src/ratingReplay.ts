import type { PlayerRecord, RatingReplayHistory, RatingReplayResult, RatingState, RatingResetEvent, RatingReplayPrefixTournament } from "@shared/types";
import { applyInactivityDeviation, calculateTournamentRatingPeriod, type TournamentWithMatches } from "./rating";
import { createInitialRatingState } from "./glicko2";

type Event = { key: string; date: string; created: string; bundle: TournamentWithMatches }
  | { key: string; date: string; created: string; reset: RatingResetEvent };
type ReplayEvent = Event | { key: string; date: string; created: string; prefix: RatingReplayPrefixTournament };

/** 大会の変更・追加・削除・並び替えを順序付きキーの差分で検出します。 */
export function ratingReplayEvents(bundles: TournamentWithMatches[], resets: RatingResetEvent[]): Event[] {
  const events: Event[] = bundles.filter(bundle => !!bundle.tournament["finalized-at"]).map(bundle => {
    const t = bundle.tournament;
    return { key: JSON.stringify(["tournament", t["tournament-id"], t.revision, t["held-on"], t["created-at"]]),
      date: t["held-on"], created: t["created-at"], bundle };
  });
  for (const reset of resets) {
    events.push({ key: JSON.stringify(["reset", reset["reset-id"], reset["held-on"], reset["created-at"]]),
      date: reset["held-on"], created: reset["created-at"], reset });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created) || a.key.localeCompare(b.key));
}

/** 一致する先頭の確定結果を保持し、最初の差分から新RD方式で計算します。 */
export function replayRatings(players: PlayerRecord[], bundles: TournamentWithMatches[], history: RatingReplayHistory,
  prefix: RatingReplayPrefixTournament[] = []): RatingReplayResult {
  const events: ReplayEvent[] = ratingReplayEvents(bundles, history.resets);
  // 確定済み先頭大会はイベントキーと参加者だけで照合し、原本の試合を必要としません。
  for (const tournament of prefix) {
    if (!tournament["finalized-at"]) throw new Error("確定済み大会の要約が不正です。");
    events.push({ key: JSON.stringify(["tournament", tournament["tournament-id"], tournament.revision,
      tournament["held-on"], tournament["created-at"]]), date: tournament["held-on"], created: tournament["created-at"], prefix: tournament });
  }
  if (prefix.length) events.sort((a, b) => a.date.localeCompare(b.date) || a.created.localeCompare(b.created) || a.key.localeCompare(b.key));
  const checkpoints: RatingReplayHistory["checkpoints"] = [];
  const results: RatingReplayResult["tournament-results"] = {};
  const ratings: RatingReplayResult["public-ratings-by-tournament"] = {};
  const snapshots: RatingReplayResult["snapshots"] = {};
  const recalculated: string[] = [];
  let states: Record<string, RatingState> = {};
  let canReuse = true;

  for (const [index, event] of events.entries()) {
    const checkpoint = history.checkpoints[index];
    canReuse = canReuse && checkpoint?.["event-key"] === event.key;
    if (canReuse) {
      // 共通形式の確定済み状態をそのまま使います。不足した日付を推測で補完しません。
      const tournament = "bundle" in event ? event.bundle.tournament : "prefix" in event ? event.prefix : undefined;
      if (tournament) {
        const hasMissingDate = tournament["participant-ids"].some(id =>
          checkpoint.players[id]?.["last-participated-on"] !== event.date);
        if (hasMissingDate) throw new Error("確定済みレート履歴の最終参加日が不正です。");
      }
      states = structuredClone(checkpoint.players);
    } else if ("prefix" in event) {
      // 履歴が一致しない要約を空試合として再計算することを禁止します。
      throw new Error("確定済み大会の要約とレート履歴が一致しません。");
    } else if ("reset" in event) {
      states = Object.fromEntries(players.map(player => [player["management-id"], createInitialRatingState()]));
    } else {
      // 参加者のRDだけを最終参加日から補正し、不参加者の状態は保持します。
      const { tournament, matches } = event.bundle;
      const ids = new Set(tournament["participant-ids"]);
      const participants = players.filter(player => ids.has(player["management-id"]));
      const before: Record<string, RatingState> = {};
      for (const player of participants) {
        const id = player["management-id"];
        const previousDate = states[id]?.["last-participated-on"];
        const elapsed = previousDate ? (Date.parse(event.date) - Date.parse(previousDate)) / 86400000 : 0;
        before[id] = applyInactivityDeviation(states[id] ?? createInitialRatingState(), elapsed);
      }
      const result = calculateTournamentRatingPeriod(participants, tournament, matches, before);
      // 次回の大会計算で全大会を走査しなくてよいよう、参加日も状態に保存します。
      for (const [id, nextState] of Object.entries(result["next-states"])) {
        states[id] = { ...nextState, "last-participated-on": event.date };
      }
      const id = tournament["tournament-id"];
      results[id] = result["tournament-result"];
      ratings[id] = result["public-ratings"];
      recalculated.push(id);
    }

    // 確定済みチェックポイントの値を変更せず、参照用スナップショットを保持します。
    if ("bundle" in event) {
      snapshots[event.bundle.tournament["tournament-id"]] = structuredClone(states);
    }
    checkpoints.push({ "event-key": event.key, players: structuredClone(states) });
  }
  return {
    "current-states": states, "tournament-results": results,
    "public-ratings-by-tournament": ratings, snapshots,
    history: { version: 1, checkpoints, resets: history.resets },
    "recalculated-tournament-ids": recalculated,
  };
}
