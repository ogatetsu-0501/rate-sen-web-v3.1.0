import type { WorkspaceData } from "@workspace/types/workspaceType";

/** 端末ストレージが利用者向けに定義した固定の案内だけを区別します。 */
export class WorkspaceStorageError extends Error {}

const DATABASE_NAME = "rate-sen-workspace-v3.5";
const DATABASE_VERSION = 1;
const STORE_NAME = "workspace-state";
const LEGACY_KEY = "current";

/**
 * アカウント別に下書きを保存します。
 * 未公開データはアカウントごとに独立し、別の利用者へ自動的に引き継がせません。
 */
function draftKey(accountUid: string): string {
  if (!accountUid) {
    throw new WorkspaceStorageError("管理者アカウントを確認できません。");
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
    request.addEventListener("error", () => reject(request.error ?? new WorkspaceStorageError("端末内データベースを開けませんでした。")));
  });
}

/** 保存されている大会・選手が揃っているか検証し、旧型だけを補正します。 */
function normalizeStoredWorkspace(stored: Partial<WorkspaceData>): WorkspaceData {
  const hasValidNotices = stored.notices === undefined || Array.isArray(stored.notices);
  const hasInvalidCollections = !Array.isArray(stored.players)
    || !Array.isArray(stored.tournaments)
    || !hasValidNotices;
  if (hasInvalidCollections) {
    throw new Error("端末内の大会下書きが破損しています。保存値は変更していません。");
  }
  const revision = stored["cloudflare-preview-revision"];
  const isValidRevision = typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0;
  const history = stored["rating-replay-history"];
  if (history && (history.version !== 1 || !Array.isArray(history.checkpoints) || !Array.isArray(history.resets))) {
    throw new Error("保存済みレート計算履歴が破損しています。");
  }
  return {
    "rating-replay-history": history,
    ...(isValidRevision ? { "cloudflare-preview-revision": revision } : {}),
    players: stored.players as WorkspaceData["players"],
    tournaments: stored.tournaments as WorkspaceData["tournaments"],
    notices: stored.notices ?? [],
    "rating-state": stored["rating-state"] ?? null,
  };
}

/**
 * 大会運営の作業状態を管理者UIDごとのキーから読み込みます。
 * 旧共通キーは初回のスーパー管理者だけが、一つのトランザクション内で移動します。
 * 移動後は旧キーを削除し、次の管理者に未公開データが見えないようにします。
 */
export async function loadWorkspaceDraft(
  accountUid: string,
  canMigrateLegacy = false,
): Promise<WorkspaceData | null> {
  const database = await openDatabase();
  try {
    return await new Promise<WorkspaceData | null>((resolve, reject) => {
      const transaction = database.transaction(
        STORE_NAME,
        canMigrateLegacy ? "readwrite" : "readonly",
      );
      const store = transaction.objectStore(STORE_NAME);
      let loaded: WorkspaceData | null = null;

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
          const stored = request.result as Partial<WorkspaceData> | undefined;
          if (stored) {
            loaded = normalizeStoredWorkspace(stored);
            return;
          }
          if (!canMigrateLegacy) {
            return;
          }

          const legacyRequest = store.get(LEGACY_KEY);
          legacyRequest.addEventListener("success", () => {
            try {
              const legacy = legacyRequest.result as Partial<WorkspaceData> | undefined;
              if (!legacy) {
                return;
              }
              loaded = normalizeStoredWorkspace(legacy);
              // 新キーへの移動と旧キーの削除は同時コミットです。
              store.put(structuredClone(loaded), draftKey(accountUid));
              store.delete(LEGACY_KEY);
            } catch (error) {
              transaction.abort();
              reject(error);
            }
          });
        } catch (error) {
          transaction.abort();
          reject(error);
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

/** 選手の未反映編集・大会・試合・レート計算状態を端末内へ自動保存します。 */
export async function saveWorkspaceDraft(accountUid: string, data: WorkspaceData): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(structuredClone(data), draftKey(accountUid));
      transaction.addEventListener("complete", () => resolve());
      transaction.addEventListener("error", () => reject(transaction.error ?? new WorkspaceStorageError("端末内データを保存できませんでした。")));
      transaction.addEventListener("abort", () => reject(transaction.error ?? new WorkspaceStorageError("端末内データの保存が中断されました。")));
    });
  } finally {
    database.close();
  }
}
