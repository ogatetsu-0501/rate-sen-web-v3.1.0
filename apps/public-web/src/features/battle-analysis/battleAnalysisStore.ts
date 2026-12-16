import { fetchAuthenticatedJson } from "@shared/authenticatedJsonFetch";
import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import { getPublicFirebaseCore } from "@public/lib/firebase/coreClients";
import { withPublicReadDeadline } from "@public/lib/publicReadDeadline";
import { decryptJson } from "@shared/crypto";
import type { EncryptedPayload } from "@shared/types";
import type { BattleAnalysisBatch } from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";

const ARCHIVE_PATH = "/data/battle-analysis/batches.json";

/** 公開JSONには復号可能なログインユーザー以外に対戦結果を見せない暗号ペイロードを保存します。 */
interface PublishedAnalysisArchive {
  version: 1;
  "private-data": EncryptedPayload;
}

// Cloudflare版だけ明示設定し、Firebase版の既存投稿経路を変更しません。
const CLOUDFLARE_API = (import.meta.env.VITE_BATTLE_ANALYSIS_API_BASE_URL ?? "").trim().replace(/\/$/, "");
const PENDING_PREFIX = "beyrate-analysis-pending-v1:";
const STATIC_ROOT = "/data/battle-analysis/";
const BATCH_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const STATIC_FETCH_GROUP = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStaticBatchEntry(value: unknown): value is { "batch-id": string; "asset-path": string } {
  if (!isRecord(value)) return false;
  const id = value["batch-id"];
  const path = value["asset-path"];
  const match = typeof path === "string" && /^\/data\/battle-analysis\/\d{4}-(?:0[1-9]|1[0-2])\/([a-zA-Z0-9_-]{1,128})\.json$/.exec(path);
  return typeof id === "string" && BATCH_ID.test(id) && !!match && match[1] === id;
}

function readStaticIndex(value: unknown) {
  const batches = isRecord(value) && value.version === 1 ? value.batches : undefined;
  const hasValidEntries = Array.isArray(batches) && batches.every(isStaticBatchEntry);
  const hasUniqueIds = hasValidEntries
    && new Set(batches.map(entry => entry["batch-id"])).size === batches.length;
  if (!hasUniqueIds) {
    throw new Error("詳細対戦一覧の形式が不正です。");
  }
  return batches;
}

function isPublishedAnalysisArchive(value: unknown): value is PublishedAnalysisArchive {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value["private-data"])) return false;
  const payload = value["private-data"];
  return typeof payload["key-id"] === "string" && typeof payload.iv === "string" && typeof payload.ciphertext === "string";
}

function readAnalysisArchive(value: unknown): PublishedAnalysisArchive {
  if (!isPublishedAnalysisArchive(value)) throw new Error("詳細対戦投稿のJSONの形式が不正です。");
  return value;
}

async function analysisRequest(batch: BattleAnalysisBatch): Promise<Response> {
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(CLOUDFLARE_API)) throw new Error("詳細対戦分析APIの接続設定が不正です。");
  const user = getPublicFirebaseCore().auth.currentUser;
  if (!user) throw new Error("ログインしてください。");
  const token = await user.getIdToken();
  const response = await fetchAuthenticatedJson(CLOUDFLARE_API + PATHS.battleBatches, token, { method: "POST", body: batch });
  if (!response.ok) throw new Error(`詳細対戦分析APIに失敗しました (HTTP ${response.status})。`);
  return response;
}

/** 同じ下書きの再送ではIDと作成時刻を保持し、応答喪失で二重投稿しません。 */
export async function submitBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<BattleAnalysisBatch> {
  if (!CLOUDFLARE_API) {
    const { saveFirestoreAnalysisBatch } = await import("./battleAnalysisFirestore");
    return saveFirestoreAnalysisBatch(batch);
  }
  const storageKey = PENDING_PREFIX + batch["owner-id"];
  const fingerprint = JSON.stringify([batch["left-bey"], batch["right-bey"], batch.events]);
  const saved = localStorage.getItem(storageKey);
  const previous = saved ? JSON.parse(saved) as { fingerprint: string; id: string; createdAt: string } : undefined;
  const pending = previous?.fingerprint === fingerprint ? previous : {
    fingerprint, id: crypto.randomUUID(), createdAt: batch["created-at"],
  };
  // 先に保存することで再読込しても同じIDで再送できます。
  localStorage.setItem(storageKey, JSON.stringify(pending));
  const submitted = { ...batch, "batch-id": pending.id, "created-at": pending.createdAt };
  const response = await analysisRequest(submitted);
  // 成功HTTPでも本文が壊れていれば確定せず、手動再送用のIDを保持します。
  const result: unknown = await response.json().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  if (!isValidAnalysisBatch(result) || result["batch-id"] !== pending.id || result["owner-id"] !== batch["owner-id"]) {
    throw new Error("詳細対戦投稿の応答が不正です。");
  }
  localStorage.removeItem(storageKey);
  return result;
}

async function fetchBattleDocument(url: string, options: RequestInit, label: string): Promise<Response> {
  try {
    return await fetch(url, options);
  } catch {
    throw new Error(`${label}のJSONを取得できません。`);
  }
}

async function readBattleDocumentBody(response: Response, label: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${label}のJSONの形式が不正です。`);
    throw new Error(`${label}のJSONを取得できません。`);
  }
}

function readStaticBattleJson(url: string, label: string, options: RequestInit): Promise<unknown> {
  return withPublicReadDeadline(label, async signal => {
    const response = await fetchBattleDocument(url, { ...options, signal }, label);
    if (!response.ok) throw new Error(`${label}のJSONを取得できません。`);
    return readBattleDocumentBody(response, label);
  });
}

/** Cloudflare版の読み取りは静的ファイルだけ。鍵取得は既存認証のまま維持します。 */
async function loadCloudflareBatches(): Promise<BattleAnalysisBatch[]> {
  const baseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_STATIC_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(baseUrl)) throw new Error("詳細対戦分析の静的JSON配信先が未設定です。");
  const root = baseUrl + STATIC_ROOT;
  const entries = readStaticIndex(await readStaticBattleJson(root + "index.json", "詳細対戦一覧", {
    cache: "no-store", redirect: "error",
  }));
  const { loadAnalysisKeyDocument } = await import("./battleAnalysisFirestore");
  const keyDocument = await loadAnalysisKeyDocument();
  const batches: BattleAnalysisBatch[] = [];
  // 一度に多数の接続を作らず、未変更の個別JSONは通常のブラウザキャッシュを使用します。
  for (let start = 0; start < entries.length; start += STATIC_FETCH_GROUP) {
    const group = await Promise.all(entries.slice(start, start + STATIC_FETCH_GROUP).map(async entry => {
      const id = entry["batch-id"];
      const archive = readAnalysisArchive(await readStaticBattleJson(
        baseUrl + entry["asset-path"], "詳細対戦投稿", { redirect: "error" },
      ));
      const keyId = archive["private-data"]["key-id"];
      const key = Object.hasOwn(keyDocument.keys, keyId) && keyDocument.keys[keyId];
      if (!key) throw new Error("詳細対戦分析の復号鍵が不足しています。");
      const batch = await openAnalysisArchive(archive["private-data"], key);
      if (!isValidAnalysisBatch(batch) || batch["batch-id"] !== id) throw new Error("詳細対戦投稿の内容が一致しません。");
      return batch;
    }));
    batches.push(...group);
  }
  return batches;
}

async function openAnalysisArchive(encrypted: Parameters<typeof decryptJson>[0], key: string) {
  try {
    return await decryptJson<unknown>(encrypted, key);
  } catch {
    throw new Error("詳細対戦分析の保存データを開けませんでした。公開情報を再読み込みしてください。");
  }
}

/** 公開済みデータを静的JSONから読み、既存の大会用暗号鍵で復号します。 */
async function loadPublishedBatches(onUnreadableRows?: () => void): Promise<BattleAnalysisBatch[]> {
  // R2配信先を設定する前は既存のFirestoreから読み込みます。
  // 未設定URLの404リライトHTMLをJSONとして解析しないための安全策です。
  const baseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_DATA_BASE_URL ?? "").replace(/\/$/, "");
  if (!baseUrl) {
    return [];
  }
  const archive = await withPublicReadDeadline("詳細対戦アーカイブ", async signal => {
    const response = await fetchBattleDocument(`${baseUrl}${ARCHIVE_PATH}`, { cache: "no-store", signal }, "詳細対戦アーカイブ");
    if (response.status === 404) {
      // 初回のJSON公開前はFirestoreだけにデータがあります。
      return null;
    }
    if (!response.ok) {
      throw new Error(`詳細対戦分析のJSONを読み込めませんでした (${response.status})。`);
    }
    return readAnalysisArchive(await readBattleDocumentBody(response, "詳細対戦アーカイブ"));
  });
  if (!archive) return [];

  const { loadAnalysisKeyDocument } = await import("./battleAnalysisFirestore");
  const keyDocument = await loadAnalysisKeyDocument();
  const keyId = archive["private-data"]["key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    throw new Error("詳細対戦分析の復号鍵を取得できません。");
  }
  const data = await openAnalysisArchive(archive["private-data"], key);
  if (!isRecord(data) || !Array.isArray(data.batches)) throw new Error("詳細対戦分析の保存データの形式が不正です。");
  const batches = data.batches.filter(isValidAnalysisBatch);
  if (batches.length !== data.batches.length) onUnreadableRows?.();
  return batches;
}

/**
 * Cloudflare版の投稿一覧は静的JSONから読み込みます。
 * 旧版では公開済みJSONと未公開Firestoreを統合し、同じIDは1回だけ集計します。
 */
export async function loadBattleAnalysisBatches(onUnreadableRows?: () => void): Promise<BattleAnalysisBatch[]> {
  if (CLOUDFLARE_API) return loadCloudflareBatches();
  // 読込失敗を「履歴なし」と誤表示しないため、必ず両方の取得を検証します。
  const [publishedBatches, pendingBatches] = await Promise.all([
    loadPublishedBatches(onUnreadableRows),
    import("./battleAnalysisFirestore").then(({ loadPendingFirestoreAnalysisBatches }) => loadPendingFirestoreAnalysisBatches()),
  ]);
  const byId = new Map<string, BattleAnalysisBatch>();
  for (const batch of [...publishedBatches, ...pendingBatches]) {
    const id = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    byId.set(id, batch);
  }
  return Array.from(byId.values());
}
