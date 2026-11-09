import { addDoc, collection, getDocs } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import type { BattleAnalysisBatch } from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";

const BATCH_COLLECTION = "battle-analysis-batches";

/** 投稿は大会用コレクションへ書き込まず、専用コレクションへ追記するだけです。 */
export async function submitBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<void> {
  const { database } = getFirebaseClients();
  await addDoc(collection(database, BATCH_COLLECTION), batch);
}

/** 対戦分析の投稿だけを読み、異なる大会データは参照しません。 */
export async function loadBattleAnalysisBatches(): Promise<BattleAnalysisBatch[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, BATCH_COLLECTION));
  return snapshot.docs
    .map((item) => item.data())
    .filter(isValidAnalysisBatch);
}
