import type { PlayerRecord, RatingReplayHistory, RatingReplayResult, RatingState, RatingResetEvent } from "@shared/types";
import { applyInactivityDeviation, calculateTournamentRatingPeriod, type TournamentWithMatches } from "./rating";
import { createInitialRatingState } from "./glicko2";

type Event = { key: string; date: string; created: string; bundle: TournamentWithMatches }
  | { key: string; date: string; created: string; reset: RatingResetEvent };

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
export function replayRatings(players: PlayerRecord[], bundles: TournamentWithMatches[], history: RatingReplayHistory): RatingReplayResult {
  const events = ratingReplayEvents(bundles, history.resets);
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
      // 移行時に確定した状態をそのまま引き継ぎます。
      const previousStates = states;
      states = structuredClone(checkpoint.players);
      // 移行前のチェックポイントには最終参加日がないため、直前の値を引き継ぎます。
      for (const [id, state] of Object.entries(states)) {
        const previousDate = previousStates[id]?.["last-participated-on"];
        const isReset = "reset" in event;
        if (!isReset && !state["last-participated-on"] && previousDate) {
          states[id] = { ...state, "last-participated-on": previousDate };
        }
      }
      // 既存履歴に日付が未保存の場合も、補完後の状態をチェックポイントへ残します。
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

    // 旧チェックポイントには参加日がないため、再利用時だけ該当大会の参加者を補完します。
    // 保存済みレート値は変更せず、後続の差分計算に必要な日付のみ記録します。
    if ("bundle" in event) {
      if (canReuse) {
        for (const id of event.bundle.tournament["participant-ids"]) {
          const state = states[id];
          if (state) states[id] = { ...state, "last-participated-on": event.date };
        }
      }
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
