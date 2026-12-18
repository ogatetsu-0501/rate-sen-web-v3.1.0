import { doc, getDoc } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import type { PrivateDataKeyDocument } from "@shared/types";

const PRIVATE_KEY_DOCUMENT = "private-data";

export async function loadAnalysisKeyDocument(): Promise<PrivateDataKeyDocument> {
  const { database } = getFirebaseClients();
  const keySnapshot = await getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT));
  if (!keySnapshot.exists()) throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
  return keySnapshot.data() as PrivateDataKeyDocument;
}
