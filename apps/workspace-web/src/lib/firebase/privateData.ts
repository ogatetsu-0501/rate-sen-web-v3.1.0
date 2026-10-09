import { doc, getDoc, writeBatch } from "firebase/firestore";
import { DEFAULT_PRIVATE_DATA_KEY_ID, PRIVATE_DATA_KEY_DOCUMENT_ID } from "@shared/constants";
import { generateAesKeyBase64 } from "@shared/crypto";
import { currentTimestamp } from "@shared/date";
import type { PrivateDataKeyDocument } from "@shared/types";
import { getWorkspaceFirebaseClients } from "./clients";

export async function ensurePrivateDataKeyDocument(): Promise<PrivateDataKeyDocument> {
  const { database } = getWorkspaceFirebaseClients();
  const keyRef = doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID);
  const snapshot = await getDoc(keyRef);
  if (snapshot.exists()) {
    return snapshot.data() as PrivateDataKeyDocument;
  }

  const value: PrivateDataKeyDocument = {
    "active-key-id": DEFAULT_PRIVATE_DATA_KEY_ID,
    keys: { [DEFAULT_PRIVATE_DATA_KEY_ID]: await generateAesKeyBase64() },
    "updated-at": currentTimestamp(),
  };
  const batch = writeBatch(database);
  batch.set(keyRef, value);
  await batch.commit();
  return value;
}
