import type { RatingReplayHistory } from "@shared/types";
import type { CloudflarePreviewDeploymentStatus, CloudflarePreviewPublicationInput, CloudflarePreviewPublicationResult, CloudflarePreviewSaveResult, CloudflarePreviewSnapshot } from "@workspace/features/publish/types";

/** APIの設定と認証情報を検証し、後続のリクエストで共通利用します。 */
export function validateConnection(apiBaseUrl: string, idToken: string): string {
  const baseUrl = apiBaseUrl.trim().replace(/\/$/, "");
  const isHttpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  if (!isHttpsUrl || !idToken) {
    throw new Error("Cloudflare検証用APIのURLまたは認証情報が不正です。");
  }
  return baseUrl;
}

/**
 * Cloudflareの検証専用Workerへ確定済み大会を送信します。
 * APIのURLとFirebase IDトークンは呼び出し元が指定します。
 * 本番のFirebase Hostingへ公開する処理とは独立しています。
 */
export async function saveCloudflarePreviewSnapshots(
  apiBaseUrl: string,
  idToken: string,
  snapshots: CloudflarePreviewSnapshot[],
  onProgress: (message: string) => void,
): Promise<CloudflarePreviewSaveResult[]> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  if (!snapshots.length) {
    throw new Error("保存可能な確定済み大会がありません。");
  }

  const results: CloudflarePreviewSaveResult[] = [];
  for (const [index, snapshot] of snapshots.entries()) {
    // 一度に全件送らず、大会ごとの成功・失敗を明示します。
    const tournamentId = snapshot.tournament["tournament-id"];
    onProgress(`Cloudflare検証用R2に保存中 (${index + 1}/${snapshots.length}): ${tournamentId}`);
    const response = await fetch(`${baseUrl}/api/preview/snapshots`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${idToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(snapshot),
    });

    if (!response.ok) {
      // 認証情報や秘密項目をエラーログへ出さず、対象大会だけを報告します。
      throw new Error(`Cloudflare検証保存に失敗しました: ${tournamentId} (HTTP ${response.status})`);
    }
    const result: CloudflarePreviewSaveResult = await response.json();
    const isMatchingTournament = result["tournament-id"] === tournamentId;
    const isPreviewKey = /^preview\/snapshots\/[0-9a-f-]{36}\.json$/.test(result["object-key"] ?? "");
    if (!isMatchingTournament || !isPreviewKey) {
      throw new Error(`Cloudflare検証保存の応答が不正です: ${tournamentId}`);
    }
    results.push(result);
  }

  onProgress(`Cloudflare検証用R2への保存完了: ${results.length}大会（公開JSONは未更新）`);
  return results;
}

/**
 * 端末の基準リビジョンを確認し、全大会が保存できた場合にだけ公開候補を生成します。
 * 現在のリビジョンを読み直して勝手に基準値を更新することはしません。
 */
export async function stageCloudflarePreviewPublication(
  apiBaseUrl: string,
  idToken: string,
  input: CloudflarePreviewPublicationInput,
  onProgress: (message: string) => void,
): Promise<CloudflarePreviewPublicationResult> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  const expectedRevision = input["expected-revision"];
  const isValidRevision = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0;
  if (!isValidRevision || !input.snapshots.length) {
    throw new Error("基準公開リビジョンまたは確定済み大会が不正です。");
  }

  const headers = { authorization: `Bearer ${idToken}`, "content-type": "application/json" };
  const endpoint = `${baseUrl}/api/preview/publications`;
  const conflictMessage = "別の公開候補が確定されています。最新データを確認してから再実行してください。";
  onProgress("公開リビジョンを確認しています…");
  const headResponse = await fetch(endpoint, { headers, cache: "no-store" });
  if (!headResponse.ok) {
    throw new Error(`公開リビジョンを取得できませんでした (HTTP ${headResponse.status})。`);
  }
  const head = await headResponse.json();
  if (head.revision !== expectedRevision) {
    throw new Error(conflictMessage);
  }

  // 途中で失敗した場合は公開候補生成APIを呼びません。
  const saved = await saveCloudflarePreviewSnapshots(baseUrl, idToken, input.snapshots, onProgress);
  onProgress("公開候補JSONを生成・検証しています…");
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      "expected-revision": expectedRevision,
      "snapshot-ids": saved.map(result => result.id),
      masters: input.masters,
      "rating-replay-history": input["rating-replay-history"],
    }),
  });
  if (response.status === 409) {
    throw new Error(conflictMessage);
  }
  if (!response.ok) {
    throw new Error(`公開候補の生成に失敗しました (HTTP ${response.status})。`);
  }
  const result: CloudflarePreviewPublicationResult = await response.json();
  const isValidCandidate = result.revision === expectedRevision + 1
    && result.status === "staged"
    && /^preview\/publications\/candidates\/[0-9a-f-]{36}\.json$/.test(result["candidate-key"] ?? "");
  if (!isValidCandidate) {
    throw new Error("公開候補生成の応答が不正です。");
  }
  onProgress(`公開候補リビジョン ${result.revision} をR2に確定しました（サイト未反映）。`);
  return result;
}

/** 配信状態と公開番号の整合性を検証します。 */
export function parseDeploymentStatus(value: unknown): CloudflarePreviewDeploymentStatus {
  const state = value as Partial<CloudflarePreviewDeploymentStatus> | null;
  const revision = state?.revision;
  const published = state?.["published-revision"];
  const hasValidRevision = typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0
    && typeof published === "number" && Number.isSafeInteger(published) && published >= 0 && published <= revision;
  const hasValidStatus = !!state?.status && ["empty", "staged", "publishing", "published", "failed", "activation-uncertain"].includes(state.status);
  if (!state || !hasValidRevision || !hasValidStatus || typeof state["updated-at"] !== "string"
    || typeof state["error-code"] !== "string") {
    throw new Error("公開状態の応答が不正です。");
  }
  if (state.status === "published" && published !== revision) {
    throw new Error("公開済みリビジョンが一致しません。");
  }
  return state as CloudflarePreviewDeploymentStatus;
}

/** 再読み込み時もR2の状態を表示し、端末の基準リビジョンは変更しません。 */
export async function loadCloudflarePreviewDeploymentStatus(
  apiBaseUrl: string,
  idToken: string,
): Promise<CloudflarePreviewDeploymentStatus> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  const response = await fetch(`${baseUrl}/api/preview/publications`, {
    headers: { authorization: `Bearer ${idToken}` }, cache: "no-store",
  });
  if (!response.ok) throw new Error(`公開状態を取得できませんでした (HTTP ${response.status})。`);
  return parseDeploymentStatus(await response.json());
}

/** 保存済み候補を配信します。再試行でも同じ番号を指定します。 */
export async function deployCloudflarePreviewPublication(
  apiBaseUrl: string,
  idToken: string,
  revision: number,
): Promise<CloudflarePreviewDeploymentStatus> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  const isValidRevision = Number.isSafeInteger(revision) && revision >= 1;
  if (!isValidRevision) throw new Error("公開リビジョンが不正です。");
  const response = await fetch(`${baseUrl}/api/preview/publications/deploy`, {
    method: "POST",
    headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ revision }),
  });
  await assertPublicationNotBusy(response);
  if (response.status === 409) throw new Error("公開処理が競合しています。公開状態を確認してください。");
  if (!response.ok && response.status !== 503) {
    throw new Error(`公開処理に失敗しました (HTTP ${response.status})。`);
  }
  const body = await response.json();
  if (!response.ok && !body?.status) {
    throw new Error(typeof body?.error === "string" ? body.error : "プレビュー配信が無効、または配信設定を確認できません。");
  }
  const state = parseDeploymentStatus(body);
  if (state.revision !== revision) throw new Error("配信対象リビジョンが一致しません。");
  if (response.ok && state.status !== "published") throw new Error("配信完了を確認できません。");
  return state;
}

/** 配信済みリビジョンと一致する、全管理者共通のレート計算履歴だけを取得します。 */
export async function loadCloudflarePreviewRatingHistory(
  apiBaseUrl: string,
  idToken: string,
  revision: number,
): Promise<RatingReplayHistory> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  const isValidRevision = Number.isSafeInteger(revision) && revision >= 1;
  if (!isValidRevision) {
    throw new Error("公開リビジョンが不正です。旧データは移行用履歴の変換が必要です。");
  }

  // 端末下書きや未配信の候補は参照せず、配信済み履歴だけを取得します。
  const response = await fetch(`${baseUrl}/api/preview/rating-history?revision=${revision}`, {
    headers: { authorization: `Bearer ${idToken}` },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`配信済みレート履歴を取得できませんでした (HTTP ${response.status})。`);
  }
  const payload: { revision?: number; history?: RatingReplayHistory } = await response.json();
  const history = payload.history;
  const isValidHistory = payload.revision === revision
    && history?.version === 1
    && Array.isArray(history.checkpoints)
    && Array.isArray(history.resets);
  if (!isValidHistory) {
    throw new Error("配信済みレート履歴の形式またはリビジョンが一致しません。");
  }
  return history;
}

/** 対象大会の原本だけを申請し、R2が発行した申請IDを取得します。 */
export async function submitScopedTournament(
  apiBaseUrl: string, idToken: string,
  input: import("@workspace/features/publish/types").ScopedTournamentRequest,
): Promise<string> {
  const base = validateConnection(apiBaseUrl, idToken);
  const response = await fetch(base + "/api/preview/tournament-proposals", {
    method: "POST", headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertPublicationNotBusy(response);
  if (!response.ok) throw new Error(`大会申請に失敗しました (HTTP ${response.status})。`);
  const result = await response.json();
  const isValid = /^[0-9a-f-]{36}$/.test(result.id ?? "")
    && result["tournament-id"] === input.tournament["tournament-id"]
    && result["tournament-revision"] === input["expected-tournament-revision"] + 1;
  if (!isValid) throw new Error("大会申請の応答が不正です。");
  return result.id;
}

/** R2確定済み原本を基準とする計算入力を取得します。 */
export async function loadScopedTournamentCalculation(
  apiBaseUrl: string, idToken: string, proposalId: string, recoveryReservationToken?: string,
): Promise<import("@workspace/features/publish/types").ScopedTournamentCalculationInput> {
  const base = validateConnection(apiBaseUrl, idToken);
  if (!/^[0-9a-f-]{36}$/.test(proposalId)) throw new Error("申請IDが不正です。");
  const recoveryQuery = recoveryReservationToken ? "?recovery-reservation-token=" + encodeURIComponent(recoveryReservationToken) : "";
  const response = await fetch(base + "/api/preview/tournament-proposals/" + proposalId + "/calculation-input" + recoveryQuery, {
    headers: { authorization: `Bearer ${idToken}` }, cache: "no-store",
  });
  if (!response.ok) throw new Error(`確定済み計算入力の取得に失敗しました (HTTP ${response.status})。`);
  const result = await response.json();
  if (result.proposalId !== proposalId) throw new Error("計算入力の申請IDが一致しません。");
  if (result["statistics-input-mode"] !== "browser-v1" || !Array.isArray(result["rating-prefix"])
    || !Array.isArray(result["statistics-inputs"])) throw new Error("新形式の計算入力が不足しています。");
  return result;
}

/** 計算済み差分を確定します。通信失敗時も同じ申請IDで再送できます。 */
export async function commitScopedTournament(
  apiBaseUrl: string, idToken: string, proposalId: string,
  input: import("@workspace/features/publish/types").ScopedTournamentCommitInput,
): Promise<import("@workspace/features/publish/types").ScopedTournamentCommitResult> {
  const base = validateConnection(apiBaseUrl, idToken);
  if (!/^[0-9a-f-]{36}$/.test(proposalId)) throw new Error("申請IDが不正です。");
  const response = await fetch(base + "/api/preview/tournament-proposals/" + proposalId + "/commit", {
    method: "POST", headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  await assertPublicationNotBusy(response);
  if (!response.ok) throw new Error(`大会確定に失敗しました (HTTP ${response.status})。`);
  const result = await response.json();
  // 独立系統の公開が先行すると、今回の確定番号は計算開始時より2以上進むことがあります。
  const isValid = Number.isSafeInteger(result.revision) && result.revision > input["expected-revision"]
    && ["staged", "publishing", "published", "failed", "activation-uncertain"].includes(result.status)
    && (result["published-revision"] === result.revision - 1 || result["published-revision"] === result.revision);
  if (!isValid) throw new Error("大会確定の応答が不正です。");
  return result;
}

// 操作種別を固定APIへ割り当て、任意URLには送信しません。
const MASTER_PUBLICATION_PATHS = {
  "player-add": "/api/preview/publications/players/additions",
  "player-display-update": "/api/preview/publications/players/display",
  "part-add": "/api/preview/publications/parts/additions",
  "notice-update": "/api/preview/publications/notices",
} as const;

/** 下書き単位の独立公開を確定し、通信失敗時も同一トークンで再送します。 */
export async function stageScopedMasterPublication(
  apiBaseUrl: string, idToken: string,
  input: import("@workspace/features/publish/types").ScopedMasterPublicationRequest,
): Promise<import("@workspace/features/publish/types").ScopedMasterPublicationResult> {
  const base = validateConnection(apiBaseUrl, idToken);
  const { kind, ...payload } = input;
  const revision = input["expected-revision"];
  const validRevision = Number.isSafeInteger(revision) && revision >= 1;
  const validToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input["draft-token"]);
  if (!validRevision || !validToken) throw new Error("公開基準または一時保存トークンが不正です。");
  const response = await fetch(base + MASTER_PUBLICATION_PATHS[kind], {
    method: "POST", headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  await assertPublicationNotBusy(response);
  if (!response.ok) throw new Error(`マスター公開の確定に失敗しました (HTTP ${response.status})。`);
  const result = await response.json();
  const validResult = result.revision === revision + 1
    && ["staged", "publishing", "published", "failed", "activation-uncertain"].includes(result.status);
  if (!validResult) throw new Error("マスター公開の応答が不正です。");
  // 初回の確定応答にはpublished-revisionがないため、基準版を使用します。
  const published = result["published-revision"] ?? revision;
  if (published !== revision && published !== result.revision) throw new Error("配信済み番号が不正です。");
  if (result.status === "published" && published !== result.revision) throw new Error("配信完了を確認できません。");
  return { revision: result.revision, status: result.status, "published-revision": published };
}


const PUBLICATION_BUSY_MESSAGE = "別の公開処理が進行中です。時間をおいてから再度実行してください。";

/** 競合を通常の通信エラーと区別し、後続処理を開始しません。 */
async function assertPublicationNotBusy(response: Response): Promise<void> {
  if (response.status !== 409) return;
  const body = await response.clone().json().catch(() => null);
  if (body?.code === "publication-busy") throw new Error(PUBLICATION_BUSY_MESSAGE);
}

/** ブラウザ計算・Firestore確定の前に公開枠を取得します。 */
export async function reserveCloudflarePublication(apiBaseUrl: string, idToken: string, revision: number, token: string): Promise<void> {
  const base = validateConnection(apiBaseUrl, idToken);
  const response = await fetch(base + "/api/preview/publications/reserve", {
    method: "POST", headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ "expected-revision": revision, token }),
  });
  await assertPublicationNotBusy(response);
  if (!response.ok) throw new Error("公開基準が変更されたか、公開予約を取得できませんでした。最新情報を確認してください。");
  const result = await response.json();
  if (result.token !== token || !Number.isFinite(result["expires-at"])) throw new Error("公開予約の応答が不正です。");
}

/** 失敗・中断時は自分の予約のみ解放します。 */
export async function releaseCloudflarePublication(apiBaseUrl: string, idToken: string, token: string): Promise<void> {
  const base = validateConnection(apiBaseUrl, idToken);
  const response = await fetch(base + "/api/preview/publications/release", {
    method: "POST", headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw new Error("公開予約を解除できませんでした。");
}
