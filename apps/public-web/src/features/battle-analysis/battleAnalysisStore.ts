import { addDoc, collection, doc, getDoc, getDocs } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import { decryptJson } from "@shared/crypto";
import type { EncryptedPayload, PrivateDataKeyDocument } from "@shared/types";
import type { BattleAnalysisBatch } from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";
import { parseBattleAnalysisV2Archive } from "./battleAnalysisArchive";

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

/**
 * v2用URLが指定されたときだけ投稿別暗号化データへ切り替えます。
 * v2が404・破損なら黙ってFirestoreへ戻さずエラーにします。
 */
async function loadPublishedBatches(): Promise<BattleAnalysisBatch[]> {
  const v2BaseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_V2_BASE_URL ?? "").replace(/\/$/, "");
  const legacyBaseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_DATA_BASE_URL ?? "").replace(/\/$/, "");
  const isV2 = !!v2BaseUrl;
  const baseUrl = v2BaseUrl || legacyBaseUrl;
  if (!baseUrl) {
    return [];
  }

  const archivePath = isV2
    ? "/data/battle-analysis/batches.v2.json"
    : ARCHIVE_PATH;
  const response = await fetch(baseUrl + archivePath, { cache: "no-store" });
  if (response.status === 404 && !isV2) {
    return [];
  }
  if (!response.ok) {
    throw new Error("詳細対戦分析JSONの読込に失敗しました (HTTP " + response.status + ")。");
  }

  const archive: unknown = await response.json();
  const { database } = getFirebaseClients();
  const keySnapshot = await getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT));
  if (!keySnapshot.exists()) {
    throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
  }
  const keyDocument = keySnapshot.data() as PrivateDataKeyDocument;

  if (isV2) {
    // 暗号文を投稿ごとに復号し、原本IDと作成日時も確認します。
    const entries = parseBattleAnalysisV2Archive(archive);
    const result: BattleAnalysisBatch[] = [];
    for (const entry of entries) {
      const secret = keyDocument.keys[entry["private-data"]["key-id"]];
      if (!secret) {
        throw new Error("詳細対戦分析v2の復号鍵を取得できません。");
      }
      const batch: unknown = await decryptJson(entry["private-data"], secret);
      const isValid = isValidAnalysisBatch(batch)
        && batch["batch-id"] === entry["batch-id"]
        && batch["created-at"] === entry["created-at"];
      if (!isValid) {
        throw new Error("詳細対戦分析v2の投稿ID・日時・データ形式が一致しません。");
      }
      result.push(batch);
    }
    return result;
  }

  // 旧形式は移行期間中も維持します。
  const oldArchive = archive as PublishedAnalysisArchive;
  const payload = oldArchive?.["private-data"];
  const secret = payload ? keyDocument.keys[payload["key-id"]] : "";
  if (oldArchive?.version !== 1 || !secret) {
    throw new Error("詳細対戦分析v1のアーカイブ形式または復号鍵が不正です。");
  }
  const data = await decryptJson<{ batches: BattleAnalysisBatch[] }>(payload, secret);
  if (!Array.isArray(data?.batches)) {
    throw new Error("詳細対戦分析v1の投稿配列が不正です。");
  }
  return data.batches.filter(isValidAnalysisBatch);
}

/** JSON未公開の投稿を含め、Firestoreから現在の保留データを取得します。 */
async function loadPendingBatches(): Promise<BattleAnalysisBatch[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, BATCH_COLLECTION));
  return snapshot.docs
    .map((item): unknown => ({ ...item.data(), "batch-id": item.id }))
    .filter(isValidAnalysisBatch);
}

/**
 * 公開済みJSONと未公開Firestoreを統合します。
 * 公開直後など両方に同じIDが存在しても1回だけ集計します。
 */
export async function loadBattleAnalysisBatches(): Promise<BattleAnalysisBatch[]> {
  // 読込失敗を「履歴なし」と誤表示しないため、必ず両方の取得を検証します。
  const [publishedBatches, pendingBatches] = await Promise.all([
    loadPublishedBatches(),
    loadPendingBatches(),
  ]);
  const byId = new Map<string, BattleAnalysisBatch>();
  for (const batch of [...publishedBatches, ...pendingBatches]) {
    const id = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    byId.set(id, batch);
  }
  return Array.from(byId.values());
}
