import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { readPublicationHead, PublicationConflictError } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { readTournamentProposal, assertTournamentProposalBase, assertTournamentRecoveryBase } from "./tournament-proposals.mjs";
import { validateTournamentSnapshot } from "./validate.mjs";
import { collectTournamentStatisticsInput } from "../packages/shared/src/statistics-input.mjs";
import { planStatisticsUpdate } from "./statistics-delta.mjs";
import { hasCompleteStatisticsInputs, matchesSnapshotCatalog, readSnapshotCatalog } from "./snapshot-catalog.mjs";
import { ratingHistoryEventKeys, validateRatingHistory } from "./rating-history.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const OWNERSHIP_FIELDS = ["created-by-uid", "owner-uid", "manager-uids"];

/** 確定済み公開一覧に対応する原本だけを取り出します。 */
async function loadTrustedCatalog(bucket, head, scopedContext) {
  const object = await bucket.get(head.candidateKey);
  if (!object) throw new PublicationRequestError("確定済み公開候補がありません。", 503);
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  const files = candidate.files;
  const ids = candidate["snapshot-ids"];
  const index = JSON.parse(files["/data/tournaments/index.json"]);
  const hasValidIndex = candidate.revision === head.revision
    && index["publish-revision"] === head.revision
    && Array.isArray(index.tournaments) && !!index.tournaments.length
    && Array.isArray(ids) && ids.length === index.tournaments.length
    && new Set(ids).size === ids.length;
  if (!hasValidIndex) throw new PublicationRequestError("公開一覧と原本参照が一致しません。", 503);

  const originals = new Map();
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  if (entries.size !== ids.length) throw new PublicationRequestError("公開大会IDが重複しています。", 503);
  const catalog = readSnapshotCatalog(candidate, index);
  const history = candidate["rating-replay-history"];
  // 通常のCloudflare APIは移行済みデータだけを使います。未移行なら全件取得で補完せず停止します。
  if (scopedContext?.requireNewFormat && (candidate["snapshot-format"] !== 2 || !hasCompleteStatisticsInputs(catalog))) {
    throw new PublicationRequestError("大会原本の新形式への移行が必要です。", 503);
  }

  /** 読み込んだ原本を公開一覧と照合します。 */
  async function readOriginal(id, summary) {
    if (typeof id !== "string" || !UUID.test(id)) throw new PublicationRequestError("原本参照が不正です。", 503);
    const object = await bucket.get("preview/snapshots/" + id + ".json");
    if (!object) throw new PublicationRequestError("大会原本がありません。", 503);
    const { snapshot } = await object.json();
    validateTournamentSnapshot(snapshot);
    if (scopedContext?.requireNewFormat && snapshot.version !== 2) {
      throw new PublicationRequestError("大会原本の新形式への移行が必要です。", 503);
    }
    const tournament = snapshot.tournament;
    const tournamentId = tournament["tournament-id"];
    const entry = entries.get(tournamentId);
    if (!entry) throw new PublicationRequestError("公開一覧と大会原本が一致しません。", 503);
    const asset = JSON.parse(files[entry["asset-path"]]);
    const matchesIndex = asset["tournament-id"] === tournamentId
      && asset["held-on"] === tournament["held-on"] && asset.revision === tournament.revision;
    const matchesSummary = !summary || matchesSnapshotCatalog(summary, id, tournament);
    if (!matchesIndex || !matchesSummary) throw new PublicationRequestError("公開大会のリビジョンまたは原本一覧が一致しません。", 503);
    return { id, snapshot, summary };
  }

  // 軽量形式対応の計算入力と確定時は、更新対象の原本だけを読み込みます。
  // 旧クライアント・旧一覧は従来の全件取得を維持します。
  const isCompact = hasCompleteStatisticsInputs(catalog) && !!scopedContext;
  if (isCompact) {
    for (const entry of catalog) {
      originals.set(entry.tournament["tournament-id"], { id: entry.id, summary: entry,
        snapshot: { tournament: entry.tournament, matches: [] } });
    }
    validateRatingHistory(history, [...originals.values()].map(entry => entry.snapshot));
    const { proposal, admin } = scopedContext;
    const merged = mergeProposal(originals, proposal, admin);
    const range = calculationRange(merged.bundles, history);
    const updateIds = new Set(range["recalculated-tournament-ids"]);
    updateIds.add(merged.tournamentId);
    for (const entry of catalog) {
      const id = entry.tournament["tournament-id"];
      if (updateIds.has(id)) originals.set(id, await readOriginal(entry.id, entry));
    }
  } else {
    for (const [position, id] of ids.entries()) {
      const original = await readOriginal(id, catalog?.[position]);
      const tournamentId = original.snapshot.tournament["tournament-id"];
      if (originals.has(tournamentId)) throw new PublicationRequestError("公開一覧と大会原本が一致しません。", 503);
      originals.set(tournamentId, original);
    }
  }

  return {
    originals,
    isCompact,
    candidate,
    files,
    index,
    calculationPlayers: candidate["calculation-players"],
    playerAddedRevisions: candidate["player-added-revisions"] ?? {},
    history,
    masters: {
      players: JSON.parse(files["/data/players.json"]),
      parts: JSON.parse(files["/data/parts.json"]),
      notices: JSON.parse(files["/data/notices.json"]),
    },
    settings: JSON.parse(files["/data/statistics.json"]).settings,
  };
}

/** 保存済み申請でも、使用直前に現在の所有者・共同管理者を確認します。 */
export function mergeProposal(originals, proposal, admin) {
  const source = proposal.tournament;
  const tournamentId = source?.["tournament-id"];
  if (typeof tournamentId !== "string" || !ID.test(tournamentId)) {
    throw new PublicationRequestError("大会IDが不正です。");
  }
  const original = originals.get(tournamentId)?.snapshot.tournament;
  const expectedRevision = original?.revision ?? 0;
  if (proposal["expected-tournament-revision"] !== expectedRevision || source.revision !== expectedRevision + 1) {
    throw new PublicationConflictError();
  }
  if (original) {
    const owner = original["owner-uid"] || original["created-by-uid"];
    const isOwner = !!owner && owner === admin.uid;
    const managers = original["manager-uids"];
    const isCoManager = Array.isArray(managers) && managers.includes(admin.uid);
    if (!isOwner && !isCoManager && admin.role !== "super-admin") {
      throw new PublicationRequestError("現在の大会編集権限がありません。", 403);
    }
  }
  const tournament = { ...source };
  delete tournament["public-ratings"];
  for (const field of OWNERSHIP_FIELDS) {
    delete tournament[field];
    if (original && Object.hasOwn(original, field)) tournament[field] = original[field];
  }
  if (original) {
    tournament["created-at"] = original["created-at"];
  } else {
    tournament["created-by-uid"] = admin.uid;
    tournament["owner-uid"] = admin.uid;
    tournament["manager-uids"] = [];
    tournament["created-at"] = proposal["submitted-at"];
  }
  tournament["updated-at"] = proposal["submitted-at"];

  const bundles = [];
  for (const { snapshot } of originals.values()) {
    if (snapshot.tournament["tournament-id"] === tournamentId) continue;
    bundles.push({ tournament: snapshot.tournament, matches: snapshot.matches, ...(snapshot["rating-changes-by-match"] ? { "rating-changes-by-match": snapshot["rating-changes-by-match"] } : {}), ...(snapshot["match-rating-basis"] ? { "match-rating-basis": snapshot["match-rating-basis"] } : {}) });
  }
  bundles.push({ tournament, matches: proposal.matches });
  return { tournamentId, bundles };
}

/** レート履歴と開催順から再計算が必要な最初のイベントを求めます。 */
export function calculationRange(bundles, history) {
  const keys = ratingHistoryEventKeys(bundles, history.resets);
  let start = 0;
  while (start < keys.length && keys[start] === history.checkpoints[start]?.["event-key"]) start++;
  const suffix = keys.slice(start);
  return {
    "recalculation-start-index": start,
    "recalculated-tournament-ids": suffix.map(key => JSON.parse(key))
      .filter(event => event[0] === "tournament").map(event => event[1]),
    "checkpoint-event-keys": suffix,
  };
}

/**
 * 通常管理者が自動公開するための信頼済み入力を組み立てます。
 * 計算入力は確定済み原本から構築し、端末の他大会・未公開マスターを採用しません。
 * 公開中・未配信の別候補を勝手に引き継いで公開しないよう、配信済み版に限定します。
 */
export async function loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase = false, includeStorageBase = false, recoveryReservationToken, compact = false, browserStatistics = false, requireNewFormat = false } = {}) {
  const proposal = await readTournamentProposal(bucket, admin, proposalId);
  if (proposal["submitted-by-uid"] !== admin.uid) {
    throw new PublicationRequestError("自分の大会変更申請だけを公開できます。", 403);
  }
  const head = await readPublicationHead(bucket);
  // お知らせだけの先行公開なら最新の配信済み候補から読み直します。
  if (recoveryReservationToken !== undefined) {
    assertTournamentRecoveryBase(head, proposal, admin, recoveryReservationToken);
  } else {
    assertTournamentProposalBase(head, proposal);
  }
  const scopedContext = requireCalculationBase && (includeStorageBase || compact) ? { proposal, admin, requireNewFormat } : undefined;
  const { originals, isCompact, candidate, files, index, masters, settings, calculationPlayers, history, playerAddedRevisions } = await loadTrustedCatalog(bucket, head, scopedContext);
  if (requireCalculationBase) {
    // 旧大会の計算結果を推測で補完しないよう、履歴と確定選手属性が揃うまで停止します。
    try {
      validateRatingHistory(history, [...originals.values()].map(entry => entry.snapshot));
    } catch {
      throw new PublicationRequestError("確定済みレート履歴が不足または不一致です。", 503);
    }
    const playerIds = new Set(masters.players.players.map(player => player["player-id"]));
    const hasValidPlayers = Array.isArray(calculationPlayers)
      && calculationPlayers.length === playerIds.size
      && new Set(calculationPlayers.map(player => player?.["management-id"])).size === playerIds.size
      && calculationPlayers.every(player => playerIds.has(player?.["management-id"])
        && typeof player["is-rating-participant"] === "boolean"
        && typeof player["created-at"] === "string" && Number.isFinite(Date.parse(player["created-at"])));
    if (!hasValidPlayers) throw new PublicationRequestError("確定済み選手の計算属性が不足しています。", 503);
  }
  const merged = mergeProposal(originals, proposal, admin);
  if (requireCalculationBase) {
    const ids = new Set(calculationPlayers.map(player => player["management-id"]));
    const hasUnknownParticipant = merged.bundles.some(bundle =>
      bundle.tournament["participant-ids"].some(id => !ids.has(id)));
    if (hasUnknownParticipant) throw new PublicationRequestError("確定選手マスターに未登録の参加者がいます。");
  }
  // 計算自体ではなく更新範囲の確定です。開催日変更による順序入れ替えにも対応します。
  const recalculation = requireCalculationBase ? calculationRange(merged.bundles, history) : undefined;
  // 対応ブラウザだけに、更新対象の実原本と再利用する先頭大会の要約を分離して返します。
  const useCompactResponse = isCompact && compact && !includeStorageBase;
  const statisticsPlan = requireCalculationBase && (includeStorageBase || useCompactResponse)
    ? planStatisticsUpdate(candidate, [...originals.values()].map(entry => entry.snapshot.tournament),
      merged.bundles.map(bundle => bundle.tournament), merged.tournamentId) : undefined;
  const updateIds = new Set(recalculation?.["recalculated-tournament-ids"] ?? []);
  const compactResponse = useCompactResponse ? {
    "rating-prefix": merged.bundles.filter(bundle => !updateIds.has(bundle.tournament["tournament-id"]))
      .map(bundle => {
        const t = bundle.tournament;
        const input = originals.get(t["tournament-id"]).summary["statistics-input"];
        return { "tournament-id": t["tournament-id"], "held-on": t["held-on"], "created-at": t["created-at"],
          revision: t.revision, "participant-ids": t["participant-ids"], "finalized-at": input["finalized-at"] };
      }),
    // 新ブラウザは変更大会の統計入力を自分で生成します。旧クライアントだけ従来の生成を維持します。
    "statistics-inputs": merged.bundles
      .filter(bundle => !browserStatistics || bundle.tournament["tournament-id"] !== merged.tournamentId)
      .map(bundle => bundle.tournament["tournament-id"] === merged.tournamentId
        ? collectTournamentStatisticsInput(bundle)
        : originals.get(bundle.tournament["tournament-id"]).summary["statistics-input"]),
  } : {};
  return {
    ...(recalculation ?? {}),
    ...compactResponse,
    ...(browserStatistics && requireCalculationBase && !includeStorageBase ? { "statistics-input-mode": "browser-v1" } : {}),
    ...(useCompactResponse && statisticsPlan?.canReuse ? { "statistics-delta-plan": statisticsPlan.selection } : {}),
    ...(includeStorageBase ? { "storage-base": { originals, files, index, playerAddedRevisions, statisticsPlan, isCompact, snapshotFormat: candidate["snapshot-format"] } } : {}),
    revision: head.revision,
    proposalId,
    tournamentId: merged.tournamentId,
    bundles: useCompactResponse ? merged.bundles.filter(bundle => updateIds.has(bundle.tournament["tournament-id"])) : merged.bundles,
    masters,
    settings,
    "calculation-players": calculationPlayers,
    "rating-replay-history": history,
    "snapshot-ids-by-tournament": Object.fromEntries(
      [...originals].map(([id, entry]) => [id, entry.id]),
    ),
  };
}
