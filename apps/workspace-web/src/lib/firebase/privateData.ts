import { doc, getDoc, writeBatch } from "firebase/firestore";
import { DEFAULT_PRIVATE_DATA_KEY_ID, PRIVATE_DATA_KEY_DOCUMENT_ID } from "@shared/constants";
import { generateAesKeyBase64 } from "@shared/crypto";
import { currentTimestamp } from "@shared/date";
import type { PrivateDataKeyDocument } from "@shared/types";
import { getWorkspaceFirebaseClients } from "./clients";

/** 既存鍵を取得します。読取専用プレビューから呼んでも新規生成しません。 */
async function readPrivateDataKeyDocument(): Promise<PrivateDataKeyDocument | null> {
  const { database } = getWorkspaceFirebaseClients();
  const snapshot = await getDoc(doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID));
  return snapshot.exists() ? snapshot.data() as PrivateDataKeyDocument : null;
}

export async function loadPrivateDataKeyDocument(): Promise<PrivateDataKeyDocument> {
  const existing = await readPrivateDataKeyDocument();
  if (!existing) throw new Error("既存の復号鍵がありません。正式環境を確認してください。");
  return existing;
}

/** 正式運用の初期設定だけは従来どおり鍵を生成できます。 */
export async function ensurePrivateDataKeyDocument(): Promise<PrivateDataKeyDocument> {
  const existing = await readPrivateDataKeyDocument();
  if (existing) return existing;

  const { database } = getWorkspaceFirebaseClients();
  const keyRef = doc(database, "private-config", PRIVATE_DATA_KEY_DOCUMENT_ID);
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
