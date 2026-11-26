import { validateSnapshot } from "./validate.mjs";
import { buildTournamentAsset as createTournamentAsset, buildTournamentIndexEntry } from "../packages/shared/src/tournament-asset.mjs";

export { buildTournamentIndexEntry };

/** サーバー側では保存形式を確認し、ブラウザと同じ共通処理で公開JSONを作ります。 */
export async function buildTournamentAsset(snapshot, keyDocument) {
  validateSnapshot(snapshot);
  return createTournamentAsset(snapshot, keyDocument);
}

/**
 * 複数の確定済み大会から、公開する静的JSONをまとめて構築します。
 * 大会ごとのファイルと一覧は同じ入力から作成し、不一致を防ぎます。
 *
 * ここではレートや統計の再計算を行いません。最新の確定済み
 * 公開リビジョンに明示された計算結果をそのまま利用します。
 */
export async function buildPreviewPublicCatalog(snapshots, keyDocument, masters, publication) {
  const hasMasters = Array.isArray(masters?.players?.players)
    && Array.isArray(masters?.parts?.parts)
    && Array.isArray(masters?.notices?.notices);
  if (!hasMasters) {
    throw new Error("公開選手・パーツ・お知らせのマスターが不足しています。");
  }

  const hasSnapshots = Array.isArray(snapshots) && !!snapshots.length;
  if (!hasSnapshots) {
    throw new Error("公開対象の確定済み大会がありません。");
  }

  // 公開リビジョンに含める大会を開催日・大会IDの順に確定します。
  // 同一大会IDが複数ある場合は勝手に採用せず、入力側へ修正を求めます。
  const ordered = snapshots.map((snapshot) => {
    validateSnapshot(snapshot);
    return snapshot;
  }).sort((left, right) => {
    return right.tournament["held-on"].localeCompare(left.tournament["held-on"])
      || right.tournament["tournament-id"].localeCompare(left.tournament["tournament-id"]);
  });
  const seenIds = new Set();
  const files = {
    "/data/players.json": JSON.stringify(masters.players),
    "/data/parts.json": JSON.stringify(masters.parts),
    "/data/notices.json": JSON.stringify(masters.notices),
  };
  const indexEntries = [];

  for (const snapshot of ordered) {
    const tournament = snapshot.tournament;
    const tournamentId = tournament["tournament-id"];
    if (seenIds.has(tournamentId)) {
      throw new Error(`大会IDが重複しています: ${tournamentId}`);
    }
    seenIds.add(tournamentId);

    // 非公開情報は各大会ファイル内のprivate-dataだけに格納します。
    const asset = await buildTournamentAsset(snapshot, keyDocument);
    if (Object.hasOwn(files, asset.path)) {
      throw new Error(`大会JSONの保存パスが重複しています: ${asset.path}`);
    }
    files[asset.path] = JSON.stringify(asset.data);
    indexEntries.push(buildTournamentIndexEntry(tournament, asset.path));
  }

  // 全体レートと統計は大会の開催日ではなく、同じ公開リビジョンの計算結果を使います。
  const hasRevision = Number.isSafeInteger(publication?.revision) && publication.revision >= 1;
  const hasGeneratedAt = typeof publication?.["generated-at"] === "string"
    && Number.isFinite(Date.parse(publication["generated-at"]));
  if (!hasRevision || !hasGeneratedAt) {
    throw new Error("全体の公開リビジョン・生成日時が不足しています。");
  }

  // 既存のスキーマ検証を利用し、全体計算結果の構造も確認します。
  validateSnapshot({
    ...ordered[0],
    "rating-state": publication["rating-state"],
    statistics: publication.statistics,
  });

  files["/data/rating-state.json"] = JSON.stringify(publication["rating-state"]);
  files["/data/statistics.json"] = JSON.stringify(publication.statistics);
  files["/data/tournaments/index.json"] = JSON.stringify({
    version: 2,
    "publish-revision": publication.revision,
    "generated-at": publication["generated-at"],
    tournaments: indexEntries,
  });
  return files;
}

/**
 * 既存の単体大会プレビューテスト向けAPIも維持します。
 * データ構築の実装は複数大会用に一本化しています。
 */
export async function buildPreviewPublicFiles(snapshot, keyDocument, masters) {
  return buildPreviewPublicCatalog([snapshot], keyDocument, masters, {
    revision: 1,
    "generated-at": snapshot.tournament["updated-at"] ?? snapshot.tournament["finalized-at"],
    "rating-state": snapshot["rating-state"],
    statistics: snapshot.statistics,
  });
}
