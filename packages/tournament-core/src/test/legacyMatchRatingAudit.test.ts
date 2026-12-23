// @vitest-environment node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decryptJson } from "@shared/crypto";
import type {
  MonthlyTournamentData, MonthlyTournamentPrivateData, PrivateDataKeyDocument,
  PublicTournamentIndexData, RatingReplayHistory, RatingState, MatchRatingBasis,
} from "@shared/types";
import { createInitialRatingState, updateRating, restoreMatchRatingContributions } from "@core/glicko2";
import type { OpponentResult } from "@core/glicko2";

// 実データと鍵は端末内でのみ読みます。通常のCIでは実データ検証をスキップします。
const publicDir = process.env.BEYRATE_AUDIT_PUBLIC_DIR;
const historyPath = process.env.BEYRATE_AUDIT_HISTORY;
const keyPath = process.env.BEYRATE_AUDIT_KEYS;
const hasAudit = !!publicDir || !!historyPath || !!keyPath;

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, "")) as T;
}

describe("legacy match rating audit", () => {
  it.skipIf(!hasAudit)("compares actual saved contributions without writing data", async () => {
    if (!publicDir || !historyPath || !keyPath) throw new Error("監査用の3つのパスを指定してください。");
    const [index, history, keys] = await Promise.all([
      readJson<PublicTournamentIndexData>(join(publicDir, "tournaments", "index.json")),
      readJson<RatingReplayHistory>(historyPath),
      readJson<PrivateDataKeyDocument>(keyPath),
    ]);
    expect(history.resets).toHaveLength(0);
    expect(history.checkpoints).toHaveLength(index.tournaments.length);
    const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
    const months = new Map<string, { publicData: MonthlyTournamentData; privateData: MonthlyTournamentPrivateData }>();
    for (const month of new Set(index.tournaments.map(entry => entry.month))) {
      expect(month).toMatch(/^\d{4}-\d{2}$/);
      const publicData = await readJson<MonthlyTournamentData>(join(publicDir, "tournaments", month + ".json"));
      const encrypted = publicData["private-data"];
      const key = keys.keys[encrypted["key-id"]];
      if (!key) throw new Error("必要な復号鍵がありません。");
      const privateData = await decryptJson<MonthlyTournamentPrivateData>(encrypted, key);
      months.set(month, { publicData, privateData });
    }

    // 旧方式の直前状態を用い、移行済み履歴の値は更新しません。
    let previous: Record<string, RatingState> = {};
    const seen = new Set<string>();
    const report = { tournaments: 0, matches: 0, ratedMatches: 0, comparedValues: 0,
      missingValues: 0, extraValues: 0, differingValues: 0, differingStates: 0,
      oldBytes: 0, newBytes: 0, maxError: 0 };
    for (const checkpoint of history.checkpoints) {
      const [kind, id, revision, heldOn, createdAt] = JSON.parse(checkpoint["event-key"]);
      const entry = entries.get(id);
      const month = entry && months.get(entry.month);
      const tournament = month?.publicData.tournaments[id];
      const details = month?.privateData.tournaments[id];
      const hasMatchingEvent = kind === "tournament" && !!tournament && !!details
        && !seen.has(id) && tournament.revision === revision
        && tournament["held-on"] === heldOn && tournament["created-at"] === createdAt;
      if (!hasMatchingEvent || !tournament || !details) throw new Error("大会と履歴が一致しません。");
      seen.add(id);
      report.tournaments++;
      report.matches += tournament.matches.length;
      const participants = new Set(tournament["participant-ids"]);
      const results = new Map<string, OpponentResult[]>();
      const basis: Record<string, MatchRatingBasis> = {};
      const restored: Record<string, Record<string, number>> = {};
      for (const playerId of participants) results.set(playerId, []);
      for (const match of tournament.matches) {
        if (match["is-forfeit"]) continue;
        const matchId = match["match-id"];
        const score = details.results[matchId];
        const a = match["player-1-id"];
        const b = match["player-2-id"];
        if (!score || !score.every(Number.isFinite) || !participants.has(a) || !participants.has(b)) {
          throw new Error("試合結果または参加者が不足しています。");
        }
        report.ratedMatches++;
        for (const [playerId, opponentId, won] of [[a, b, score[0] > score[1]], [b, a, score[0] <= score[1]]] as const) {
          const opponent = previous[opponentId] ?? createInitialRatingState();
          results.get(playerId)?.push({ "match-id": matchId, "opponent-id": opponentId,
            "opponent-rating": opponent.rating, "opponent-deviation": opponent.deviation, score: won ? 1 : 0 });
        }
      }

      // 上限適用前RDは旧計算を再現して取得し、保存済み終了状態とも照合します。
      for (const [playerId, opponents] of results) {
        const before = previous[playerId] ?? createInitialRatingState();
        const update = updateRating(before, opponents);
        const after = checkpoint.players[playerId];
        const matchesState = !!after && (["rating", "deviation", "volatility"] as const)
          .every(field => Math.abs(update.state[field] - after[field]) <= 1e-8);
        if (!matchesState) report.differingStates++;
        basis[playerId] = { "rating-before": before.rating, "deviation-before": before.deviation,
          "rating-after": update.state.rating, "contribution-deviation": update["contribution-deviation"] };
        const values = restoreMatchRatingContributions(before.rating, update["contribution-deviation"], opponents);
        for (const [matchId, value] of Object.entries(values)) {
          const changes = restored[matchId] ?? {};
          changes[playerId] = Math.round(value * 10) / 10;
          restored[matchId] = changes;
        }
      }
      const saved = details["rating-changes-by-match"] ?? {};
      for (const [matchId, changes] of Object.entries(restored)) {
        for (const [playerId, value] of Object.entries(changes)) {
          const original = saved[matchId]?.[playerId];
          if (typeof original !== "number") { report.missingValues++; continue; }
          report.comparedValues++;
          const error = Math.abs(original - value);
          report.maxError = Math.max(report.maxError, error);
          if (error > 0) report.differingValues++;
        }
      }
      for (const [matchId, changes] of Object.entries(saved)) {
        for (const playerId of Object.keys(changes)) {
          if (!Object.hasOwn(restored[matchId] ?? {}, playerId)) report.extraValues++;
        }
      }
      // 旧形式の丸め済み実データと、新形式の非丸めデータのUTF-8容量を比較します。
      report.oldBytes += Buffer.byteLength(JSON.stringify({ "rating-changes-by-match": saved }));
      report.newBytes += Buffer.byteLength(JSON.stringify({ "match-rating-basis": basis }));
      previous = checkpoint.players;
    }
    // 鍵・スコア・選手名・原本は一切出力しません。
    console.table(report);
    expect(report.ratedMatches).toBeGreaterThan(0);
    expect(report.comparedValues).toBe(report.ratedMatches * 2);
    expect(report.missingValues + report.extraValues + report.differingValues + report.differingStates).toBe(0);
  });
});
