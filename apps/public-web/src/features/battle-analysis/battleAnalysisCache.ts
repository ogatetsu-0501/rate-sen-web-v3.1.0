import type {
  BattleAnalysisArchiveCache,
  BattleAnalysisBatch,
  BattleAnalysisLocalSubmission,
  PublishedBattleAnalysisArchive,
} from "./types";

const DATABASE_NAME = "beyrate-battle-analysis-v1";
const DATABASE_VERSION = 1;
const ARCHIVE_STORE = "archives";
const SUBMISSION_STORE = "submissions";

/** IndexedDBはページを再読み込みしても消えないため、暗号化した公開JSONの保管に使用します。 */
interface StoredSubmission extends BattleAnalysisLocalSubmission {
  key: string;
  "owner-id": string;
}

let databasePromise: Promise<IDBDatabase> | undefined;

/** データベースを初回のみ開き、暗号化JSONと公開待ち投稿を別の領域に保存します。 */
function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) {
    return databasePromise;
  }
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!("indexedDB" in globalThis)) {
      reject(new Error("このブラウザは端末内データの保存に対応していません。"));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ARCHIVE_STORE)) {
        database.createObjectStore(ARCHIVE_STORE, { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains(SUBMISSION_STORE)) {
        database.createObjectStore(SUBMISSION_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error("端末内データベースを開けませんでした。"));
    request.onblocked = () => reject(new Error("別タブがデータベースを使用中です。"));
  }).catch((error: unknown) => {
    // 権限変更や一時的なエラーの後は再試行できるようにします。
    databasePromise = undefined;
    throw error;
  });
  return databasePromise;
}

/** IndexedDBの非同期読み取りをPromiseで扱います。 */
async function getRecord<T>(storeName: string, key: string): Promise<T | undefined> {
  const database = await openDatabase();
  return new Promise<T | undefined>((resolve, reject) => {
    const request = database.transaction(storeName, "readonly").objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error("端末内データを読めませんでした。"));
  });
}

/** 書き込み完了まで待ち、送信直前のデータを確実に残します。 */
async function putRecord(storeName: string, value: unknown): Promise<void> {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(value);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("端末内に保存できませんでした。"));
    transaction.onabort = () => reject(transaction.error ?? new Error("端末内への保存が中断されました。"));
  });
}

/** 公開済みJSONのキャッシュはアクセス先URLごとに分離します。 */
export async function readBattleAnalysisArchiveCache(
  sourceUrl: string,
): Promise<BattleAnalysisArchiveCache | undefined> {
  const cached = await getRecord<BattleAnalysisArchiveCache>(ARCHIVE_STORE, sourceUrl);
  const isValidCache = !!cached
    && cached["source-url"] === sourceUrl
    && Number.isFinite(cached["cached-at"])
    && cached.archive?.version === 1
    && !!cached.archive["private-data"];
  return isValidCache ? cached : undefined;
}

/** 復号前のJSONだけを保存し、復号したイベントや秘密鍵は永続化しません。 */
export async function saveBattleAnalysisArchiveCache(
  sourceUrl: string,
  archive: PublishedBattleAnalysisArchive,
  cachedAt: number,
): Promise<void> {
  await putRecord(ARCHIVE_STORE, {
    key: sourceUrl,
    "source-url": sourceUrl,
    "cached-at": cachedAt,
    archive,
  } satisfies BattleAnalysisArchiveCache);
}

/** ログインユーザーの投稿だけを端末内から取り出します。 */
export async function loadBattleAnalysisLocalSubmissions(
  ownerId: string,
): Promise<BattleAnalysisLocalSubmission[]> {
  const database = await openDatabase();
  return new Promise<BattleAnalysisLocalSubmission[]>((resolve, reject) => {
    const request = database.transaction(SUBMISSION_STORE, "readonly")
      .objectStore(SUBMISSION_STORE).getAll();
    request.onsuccess = () => {
      const records = (request.result as StoredSubmission[])
        .filter((item) => item["owner-id"] === ownerId);
      resolve(records.map((item) => ({
        "batch-id": item["batch-id"],
        batch: item.batch,
        "is-uploaded": item["is-uploaded"],
      })));
    };
    request.onerror = () => reject(request.error ?? new Error("端末内の投稿を読み込めませんでした。"));
  });
}

/** 送信前に一意なIDと投稿全体を端末内へ保存します。 */
export async function saveBattleAnalysisLocalSubmission(
  batch: BattleAnalysisBatch,
  isUploaded: boolean,
): Promise<void> {
  const batchId = batch["batch-id"];
  if (!batchId) {
    throw new Error("投稿IDが指定されていません。");
  }
  await putRecord(SUBMISSION_STORE, {
    key: `${batch["owner-id"]}:${batchId}`,
    "owner-id": batch["owner-id"],
    "batch-id": batchId,
    batch,
    "is-uploaded": isUploaded,
  } satisfies StoredSubmission);
}

/** Firestore送信に成功した投稿だけ公開待ちへ進めます。 */
export async function markBattleAnalysisLocalSubmissionUploaded(batch: BattleAnalysisBatch): Promise<void> {
  await saveBattleAnalysisLocalSubmission(batch, true);
}

/** R2のJSONへ反映済みと確認した投稿だけ端末内から整理します。 */
export async function removePublishedBattleAnalysisLocalSubmissions(
  ownerId: string,
  batchIds: ReadonlySet<string>,
): Promise<void> {
  if (!batchIds.size) {
    return;
  }
  const database = await openDatabase();
  const records = await loadBattleAnalysisLocalSubmissions(ownerId);
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(SUBMISSION_STORE, "readwrite");
    const store = transaction.objectStore(SUBMISSION_STORE);
    for (const record of records) {
      if (record["is-uploaded"] && batchIds.has(record["batch-id"])) {
        store.delete(`${ownerId}:${record["batch-id"]}`);
      }
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("公開済み投稿の整理に失敗しました。"));
    transaction.onabort = () => reject(transaction.error ?? new Error("公開済み投稿の整理が中断されました。"));
  });
}
