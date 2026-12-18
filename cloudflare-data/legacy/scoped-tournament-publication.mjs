import { selectStates, readRatingUpdates, assertBrowserCommit, readBrowserStatisticsInputs } from "../tournaments/tournament-commit-validation.mjs";
export { selectStates, readRatingUpdates, assertBrowserCommit, readBrowserStatisticsInputs } from "../tournaments/tournament-commit-validation.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { loadScopedPublicationInput } from "./scoped-publication.mjs";
import { readTournamentProposal, assertTournamentProposalBase, assertTournamentRecoveryBase } from "./tournament-proposals.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { buildTournamentAsset, buildTournamentIndexEntry, acceptPreparedTournamentAsset } from "../storage/build-public-files.mjs";
import { validateTournamentSnapshot } from "../tournaments/validate.mjs";
import { snapshotCatalogEntry } from "../tournaments/snapshot-catalog.mjs";
import { resolveStatisticsUpdate } from "../statistics/statistics-delta.mjs";

const INDEX_PATH = "/data/tournaments/index.json";
const RATING_PATH = "/data/rating-state.json";
const STATISTICS_PATH = "/data/statistics.json";

/**
 * 管理者のブラウザが計算した差分を、R2確定済み原本へ反映します。
 * 過去の確定済み先頭部分・他大会の試合や設定はサーバーが保持し、再計算は行いません。
 */
export async function stageTournamentPublication(bucket, admin, proposalId, input, loadKey, { requireNewFormat = false } = {}) {
  if (requireNewFormat) assertBrowserCommit(input);
  const proposal = await readTournamentProposal(bucket, admin, proposalId);
  if (proposal["submitted-by-uid"] !== admin.uid) {
    throw new PublicationRequestError("自分の大会変更申請だけを公開できます。", 403);
  }
  const head = await readPublicationHead(bucket);
  // 応答喪失時は、同じ申請で既に確定した候補を再作成しません。
  if (head.record?.["proposal-id"] === proposalId && head.record?.["scoped-publisher-uid"] === admin.uid) {
    return { revision: head.revision, status: head.status, "published-revision": head.record["published-revision"] };
  }
  const isRecovery = input?.["recalculate-from-latest"] === true;
  const inputRevision = input?.["expected-revision"];
  if (isRecovery) {
    assertTournamentRecoveryBase(head, proposal, admin, input["reservation-token"]);
    // 復旧時は最新の計算結果のみ受け付け、以前の計算結果の再送を禁止します。
    if (inputRevision !== head.revision) throw new PublicationConflictError();
  } else {
    assertTournamentProposalBase(head, proposal);
  }
  // 旧画面との互換経路では依存版が一致する場合だけ旧計算を利用できます。
  const hasValidInputRevision = Number.isSafeInteger(inputRevision)
    && inputRevision >= proposal["expected-revision"] && inputRevision <= head.revision;
  if (!hasValidInputRevision) throw new PublicationConflictError();

  return withPublicationDomainLock(bucket, "tournament-update", admin.uid, head.revision, lock =>
    stageLockedTournamentPublication(bucket, admin, proposalId, input, loadKey, proposal, lock, requireNewFormat), input["reservation-token"]);
}

/** ロック取得後に確定済み基準を読み直し、公開候補の切替まで保持します。 */
async function stageLockedTournamentPublication(bucket, admin, proposalId, input, loadKey, proposal, lock, requireNewFormat) {
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, {
    requireCalculationBase: true, includeStorageBase: true, requireNewFormat,
    recoveryReservationToken: input["recalculate-from-latest"] ? lock.reservationToken : undefined,
  });
  const { byId, nextCheckpoints, ratingState } = readRatingUpdates(input, scope);
  const { originals, files: previousFiles, index, statisticsPlan } = scope["storage-base"];
  // 差分の基準が変わった場合は最初から計算させ、他の公開結果を上書きしません。
  if (input["statistics-mode"] === "delta-v1" && input["expected-revision"] !== scope.revision) throw new PublicationConflictError();
  const { statistics, reusable } = resolveStatisticsUpdate(input, statisticsPlan);
  const browserStatistics = readBrowserStatisticsInputs(input, scope);
  const previousHistory = scope["rating-replay-history"];
  const history = {
    version: 1, resets: previousHistory.resets,
    checkpoints: previousHistory.checkpoints.slice(0, scope["recalculation-start-index"]).concat(nextCheckpoints),
  };

  // 最新状態はブラウザの値を採用。公開対象の選手にだけ絞るのは従来の公開仕様です。
  const visibleIds = new Set(scope["calculation-players"].filter(player => player["is-rating-participant"])
    .map(player => player["management-id"]));
  const timestamp = new Date().toISOString();
  const lastTournament = [...scope.bundles].sort((left, right) =>
    left.tournament["held-on"].localeCompare(right.tournament["held-on"])
    || left.tournament["created-at"].localeCompare(right.tournament["created-at"])
    || JSON.stringify(["tournament", left.tournament["tournament-id"], left.tournament.revision, left.tournament["held-on"], left.tournament["created-at"]])
      .localeCompare(JSON.stringify(["tournament", right.tournament["tournament-id"], right.tournament.revision, right.tournament["held-on"], right.tournament["created-at"]]))).at(-1);
  const nextRatingState = {
    version: 1, "last-tournament-id": lastTournament.tournament["tournament-id"],
    "updated-at": timestamp, players: selectStates(ratingState.players),
  };
  const publicState = {
    ...nextRatingState,
    players: Object.fromEntries(Object.entries(nextRatingState.players).filter(([id]) => visibleIds.has(id))),
  };
  const files = { ...previousFiles };
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  const ids = new Map(Array.from(originals, ([id, entry]) => [id, entry.id]));
  const pending = [];
  const key = await loadKey();
  for (const bundle of scope.bundles) {
    const id = bundle.tournament["tournament-id"];
    const update = byId.get(id);
    if (!update) continue;

    // 後続大会は信頼済み原本の派生レートだけを更新します。
    const snapshot = {
      version: 2,
      tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"] },
      matches: bundle.matches,
      ...(update["match-rating-basis"]
        ? { "match-rating-basis": update["match-rating-basis"] }
        : { "rating-changes-by-match": update["rating-changes-by-match"] }),
    };
    // 全体のレート・統計は公開候補だけに保存し、大会原本には複製しません。
    const serialized = validateTournamentSnapshot(snapshot);
    const publicSnapshot = {
      ...snapshot, tournament: {
        ...snapshot.tournament, "public-ratings": update["public-ratings"].filter(rating => visibleIds.has(rating["player-id"])),
      },
    };
    let asset;
    if (update["prepared-asset"]) {
      // JSONを再暗号化せず、確定対象との対応だけ確認して端末生成の文字列を保持します。
      try {
        asset = await acceptPreparedTournamentAsset(publicSnapshot, key, update["prepared-asset"]);
        // ブラウザのJSON.stringify形式に限定し、重複キーや余分な平文を残しません。
        if (asset.text !== JSON.stringify(asset.data)) throw new Error("非正規JSON");
      } catch {
        throw new PublicationRequestError("生成済み大会JSONが確定対象と一致しません。");
      }
    } else {
      // 旧管理画面からの送信は移行期間中のみ従来処理で受け付けます。
      asset = await buildTournamentAsset(publicSnapshot, key);
    }
    const previousPath = entries.get(id)?.["asset-path"];
    if (previousPath && previousPath !== asset.path) delete files[previousPath];
    files[asset.path] = asset.text ?? JSON.stringify(asset.data);
    entries.set(id, buildTournamentIndexEntry(snapshot.tournament, asset.path));
    const snapshotId = crypto.randomUUID();
    ids.set(id, snapshotId);
    pending.push({ id: snapshotId, snapshot: JSON.parse(serialized) });
  }

  // 以前の候補と原本は上書きしません。全保存後にETagで公開候補を切り替えます。
  files[RATING_PATH] = JSON.stringify(publicState);
  files[STATISTICS_PATH] = JSON.stringify(statistics);
  files[INDEX_PATH] = JSON.stringify({
    ...index, "publish-revision": scope.revision + 1, "generated-at": timestamp,
    tournaments: [...entries.values()].sort((left, right) => right["held-on"].localeCompare(left["held-on"])
      || right["tournament-id"].localeCompare(left["tournament-id"])),
  });
  for (const record of pending) {
    await bucket.put("preview/snapshots/" + record.id + ".json", JSON.stringify({
      "schema-version": 1, "saved-by-uid": admin.uid, "saved-at": timestamp, snapshot: record.snapshot,
    }), { httpMetadata: { contentType: "application/json" } });
  }
  // 更新後の大会情報と原本IDを対応させ、次回の全原本再読込を省きます。
  const bundleById = new Map(scope.bundles.map(bundle => [bundle.tournament["tournament-id"], bundle]));
  const snapshotCatalog = Array.from(ids, ([id, snapshotId]) => {
    const original = originals.get(id);
    const bundle = bundleById.get(id);
    const generated = browserStatistics?.get(id);
    // 新ブラウザからの入力は検証済みのものを保存し、他大会の統計入力は参照を引き継ぎます。
    if (generated) return { ...snapshotCatalogEntry(snapshotId, bundle.tournament), "statistics-input": generated };
    if (id !== scope.tournamentId && original?.summary?.["statistics-input"]) {
      if (original.summary.id === snapshotId) return original.summary;
      return { ...original.summary, id: snapshotId };
    }
    // 旧ブラウザに限り互換経路で集計入力を生成します。
    if (browserStatistics) throw new PublicationRequestError("大会別統計入力が不足しています。");
    return snapshotCatalogEntry(snapshotId, bundle.tournament, bundle.matches);
  });
  const result = await stagePublication(bucket, scope.revision, files, [...ids.values()], {
    "snapshot-catalog": snapshotCatalog,
    "snapshot-format": scope["storage-base"].snapshotFormat,
    "statistics-reuse-version": reusable ? 1 : null,
    "calculation-players": scope["calculation-players"],
    "rating-replay-history": history,
    "updated-domains": ["tournament-rating"],
    "publication-lock": lock,
    "scoped-publisher-uid": admin.uid,
    "proposal-id": proposalId,
    "draft-token": proposal["draft-token"],
    "draft-target-id": proposal.tournament["tournament-id"],
  });
  return { revision: result.revision, status: result.status, "published-revision": scope.revision };
}
