import { addDoc, collection, doc, getDoc, getDocs } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import type { PrivateDataKeyDocument } from "@shared/types";
import { isValidAnalysisBatch } from "./battleAnalysis";
import type { BattleAnalysisBatch } from "./types";

const BATCH_COLLECTION = "battle-analysis-batches";
const PRIVATE_KEY_DOCUMENT = "private-data";

export async function saveFirestoreAnalysisBatch(batch: BattleAnalysisBatch): Promise<BattleAnalysisBatch> {
  const { database } = getFirebaseClients();
  const saved = await addDoc(collection(database, BATCH_COLLECTION), batch);
  return { ...batch, "batch-id": saved.id };
}

/** 旧Firebase版と新静的配信で同じ鍵文書を使用します。 */
export async function loadAnalysisKeyDocument(): Promise<PrivateDataKeyDocument> {
  const keySnapshot = await (async () => {
    const { database } = getFirebaseClients();
    return getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT));
  })().catch(() => {
    throw new Error("詳細対戦分析の復号鍵を取得できません。再読み込みしてください。");
  });
  if (!keySnapshot.exists()) throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
  return keySnapshot.data() as PrivateDataKeyDocument;
}

/** JSON未公開の投稿を含め、Firestoreから現在の保留データを取得します。 */
export async function loadPendingFirestoreAnalysisBatches(): Promise<BattleAnalysisBatch[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, BATCH_COLLECTION));
  return snapshot.docs
    .map((item): unknown => ({ ...item.data(), "batch-id": item.id }))
    .filter(isValidAnalysisBatch);
}
