import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import { addDoc, collection, doc, getDoc, getDocs } from "firebase/firestore";
import { getFirebaseClients } from "@public/lib/firebase";
import { withPublicReadDeadline } from "@public/lib/publicReadDeadline";
import { decryptJson } from "@shared/crypto";
import type { EncryptedPayload, PrivateDataKeyDocument } from "@shared/types";
import type { BattleAnalysisBatch } from "./types";
import { isValidAnalysisBatch } from "./battleAnalysis";

const BATCH_COLLECTION = "battle-analysis-batches";
const ARCHIVE_PATH = "/data/battle-analysis/batches.json";
const PRIVATE_KEY_DOCUMENT = "private-data";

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
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.batches)
    || !value.batches.every(isStaticBatchEntry)
    || new Set(value.batches.map(entry => entry["batch-id"])).size !== value.batches.length) {
    throw new Error("詳細対戦一覧の形式が不正です。");
  }
  return value.batches;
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
  const user = getFirebaseClients().auth.currentUser;
  if (!user) throw new Error("ログインしてください。");
  const token = await user.getIdToken();
  const response = await fetch(CLOUDFLARE_API + PATHS.battleBatches, {
    method: "POST", body: JSON.stringify(batch), cache: "no-store", redirect: "error",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
  });
  if (!response.ok) throw new Error(`詳細対戦分析APIに失敗しました (HTTP ${response.status})。`);
  return response;
}

/** 同じ下書きの再送ではIDと作成時刻を保持し、応答喪失で二重投稿しません。 */
export async function submitBattleAnalysisBatch(batch: BattleAnalysisBatch): Promise<BattleAnalysisBatch> {
  if (!CLOUDFLARE_API) {
    const { database } = getFirebaseClients();
    const saved = await addDoc(collection(database, BATCH_COLLECTION), batch);
    return { ...batch, "batch-id": saved.id };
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
  const result: unknown = await response.json();
  if (!isValidAnalysisBatch(result) || result["batch-id"] !== pending.id || result["owner-id"] !== batch["owner-id"]) {
    throw new Error("詳細対戦投稿の応答が不正です。");
  }
  localStorage.removeItem(storageKey);
  return result;
}

function readStaticBattleJson(url: string, label: string, options: RequestInit): Promise<unknown> {
  return withPublicReadDeadline(label, async signal => {
    const response = await fetch(url, { ...options, signal });
    if (!response.ok) throw new Error(`${label}のJSONを取得できません。`);
    return response.json();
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
      const batch = await decryptJson<unknown>(archive["private-data"], key);
      if (!isValidAnalysisBatch(batch) || batch["batch-id"] !== id) throw new Error("詳細対戦投稿の内容が一致しません。");
      return batch;
    }));
    batches.push(...group);
  }
  return batches;
}

/** 旧Firebase版と新静的配信で同じ鍵文書を使用します。 */
async function loadAnalysisKeyDocument(): Promise<PrivateDataKeyDocument> {
  const { database } = getFirebaseClients();
  const keySnapshot = await getDoc(doc(database, "private-config", PRIVATE_KEY_DOCUMENT));
  if (!keySnapshot.exists()) throw new Error("詳細対戦分析を復号する鍵が見つかりません。");
  return keySnapshot.data() as PrivateDataKeyDocument;
}

/** 公開済みデータを静的JSONから読み、既存の大会用暗号鍵で復号します。 */
async function loadPublishedBatches(): Promise<BattleAnalysisBatch[]> {
  // R2配信先を設定する前は既存のFirestoreから読み込みます。
  // 未設定URLの404リライトHTMLをJSONとして解析しないための安全策です。
  const baseUrl = (import.meta.env.VITE_BATTLE_ANALYSIS_DATA_BASE_URL ?? "").replace(/\/$/, "");
  if (!baseUrl) {
    return [];
  }
  const archive = await withPublicReadDeadline("詳細対戦アーカイブ", async signal => {
    const response = await fetch(`${baseUrl}${ARCHIVE_PATH}`, { cache: "no-store", signal });
    if (response.status === 404) {
      // 初回のJSON公開前はFirestoreだけにデータがあります。
      return null;
    }
    if (!response.ok) {
      throw new Error(`詳細対戦分析のJSONを読み込めませんでした (${response.status})。`);
    }
    return readAnalysisArchive(await response.json());
  });
  if (!archive) return [];

  const keyDocument = await loadAnalysisKeyDocument();
  const keyId = archive["private-data"]["key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    throw new Error("詳細対戦分析の復号鍵を取得できません。");
  }
  const data = await decryptJson<unknown>(archive["private-data"], key);
  if (!isRecord(data) || !Array.isArray(data.batches)) throw new Error("詳細対戦分析の保存データの形式が不正です。");
  return data.batches.filter(isValidAnalysisBatch);
}

/** JSON未公開の投稿を含め、Firestoreから現在の保留データを取得します。 */
async function loadPendingBatches(): Promise<BattleAnalysisBatch[]> {
  const { database } = getFirebaseClients();
  const snapshot = await getDocs(collection(database, BATCH_COLLECTION));
  return snapshot.docs
    .map((item): unknown => ({ ...item.data(), "batch-id": item.id }))
    .filter(isValidAnalysisBatch);
}

/**
 * 公開済みJSONと未公開Firestoreを統合します。
 * 公開直後など両方に同じIDが存在しても1回だけ集計します。
 */
export async function loadBattleAnalysisBatches(): Promise<BattleAnalysisBatch[]> {
  if (CLOUDFLARE_API) return loadCloudflareBatches();
  // 読込失敗を「履歴なし」と誤表示しないため、必ず両方の取得を検証します。
  const [publishedBatches, pendingBatches] = await Promise.all([
    loadPublishedBatches(),
    loadPendingBatches(),
  ]);
  const byId = new Map<string, BattleAnalysisBatch>();
  for (const batch of [...publishedBatches, ...pendingBatches]) {
    const id = batch["batch-id"] ?? `${batch["owner-id"]}:${batch["created-at"]}`;
    byId.set(id, batch);
  }
  return Array.from(byId.values());
}
