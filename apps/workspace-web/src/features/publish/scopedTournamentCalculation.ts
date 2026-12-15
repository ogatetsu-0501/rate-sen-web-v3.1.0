import { MIN_STATISTICS_TOP_LIMIT, MAX_STATISTICS_TOP_LIMIT } from "@shared/statistics-input.mjs";
import type { PlayerRecord, PrivateDataKeyDocument } from "@shared/types";
import { recalculateWorkspaceInWorker, buildBrowserStatisticsInWorker, buildPublicationAssetsInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { ScopedTournamentCalculationInput, ScopedTournamentCommitInput } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasTournamentId(value: unknown): boolean {
  return isRecord(value) && typeof value["tournament-id"] === "string" && !!value["tournament-id"].trim();
}

function isCalculationPlayer(value: unknown): boolean {
  return isRecord(value)
    && typeof value["management-id"] === "string" && !!value["management-id"].trim()
    && typeof value["created-at"] === "string" && Number.isFinite(Date.parse(value["created-at"]))
    && typeof value["is-rating-participant"] === "boolean";
}

/** Workerを呼ぶ前に、確定原本と集計設定が同じ更新範囲を指しているか確認します。 */
function validateCalculationInput(input: ScopedTournamentCalculationInput) {
  const history = input["rating-replay-history"];
  const start = input["recalculation-start-index"];
  const keys = input["checkpoint-event-keys"];
  const ids = input["recalculated-tournament-ids"];
  const hasValidScope = history?.version === 1 && Array.isArray(history.checkpoints)
    && Array.isArray(history.resets) && Number.isSafeInteger(start) && start >= 0
    && start <= history.checkpoints.length && Array.isArray(keys) && !!keys.length
    && Array.isArray(ids) && ids.includes(input.tournamentId);
  if (!hasValidScope) throw new Error("確定済み計算履歴または更新範囲が不正です。");
  // レート値の走査はWorkerに任せ、端末で再利用する履歴とイベントの形だけを確認します。
  const hasHistoryRows = history.checkpoints.every((row: unknown) => isRecord(row)
    && typeof row["event-key"] === "string" && !!row["event-key"].trim() && isRecord(row.players))
    && history.resets.every((row: unknown) => isRecord(row)
      && typeof row["reset-id"] === "string" && !!row["reset-id"].trim()
      && typeof row["held-on"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row["held-on"])
      && Number.isFinite(Date.parse(row["held-on"]))
      && typeof row["created-at"] === "string" && Number.isFinite(Date.parse(row["created-at"])))
    && keys.every((key: unknown) => typeof key === "string" && !!key.trim());
  if (!hasHistoryRows) throw new Error("確定済みレート履歴の形式が不正です。");

  // 軽量形式は全大会が統計入力または実原本に対応する場合だけ使用します。
  const prefix = input["rating-prefix"];
  const statisticsInputs = input["statistics-inputs"];
  const hasNewInput = input["statistics-input-mode"] === "browser-v1"
    && Array.isArray(prefix) && Array.isArray(statisticsInputs);
  if (!hasNewInput) throw new Error("新形式の計算入力が不足しています。");
  // 計算を開始する前に必須の原本行を確認します。未入力スコアなど旧大会の任意項目は保持します。
  const hasValidBundles = Array.isArray(input.bundles) && input.bundles.every((bundle: unknown) =>
    isRecord(bundle) && hasTournamentId(bundle.tournament)
    && Array.isArray(bundle.matches) && bundle.matches.every(isRecord));
  if (!hasValidBundles || !prefix.every(hasTournamentId) || !statisticsInputs.every(hasTournamentId)) {
    throw new Error("確定済み計算入力の大会・試合データが不正です。");
  }
  if (!Array.isArray(input["calculation-players"]) || !input["calculation-players"].every(isCalculationPlayer)) {
    throw new Error("確定済み計算入力の選手データが不正です。");
  }
  const tournamentIds = new Set(input.bundles.map(bundle => bundle.tournament["tournament-id"]));
  const updatedIds = new Set(ids);
  const allTournaments = [...input.bundles.map(bundle => bundle.tournament), ...prefix];
  const allIds = new Set(allTournaments.map(tournament => tournament["tournament-id"]));
  // 変更大会の統計入力は端末で生成するため、確定済み入力の一覧から除外します。
  const cachedTournaments = allTournaments.filter(tournament => tournament["tournament-id"] !== input.tournamentId);
  const statisticsById = new Map(statisticsInputs.map(item => [item["tournament-id"], item]));
  const isValid = tournamentIds.size === input.bundles.length && tournamentIds.size === updatedIds.size
    && ids.every(id => tournamentIds.has(id)) && allIds.size === allTournaments.length
    && statisticsById.size === cachedTournaments.length && statisticsInputs.length === cachedTournaments.length
    && cachedTournaments.every(tournament => {
      const item = statisticsById.get(tournament["tournament-id"]);
      return item?.version === 1 && item.revision === tournament.revision
        && item["held-on"] === tournament["held-on"] && item["created-at"] === tournament["created-at"];
    });
  if (!isValid) throw new Error("軽量計算入力の大会一覧が一致しません。");

  const selection = input["statistics-delta-plan"];
  // 差分では期間と設定が確定済み統計に結び付くため、欠けた値を既定値で補完しません。
  // 計画がない旧形式の全体再計算では、既存の設定の補完を維持します。
  if (selection !== undefined) {
    const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/;
    const isSelectionValid = isRecord(selection)
      && Array.isArray(selection["tournament-ids"]) && selection["tournament-ids"].length === 1
      && selection["tournament-ids"][0] === input.tournamentId && Array.isArray(selection.months)
      && selection.months.every(month => typeof month === "string" && monthPattern.test(month))
      && new Set(selection.months).size === selection.months.length;
    const settings = input.settings;
    const hasValidSettings = isRecord(settings) && ([settings.tournament, settings.month, settings.cumulative])
      .every(limit => typeof limit === "number" && Number.isInteger(limit) && limit >= MIN_STATISTICS_TOP_LIMIT && limit <= MAX_STATISTICS_TOP_LIMIT);
    if (!isSelectionValid || !hasValidSettings) throw new Error("統計の差分計画または集計設定が不正です。");
  }

  // 公開統計に必要なパーツ一覧も先に確認し、不足時はレートの再計算を始めません。
  const parts = input.masters?.parts;
  if (!isRecord(parts) || !Array.isArray(parts.categories) || !Array.isArray(parts.parts)) {
    throw new Error("確定済み計算入力のパーツマスターが不正です。");
  }

  return { history, start, keys, ids, prefix, statisticsInputs, selection, parts };
}

/** R2から受け取った確定原本だけで計算し、後続大会の派生値だけを返します。 */
export async function calculateScopedTournament(input: ScopedTournamentCalculationInput, keyDocument: PrivateDataKeyDocument): Promise<ScopedTournamentCommitInput> {
  const { history, start, keys, ids, prefix, statisticsInputs, selection, parts } = validateCalculationInput(input);
  // レート計算に必要な選手属性だけを使用し、ログイン情報や端末下書きは参照しません。
  const players: PlayerRecord[] = input["calculation-players"].map(player => ({
    "management-id": player["management-id"], "created-at": player["created-at"],
    "is-rating-participant": player["is-rating-participant"],
    "player-name": "", "is-anonymous": false, "login-id": "", "firebase-uid": "",
    "is-active": true, "is-login-enabled": false, "updated-at": player["created-at"],
  }));
  const result = await recalculateWorkspaceInWorker({
    players, tournaments: input.bundles, notices: [], "rating-state": null,
    "rating-replay-history": history, "rating-replay-prefix": prefix, "cloudflare-preview-revision": input.revision,
  });
  const checkpoints = result["rating-replay-history"]?.checkpoints.slice(start);
  const ratingState = result["rating-state"];
  const hasMatchingHistory = !!checkpoints && checkpoints.length === keys.length
    && checkpoints.every((checkpoint, index) => checkpoint["event-key"] === keys[index]);
  if (!hasMatchingHistory || !checkpoints || !ratingState) throw new Error("計算結果の更新範囲が一致しません。");

  // 対象外大会の原本や派生値を送信しないよう、対象IDから差分を組み立てます。
  const bundles = new Map(result.tournaments.map(bundle => [bundle.tournament["tournament-id"], bundle]));
  const updates = ids.map(id => {
    const bundle = bundles.get(id);
    const ratings = bundle?.tournament["public-ratings"];
    const basis = bundle?.["match-rating-basis"];
    if (!bundle || !ratings || !basis) throw new Error("大会別レートの計算結果が不足しています。");
    // 新形式だけを送信します。旧大会の保存済み変動は更新対象外です。
    return { "tournament-id": id, "public-ratings": ratings, "match-rating-basis": basis };
  });
  // 通常運用では変更大会の統計入力だけを生成します。
  const browserStatistics = await buildBrowserStatisticsInWorker({
    cached: statisticsInputs,
    bundles: result.tournaments.filter(bundle => bundle.tournament["tournament-id"] === input.tournamentId),
    parts, settings: input.settings, generatedAt: ratingState["updated-at"], selection,
  });
  const statistics = browserStatistics.statistics;
  // 公開対象選手だけを掲載し、確定対象の大会だけ暗号化します。
  const visibleIds = new Set(players.filter(player => player["is-rating-participant"])
    .map(player => player["management-id"]));
  const tournaments = updates.map(update => {
    const bundle = bundles.get(update["tournament-id"]);
    if (!bundle) throw new Error("公開対象の大会が見つかりません。");
    return {
      tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"]
        .filter(rating => visibleIds.has(rating["player-id"])) },
      matches: bundle.matches,
      "match-rating-basis": update["match-rating-basis"],
    };
  });
  const assets = await buildPublicationAssetsInWorker({ tournaments, files: {}, keyDocument, ...(input["asset-format"] ? { "asset-format": input["asset-format"] } : {}) });
  // 送信するのは大会JSONのみ。Base64とハッシュの配信経路は後続工程で接続します。
  const preparedUpdates = updates.map((update, index) => {
    const tournament = tournaments[index].tournament;
    const path = `/data/tournaments/${tournament["held-on"].slice(0, 7)}/${update["tournament-id"]}.json`;
    const text = assets.files[path];
    if (!text) throw new Error("生成済み大会JSONが不足しています。");
    return { ...update, "prepared-asset": text };
  });
  return { "expected-revision": input.revision, "rating-updates": preparedUpdates, checkpoints, "rating-state": ratingState, statistics,
    "statistics-mode": selection ? "delta-v1" : "full-v1",
    "statistics-input-updates": browserStatistics["statistics-input-updates"] };
}
