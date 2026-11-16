import { doc, getDoc, setDoc } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import { decryptJson } from "@shared/crypto";
import type { PrivateDataKeyDocument } from "@shared/types";
import type {
  BattleAnalysisBatch,
  BattleAnalysisLoadResult,
  PublishedBattleAnalysisArchive,
} from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";
import {
  loadBattleAnalysisLocalSubmissions,
  markBattleAnalysisLocalSubmissionUploaded,
  readBattleAnalysisArchiveCache,
  removePublishedBattleAnalysisLocalSubmissions,
  saveBattleAnalysisArchiveCache,
  saveBattleAnalysisLocalSubmission,
} from "./battleAnalysisCache";

const BATCH_COLLECTION = "battle-analysis-batches";
const ARCHIVE_PATH = "/data/battle-analysis/batches.json";
const PRIVATE_KEY_DOCUMENT = "private-data";
const ARCHIVE_CACHE_TTL_MS = 10 * 60 * 1000;

/** 復号鍵はログインセッション中のメモリに限って保持し、IndexedDBへ保存しません。 */
let keyOwnerId = "";
let keyDocumentPromise: Promise<PrivateDataKeyDocument> | undefined;

/** ユーザーが切り替わるとメモリ内の復号鍵を破棄します。 */
export function clearBattleAnalysisKeyCache(): void {
  keyOwnerId = "";
  keyDocumentPromise = undefined;
}

function archiveUrl(): string {
  const baseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_DATA_BASE_URL ?? "").replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error("詳細対戦分析JSONの配信先が設定されていません。");
  }
  return `${baseUrl}${ARCHIVE_PATH}`;
}

/** 1ユーザーについて復号鍵の読み取りを共有し、画面更新ごとのFirestoreアクセスを減らします。 */
function loadKeyDocument(ownerId: string): Promise<PrivateDataKeyDocument> {
  if (keyOwnerId !== ownerId) {
    clearBattleAnalysisKeyCache();
    keyOwnerId = ownerId;
  }
  if (keyDocumentPromise) {
    return keyDocumentPromise;
  }
  const { database } = getFirebaseClients();
  const request = getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT)).then((snapshot) => {
    if (!snapshot.exists()) {
      throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
    }
    return snapshot.data() as PrivateDataKeyDocument;
  }).catch((error: unknown) => {
    if (keyDocumentPromise === request) {
      keyDocumentPromise = undefined;
    }
    throw error;
  });
  keyDocumentPromise = request;
  return request;
}

/** ブラウザに永続化された暗号化JSONを、ログイン中だけ復号します。 */
async function decryptArchive(
  archive: PublishedBattleAnalysisArchive,
  ownerId: string,
): Promise<BattleAnalysisBatch[]> {
  const document = await loadKeyDocument(ownerId);
  const keyId = archive["private-data"]["key-id"];
  const key = document.keys[keyId];
  if (!key) {
    throw new Error("詳細対戦分析の復号鍵を取得できません。");
  }
  const decrypted = await decryptJson<{ batches: BattleAnalysisBatch[] }>(archive["private-data"], key);
  if (!Array.isArray(decrypted.batches) || !decrypted.batches.every(isValidAnalysisBatch)) {
    throw new Error("詳細対戦分析JSONの形式が正しくありません。");
  }
  return decrypted.batches;
}

/** 未公開データは送信済みのものだけ一覧と集計に反映し、未送信は再送用に保管します。 */
function mergeBatches(
  publishedBatches: BattleAnalysisBatch[],
  localBatches: BattleAnalysisBatch[],
): BattleAnalysisBatch[] {
  const batchesById = new Map<string, BattleAnalysisBatch>();
  for (const batch of publishedBatches) {
    const batchId = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    batchesById.set(batchId, batch);
  }
  for (const batch of localBatches) {
    const batchId = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    if (!batchesById.has(batchId)) {
      batchesById.set(batchId, batch);
    }
  }
  return Array.from(batchesById.values());
}

/** Firestoreへの送信前に同じ投稿IDで端末内へ保存し、通信再試行で二重投稿させません。 */
export async function submitBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<BattleAnalysisBatch> {
  const batchId = batch["batch-id"] ?? crypto.randomUUID();
  const identifiedBatch: BattleAnalysisBatch = { ...batch, "batch-id": batchId };
  await saveBattleAnalysisLocalSubmission(identifiedBatch, false);
  await uploadBattleAnalysisBatch(identifiedBatch);
  return identifiedBatch;
}

/** JSONに公開されるまではFirestoreへ同じIDで再送します（内容の更新は禁止）。 */
async function uploadBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<void> {
  const { database } = getFirebaseClients();
  const batchId = batch["batch-id"];
  if (!batchId) {
    throw new Error("投稿IDが指定されていません。");
  }
  // batch-idはFirestoreの文書IDなので、文書データへは含めません。
  const { "batch-id": _batchId, ...documentData } = batch;
  await setDoc(doc(database, BATCH_COLLECTION, batchId), documentData);
  await markBattleAnalysisLocalSubmissionUploaded(batch);
}

/** 通信失敗の投稿は、端末内に保管した同一IDのまま再送します。 */
export async function retryBattleAnalysisLocalSubmissions(ownerId: string): Promise<BattleAnalysisBatch[]> {
  const submissions = await loadBattleAnalysisLocalSubmissions(ownerId);
  const uploaded: BattleAnalysisBatch[] = [];
  for (const submission of submissions) {
    if (submission["is-uploaded"]) {
      continue;
    }
    await uploadBattleAnalysisBatch(submission.batch);
    uploaded.push(submission.batch);
  }
  return uploaded;
}

/** 未送信の件数を画面に通知します。 */
export async function countUnsentBattleAnalysisSubmissions(ownerId: string): Promise<number> {
  const submissions = await loadBattleAnalysisLocalSubmissions(ownerId);
  return submissions.filter((submission) => !submission["is-uploaded"]).length;
}

/** ローカルにある公開待ちデータとキャッシュを統合して素早く表示します。 */
async function readCachedSnapshot(
  ownerId: string,
): Promise<BattleAnalysisLoadResult> {
  const sourceUrl = archiveUrl();
  const [cached, submissions] = await Promise.all([
    readBattleAnalysisArchiveCache(sourceUrl),
    loadBattleAnalysisLocalSubmissions(ownerId),
  ]);
  const published = cached ? await decryptArchive(cached.archive, ownerId) : [];
  const pending = submissions.filter((submission) => submission["is-uploaded"])
    .map((submission) => submission.batch);
  const publishedIds = new Set(published.map((batch) => batch["batch-id"]).filter((id): id is string => !!id));
  if (publishedIds.size) {
    await removePublishedBattleAnalysisLocalSubmissions(ownerId, publishedIds);
  }
  const cachedAt = cached?.["cached-at"] ?? null;
  const isFresh = cachedAt !== null && Date.now() - cachedAt < ARCHIVE_CACHE_TTL_MS;
  return {
    batches: mergeBatches(published, pending),
    "cached-at": cachedAt,
    "is-fresh": isFresh,
  };
}

export async function readCachedBattleAnalysisBatches(): Promise<BattleAnalysisLoadResult> {
  const ownerId = getFirebaseClients().auth.currentUser?.uid;
  if (!ownerId) {
    clearBattleAnalysisKeyCache();
    throw new Error("詳細対戦分析を閲覧するにはログインしてください。");
  }
  return readCachedSnapshot(ownerId);
}

/**
 * キャッシュが10分以内なら通信せず、それ以外はR2の最新JSONを取得します。
 * 更新失敗時も既存のキャッシュを表示し、失敗理由を画面に返します。
 */
export async function loadBattleAnalysisBatches(
  forceRefresh = false,
): Promise<BattleAnalysisLoadResult> {
  const ownerId = getFirebaseClients().auth.currentUser?.uid;
  if (!ownerId) {
    clearBattleAnalysisKeyCache();
    throw new Error("詳細対戦分析を閲覧するにはログインしてください。");
  }
  let cached: BattleAnalysisLoadResult | undefined;
  try {
    cached = await readCachedSnapshot(ownerId);
  } catch {
    // キャッシュが破損・旧形式の場合も最新JSONの取得を試みます。
  }
  if (!forceRefresh && cached?.["is-fresh"]) {
    return cached;
  }

  try {
    const response = await fetch(archiveUrl(), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`詳細対戦分析JSONを取得できませんでした (${response.status})。`);
    }
    const archive = await response.json() as PublishedBattleAnalysisArchive;
    if (archive.version !== 1 || !archive["private-data"]) {
      throw new Error("詳細対戦分析JSONの形式が正しくありません。");
    }
    // 破損したJSONはキャッシュへ書き込まないように先に復号・検証します。
    await decryptArchive(archive, ownerId);
    await saveBattleAnalysisArchiveCache(archiveUrl(), archive, Date.now());
    return readCachedSnapshot(ownerId);
  } catch (error) {
    if (cached) {
      const message = error instanceof Error ? error.message : "JSONを更新できませんでした。";
      return { ...cached, "refresh-error": message };
    }
    throw error;
  }
}
