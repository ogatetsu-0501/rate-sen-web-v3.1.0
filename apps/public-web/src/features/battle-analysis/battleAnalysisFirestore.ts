import { doc, getDoc } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import type { PrivateDataKeyDocument } from "@shared/types";

const PRIVATE_KEY_DOCUMENT = "private-data";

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
