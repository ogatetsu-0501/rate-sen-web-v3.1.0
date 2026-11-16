import { addDoc, collection, doc, getDoc, getDocs } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import { decryptJson } from "@shared/crypto";
import type { EncryptedPayload, PrivateDataKeyDocument } from "@shared/types";
import type { BattleAnalysisBatch } from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";

const BATCH_COLLECTION = "battle-analysis-batches";
const ARCHIVE_PATH = "/data/battle-analysis/batches.json";
const PRIVATE_KEY_DOCUMENT = "private-data";

/** 公開JSONには復号可能なログインユーザー以外に対戦結果を見せない暗号ペイロードを保存します。 */
interface PublishedAnalysisArchive {
  version: 1;
  "private-data": EncryptedPayload;
}

/** 投稿は今までどおりFirestoreに追記し、公開処理が完了するまで残します。 */
export async function submitBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<void> {
  const { database } = getFirebaseClients();
  await addDoc(collection(database, BATCH_COLLECTION), batch);
}

/** 公開済みデータを静的JSONから読み、既存の大会用暗号鍵で復号します。 */
async function loadPublishedBatches(): Promise<BattleAnalysisBatch[]> {
  const baseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_DATA_BASE_URL\n    ?? import.meta.env.VITE_DATA_SITE_BASE_URL ?? "").replace(/\/$/, "");
  const response = await fetch(`${baseUrl}${ARCHIVE_PATH}`, { cache: "no-store" });
  if (response.status === 404) {
    // 初回のJSON公開前はFirestoreだけにデータがあります。
    return [];
  }
  if (!response.ok) {
    throw new Error(`詳細対戦分析のJSONを読み込めませんでした (${response.status})。`);
  }

  const archive = await response.json() as PublishedAnalysisArchive;
  const { database } = getFirebaseClients();
  const keySnapshot = await getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT));
  if (!keySnapshot.exists()) {
    throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
  }
  const keyDocument = keySnapshot.data() as PrivateDataKeyDocument;
  const keyId = archive["private-data"]["key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    throw new Error("詳細対戦分析の復号鍵を取得できません。");
  }
  const data = await decryptJson<{ batches: BattleAnalysisBatch[] }>(archive["private-data"], key);
  return data.batches.filter(isValidAnalysisBatch);
}

/** JSON未公開の投稿を含め、Firestoreから現在の保留データを取得します。 */
async function loadPendingBatches(): Promise<BattleAnalysisBatch[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, BATCH_COLLECTION));
  return snapshot.docs
    .map((item) => ({ ...item.data(), "batch-id": item.id }))
    .filter(isValidAnalysisBatch);
}

/**
 * 公開済みJSONと未公開Firestoreを統合します。
 * 公開直後など両方に同じIDが存在しても1回だけ集計します。
 */
export async function loadBattleAnalysisBatches(): Promise<BattleAnalysisBatch[]> {
  const [published, pending] = await Promise.allSettled([
    loadPublishedBatches(),
    loadPendingBatches(),
  ]);
  const isPublishedAvailable = published.status === "fulfilled";
  const isPendingAvailable = pending.status === "fulfilled";
  if (!isPublishedAvailable && !isPendingAvailable) {
    throw new Error("公開JSONとFirestoreの両方から対戦分析を取得できませんでした。");
  }
  const byId = new Map<string, BattleAnalysisBatch>();
  const publishedBatches = isPublishedAvailable ? published.value : [];
  const pendingBatches = isPendingAvailable ? pending.value : [];
  for (const batch of [...publishedBatches, ...pendingBatches]) {
    const id = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    byId.set(id, batch);
  }
  return Array.from(byId.values());
}
