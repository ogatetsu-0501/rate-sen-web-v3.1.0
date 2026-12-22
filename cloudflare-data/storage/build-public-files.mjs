import { PublicWorkerError } from "../publication/publication-errors.mjs";
import { validateSnapshot, validateTournamentSnapshot } from "../tournaments/validate.mjs";
import { buildTournamentAsset as createTournamentAsset, buildTournamentIndexEntry, assembleTournamentAsset, buildPrivateData, buildStaticPrivateData } from "../../packages/shared/src/tournament-asset.mjs";

export { buildTournamentIndexEntry };

/** サーバー側では保存形式を確認し、ブラウザと同じ共通処理で公開JSONを作ります。 */
export async function buildTournamentAsset(snapshot, keyDocument) {
  validateTournamentSnapshot(snapshot);
  return createTournamentAsset(snapshot, keyDocument);
}


/** JSONのキー順によらず比較します。数値の再計算や補正はしません。 */
function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (!!value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalJson(value[key])]));
  }
  return value;
}

function sameJson(left, right) {
  return JSON.stringify(canonicalJson(left)) === JSON.stringify(canonicalJson(right));
}

/**
 * ブラウザで生成された大会ファイルを、確定対象の原本と対応付けます。
 * 公開フィールドの追加・改変と、別大会の暗号文の流用を防止します。
 * レーティングや統計の計算結果そのものは検証・再計算しません。
 */
export async function acceptPreparedTournamentAsset(snapshot, keyDocument, text, { staticFormat = false } = {}) {
  validateTournamentSnapshot(snapshot);
  const isValidText = typeof text === "string" && !!text.length
    && new TextEncoder().encode(text).byteLength <= 25 * 1024 * 1024;
  if (!isValidText) throw new PublicWorkerError("公開大会JSONの形式が不正です。");

  const supplied = JSON.parse(text);
  const encrypted = supplied?.["private-data"];
  const keyId = keyDocument?.["active-key-id"];
  const encodedKey = keyDocument?.keys?.[keyId];
  const hasEnvelope = !!keyId && !!encodedKey && encrypted?.["key-id"] === keyId
    && typeof encrypted.iv === "string" && typeof encrypted.ciphertext === "string";
  if (!hasEnvelope) throw new PublicWorkerError("公開大会JSONの暗号化形式が不正です。");

  // 暗号化領域に追加された平文フィールドも許可しません。
  const envelope = { "key-id": keyId, iv: encrypted.iv, ciphertext: encrypted.ciphertext };
  const expected = assembleTournamentAsset(snapshot, envelope);
  if (!sameJson(supplied, expected.data)) throw new PublicWorkerError("公開大会JSONの公開項目が一致しません。");

  // AES-GCMで認証し、管理者権限情報や試合結果が確定対象原本と対応することを確認します。
  // 計算済みレートの数学的妥当性を検証する処理ではありません。
  const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  const rawKey = decode(encodedKey);
  const iv = decode(encrypted.iv);
  const ciphertext = decode(encrypted.ciphertext);
  if (rawKey.length !== 32 || iv.length !== 12 || ciphertext.length < 16) {
    throw new PublicWorkerError("公開大会JSONの暗号化形式が不正です。");
  }
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  const decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
  const expectedPrivateData = staticFormat ? buildStaticPrivateData(snapshot) : buildPrivateData(snapshot);
  if (!sameJson(decoded, expectedPrivateData)) {
    throw new PublicWorkerError("公開大会JSONの非公開項目が一致しません。");
  }

  // 元の文字列を保持することで、ブラウザで計算済みのハッシュと一致させます。
  return { path: expected.path, data: supplied, text };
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
    throw new PublicWorkerError("公開選手・パーツ・お知らせのマスターが不足しています。");
  }

  const hasSnapshots = Array.isArray(snapshots) && !!snapshots.length;
  if (!hasSnapshots) {
    throw new PublicWorkerError("公開対象の確定済み大会がありません。");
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
    throw new PublicWorkerError("全体の公開リビジョン・生成日時が不足しています。");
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
