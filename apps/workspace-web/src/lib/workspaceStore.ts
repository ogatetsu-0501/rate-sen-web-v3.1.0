import type { WorkspaceData, WorkspaceDraftSnapshot } from "@workspace/types/workspaceType";

const DATABASE_NAME = "rate-sen-workspace-v3.5";
const DATABASE_VERSION = 1;
const STORE_NAME = "workspace-state";
const LEGACY_KEY = "current";

/** 最新の保存形式です。revisionは異なるタブ間の更新衝突を検出するために使用します。 */
interface StoredWorkspaceDraft {
  data: WorkspaceData;
  revision: string;
}

/** 以前の保存形式はWorkspaceDataをそのままIndexedDBに保存していました。 */
type PersistedWorkspace = StoredWorkspaceDraft | Partial<WorkspaceData>;

/** 他のタブでデータが更新された場合は、古い下書きによる上書きを禁止します。 */
export class WorkspaceDraftConflictError extends Error {
  constructor() {
    super("この端末の別タブで下書きが更新されました。上書きを防ぐため保存を停止しました。別タブの編集内容を確認してから再読み込みしてください。");
    this.name = "WorkspaceDraftConflictError";
  }
}

/** 同じ端末でもアカウントごとに下書きを分離します。 */
function draftKey(accountUid: string): string {
  if (!accountUid) {
    throw new Error("管理者アカウントを確認できません。");
  }
  return `workspace:${accountUid}`;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.addEventListener("upgradeneeded", () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    });
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error ?? new Error("端末内データベースを開けませんでした。")));
  });
}

/** 古いWorkspaceDataでも読み込めるようにし、破損した値は書き戻しません。 */
function normalizeStoredWorkspace(stored: Partial<WorkspaceData>): WorkspaceData {
  const hasValidNotices = stored.notices === undefined || Array.isArray(stored.notices);
  const hasInvalidCollections = !Array.isArray(stored.players)
    || !Array.isArray(stored.tournaments)
    || !hasValidNotices;
  if (hasInvalidCollections) {
    throw new Error("端末内の大会下書きが破損しています。保存値は変更していません。");
  }
  return {
    players: stored.players as WorkspaceData["players"],
    tournaments: stored.tournaments as WorkspaceData["tournaments"],
    notices: stored.notices ?? [],
    "rating-state": stored["rating-state"] ?? null,
  };
}

/**
 * 新旧いずれの保存形式からも、データと改訂番号を取得します。
 * 旧形式のrevisionは空文字とし、初回保存時に新形式へ移行します。
 */
export function readWorkspaceSnapshot(
  stored: PersistedWorkspace | undefined,
): WorkspaceDraftSnapshot {
  if (!stored) {
    return { data: null, revision: "" };
  }
  if ("data" in stored && "revision" in stored) {
    const isValidRevision = typeof stored.revision === "string" && !!stored.revision;
    if (!isValidRevision) {
      throw new Error("端末内の下書き改訂番号が不正です。");
    }
    return {
      data: normalizeStoredWorkspace(stored.data),
      revision: stored.revision,
    };
  }
  return {
    data: normalizeStoredWorkspace(stored),
    revision: "",
  };
}

/** 保存対象が読み込み時と同じ版か判定し、別タブの変更を上書きしません。 */
export function assertWorkspaceRevision(
  expectedRevision: string,
  stored: PersistedWorkspace | undefined,
): void {
  const actualRevision = readWorkspaceSnapshot(stored).revision;
  if (actualRevision !== expectedRevision) {
    throw new WorkspaceDraftConflictError();
  }
}

/**
 * 管理者の端末内下書きを復元します。
 * 旧共通キーはスーパー管理者だけが一度移行し、元の共通キーを削除します。
 */
export async function loadWorkspaceDraft(
  accountUid: string,
  canMigrateLegacy = false,
): Promise<WorkspaceDraftSnapshot> {
  const database = await openDatabase();
  try {
    return await new Promise<WorkspaceDraftSnapshot>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, canMigrateLegacy ? "readwrite" : "readonly");
      const store = transaction.objectStore(STORE_NAME);
      let loaded: WorkspaceDraftSnapshot = { data: null, revision: "" };

      transaction.addEventListener("complete", () => resolve(loaded));
      transaction.addEventListener("error", () => {
        reject(transaction.error ?? new Error("端末内データを読み込めませんでした。"));
      });
      transaction.addEventListener("abort", () => {
        reject(transaction.error ?? new Error("端末内データの復元が中断されました。"));
      });

      const request = store.get(draftKey(accountUid));
      request.addEventListener("success", () => {
        try {
          loaded = readWorkspaceSnapshot(request.result as PersistedWorkspace | undefined);
          if (loaded.data || !canMigrateLegacy) {
            return;
          }

          const legacyRequest = store.get(LEGACY_KEY);
          legacyRequest.addEventListener("success", () => {
            try {
              const legacy = readWorkspaceSnapshot(legacyRequest.result as PersistedWorkspace | undefined);
              if (!legacy.data) {
                return;
              }
              // 移行と旧キー削除を同じトランザクションで行います。
              loaded = { data: legacy.data, revision: crypto.randomUUID() };
              store.put({ data: loaded.data, revision: loaded.revision }, draftKey(accountUid));
              store.delete(LEGACY_KEY);
            } catch (caughtError) {
              transaction.abort();
              reject(caughtError);
            }
          });
        } catch (caughtError) {
          transaction.abort();
          reject(caughtError);
        }
      });
      request.addEventListener("error", () => {
        reject(request.error ?? new Error("端末内データを読み込めませんでした。"));
      });
    });
  } finally {
    database.close();
  }
}

/**
 * IndexedDBの同一トランザクション内で既存の改訂番号を比較してから保存します。
 * 複数タブが同時に保存しても、先に保存したタブの内容は上書きされません。
 */
export async function saveWorkspaceDraft(
  accountUid: string,
  data: WorkspaceData,
  expectedRevision: string,
): Promise<string> {
  const database = await openDatabase();
  try {
    return await new Promise<string>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const nextRevision = crypto.randomUUID();

      transaction.addEventListener("complete", () => resolve(nextRevision));
      transaction.addEventListener("error", () => {
        reject(transaction.error ?? new Error("端末内データを保存できませんでした。"));
      });
      transaction.addEventListener("abort", () => {
        reject(transaction.error ?? new Error("端末内データの保存が中断されました。"));
      });

      const request = store.get(draftKey(accountUid));
      request.addEventListener("success", () => {
        try {
          assertWorkspaceRevision(expectedRevision, request.result as PersistedWorkspace | undefined);
          store.put({
            data: structuredClone(data),
            revision: nextRevision,
          } satisfies StoredWorkspaceDraft, draftKey(accountUid));
        } catch (caughtError) {
          transaction.abort();
          reject(caughtError);
        }
      });
    });
  } finally {
    database.close();
  }
}
