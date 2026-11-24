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
  const lastParticipation = new Map<string, string>();
  let states: Record<string, RatingState> = {};
  let canReuse = true;

  for (const [index, event] of events.entries()) {
    const checkpoint = history.checkpoints[index];
    canReuse = canReuse && checkpoint?.["event-key"] === event.key;
    if (canReuse) {
      // 移行時に確定した状態をそのまま引き継ぎます。
      states = structuredClone(checkpoint.players);
      checkpoints.push(checkpoint);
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
        const previousDate = lastParticipation.get(id);
        const elapsed = previousDate ? (Date.parse(event.date) - Date.parse(previousDate)) / 86400000 : 0;
        before[id] = applyInactivityDeviation(states[id] ?? createInitialRatingState(), elapsed);
      }
      const result = calculateTournamentRatingPeriod(participants, tournament, matches, before);
      Object.assign(states, result["next-states"]);
      const id = tournament["tournament-id"];
      results[id] = result["tournament-result"];
      ratings[id] = result["public-ratings"];
      recalculated.push(id);
    }

    // 再利用した大会も参加履歴を復元し、手動リセットで履歴を区切ります。
    if ("reset" in event) {
      lastParticipation.clear();
    } else {
      for (const id of event.bundle.tournament["participant-ids"]) lastParticipation.set(id, event.date);
      snapshots[event.bundle.tournament["tournament-id"]] = structuredClone(states);
    }
    if (!canReuse) checkpoints.push({ "event-key": event.key, players: structuredClone(states) });
  }
  return {
    "current-states": states, "tournament-results": results,
    "public-ratings-by-tournament": ratings, snapshots,
    history: { version: 1, checkpoints, resets: history.resets },
    "recalculated-tournament-ids": recalculated,
  };
}
