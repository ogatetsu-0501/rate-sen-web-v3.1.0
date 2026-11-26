import type { PlayerRecord, PrivateDataKeyDocument } from "@shared/types";
import type { ScopedTournamentCalculationInput, ScopedTournamentCommitInput } from "./types";
import { recalculateWorkspaceInWorker, generateStatisticsInWorker, generateStatisticsFromInputsInWorker, buildBrowserStatisticsInWorker, buildPublicationAssetsInWorker } from "@workspace/lib/workspaceWorkerClient";

/** R2から受け取った確定原本だけで計算し、後続大会の派生値だけを返します。 */
export async function calculateScopedTournament(input: ScopedTournamentCalculationInput, keyDocument: PrivateDataKeyDocument): Promise<ScopedTournamentCommitInput> {
  const history = input["rating-replay-history"];
  const start = input["recalculation-start-index"];
  const keys = input["checkpoint-event-keys"];
  const ids = input["recalculated-tournament-ids"];
  const hasValidScope = history?.version === 1 && Array.isArray(history.checkpoints)
    && Array.isArray(history.resets) && Number.isSafeInteger(start) && start >= 0
    && start <= history.checkpoints.length && Array.isArray(keys) && !!keys.length
    && Array.isArray(ids) && ids.includes(input.tournamentId);
  if (!hasValidScope) throw new Error("確定済み計算履歴または更新範囲が不正です。");

  // 軽量形式は全大会が統計入力または実原本に対応する場合だけ使用します。
  const prefix = input["rating-prefix"];
  const statisticsInputs = input["statistics-inputs"];
  const isCompact = prefix !== undefined || statisticsInputs !== undefined;
  const usesBrowserStatistics = input["statistics-input-mode"] === "browser-v1";
  if (isCompact) {
    if (!Array.isArray(prefix) || !Array.isArray(statisticsInputs)) throw new Error("軽量計算入力が不足しています。");
    const tournamentIds = new Set(input.bundles.map(bundle => bundle.tournament["tournament-id"]));
    const updatedIds = new Set(ids);
    const allTournaments = [...input.bundles.map(bundle => bundle.tournament), ...prefix];
    const allIds = new Set(allTournaments.map(tournament => tournament["tournament-id"]));
    // 新形式では変更大会の入力を自分で作るため、受信済み一覧からは除外します。
    const cachedTournaments = usesBrowserStatistics
      ? allTournaments.filter(tournament => tournament["tournament-id"] !== input.tournamentId)
      : allTournaments;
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
  }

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
  const selection = input["statistics-delta-plan"];
  // 原本が必要なのは変更大会のみ。旧候補では全原本から一度だけ移行用入力を生成します。
  const browserStatistics = usesBrowserStatistics ? await buildBrowserStatisticsInWorker({
    cached: statisticsInputs ?? [],
    bundles: isCompact ? result.tournaments.filter(bundle => bundle.tournament["tournament-id"] === input.tournamentId) : result.tournaments,
    parts: input.masters.parts, settings: input.settings, generatedAt: ratingState["updated-at"], selection,
  }) : undefined;
  const statistics = browserStatistics?.statistics ?? (statisticsInputs
    ? await generateStatisticsFromInputsInWorker({ inputs: statisticsInputs, parts: input.masters.parts, settings: input.settings, generatedAt: ratingState["updated-at"], selection })
    : await generateStatisticsInWorker(result.tournaments, input.masters.parts, input.settings, ratingState["updated-at"]));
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
  const assets = await buildPublicationAssetsInWorker({ tournaments, files: {}, keyDocument });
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
    "statistics-input-updates": browserStatistics?.["statistics-input-updates"] };
}
