import type { WorkspaceData } from "@workspace/types/workspaceType";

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

/** 大会運営の作業状態をこのブラウザのIndexedDBから復元します。 */
export async function loadWorkspaceDraft(
  accountUid: string,
  canMigrateLegacy = false,
): Promise<WorkspaceData | null> {
  const database = await openDatabase();
  try {
    return await new Promise<WorkspaceData | null>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(draftKey(accountUid));
      request.addEventListener("success", () => {
        const stored = request.result as Partial<WorkspaceData> | undefined;
        if (!stored) {
          if (!canMigrateLegacy) {
            resolve(null);
            return;
          }
          // 従来のアカウント共通下書きはスーパー管理者だけが移行できます。
          const legacyRequest = store.get(LEGACY_KEY);
          legacyRequest.addEventListener("success", () => {
            const legacy = legacyRequest.result as Partial<WorkspaceData> | undefined;
            if (!legacy) {
              resolve(null);
              return;
            }
            const isValidLegacy = Array.isArray(legacy.players)
              && Array.isArray(legacy.tournaments)
              && (legacy.notices === undefined || Array.isArray(legacy.notices));
            if (!isValidLegacy) {
              reject(new Error("従来の端末下書きが破損しています。保存値は変更していません。"));
              return;
            }
            resolve({
              players: legacy.players as WorkspaceData["players"],
              tournaments: legacy.tournaments as WorkspaceData["tournaments"],
              notices: legacy.notices ?? [],
              "rating-state": legacy["rating-state"] ?? null,
            });
          });
          legacyRequest.addEventListener("error", () => {
            reject(legacyRequest.error ?? new Error("従来の端末下書きを読み込めませんでした。"));
          });
          return;
        }
        // 保存済みデータが存在する場合は、構造の破損を空データに変換しません。
        // 旧バージョンの下書きにnoticesがない場合のみ空配列へ移行します。
        // 明示的なnullや不正な型は、データ破損として扱います。
        const hasValidNotices = stored.notices === undefined || Array.isArray(stored.notices);
        const hasInvalidCollections = !Array.isArray(stored.players)
          || !Array.isArray(stored.tournaments)
          || !hasValidNotices;
        if (hasInvalidCollections) {
          reject(new Error("端末内の大会下書きが破損しています。保存値は変更していません。"));
          return;
        }
        resolve({
          // 上の形式チェック後は配列であることが確定しています。
          players: stored.players as WorkspaceData["players"],
          tournaments: stored.tournaments as WorkspaceData["tournaments"],
          notices: stored.notices ?? [],
          "rating-state": stored["rating-state"] ?? null,
        });
      });
      request.addEventListener("error", () => reject(request.error ?? new Error("端末内データを読み込めませんでした。")));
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
      transaction.addEventListener("error", () => reject(transaction.error ?? new Error("端末内データを保存できませんでした。")));
      transaction.addEventListener("abort", () => reject(transaction.error ?? new Error("端末内データの保存が中断されました。")));
    });
  } finally {
    database.close();
  }
}
