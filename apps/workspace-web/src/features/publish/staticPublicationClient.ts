import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import type { PlayerRecord, RatingReplayHistory, WorkspaceAccess } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { CloudflarePreviewDeploymentStatus, ScopedTournamentCalculationInput, ScopedTournamentCommitResult,
  ScopedMasterPublicationRequest, StaticTournamentRequest, StaticTournamentCommitRequest } from "@workspace/features/publish/types";
import { parseDeploymentStatus, validateConnection } from "./cloudflarePublicationProtocol";

const MASTER_PATHS = {
  "player-add": PATHS.playerAdd,
  "player-display-update": PATHS.playerDisplay,
  "part-add": PATHS.parts,
  "notice-update": PATHS.notices,
} as const;

/** 新形式専用の固定API。失敗してもR2へフォールバックしない。 */
async function request(base: string, token: string, path: string, body?: object): Promise<unknown> {
  const url = validateConnection(base, token) + path;
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store", redirect: "error",
  });
  if (!response.ok) {
    const message = response.status === 409 ? "公開処理が競合しています。最新の公開状態を確認してください。"
      : "Static Assetsの公開操作に失敗しました (HTTP " + response.status + ")。";
    throw new Error(message);
  }
  return response.json();
}

export async function loadStaticPublicationStatus(base: string, token: string): Promise<CloudflarePreviewDeploymentStatus> {
  return parseDeploymentStatus(await request(base, token, PATHS.status));
}

/** 計算開始時に固定した申請を、そのまま確定リクエストにも使用する。 */
export async function loadStaticTournamentCalculation(base: string, token: string, proposal: StaticTournamentRequest): Promise<ScopedTournamentCalculationInput> {
  const result = await request(base, token, PATHS.tournamentCalculation, proposal) as ScopedTournamentCalculationInput;
  const valid = result?.revision === proposal["expected-revision"] && result.proposalId === proposal["draft-token"]
    && result.tournamentId === proposal.tournament["tournament-id"] && result["asset-format"] === "static-v1"
    && result["statistics-input-mode"] === "browser-v1" && Array.isArray(result["rating-prefix"])
    && Array.isArray(result["statistics-inputs"]) && Array.isArray(result.bundles);
  if (!valid) throw new Error("確定済み計算入力が一致しません。");
  return result;
}

function parseCommit(value: unknown, revision: number): ScopedTournamentCommitResult {
  const result = value as Partial<ScopedTournamentCommitResult>;
  if (result?.revision !== revision + 1 || result.status !== "published"
    || result["published-revision"] !== result.revision) throw new Error("公開完了を確認できません。");
  return { revision: result.revision, status: "published", "published-revision": result.revision };
}

/** 新APIは保存と配信を一度で確定するので、旧deploy APIを呼ばない。 */
export async function commitStaticTournament(base: string, token: string, input: StaticTournamentCommitRequest): Promise<ScopedTournamentCommitResult> {
  return parseCommit(await request(base, token, PATHS.tournamentCommit, input), input.proposal["expected-revision"]);
}

export async function publishStaticMaster(base: string, token: string, input: ScopedMasterPublicationRequest): Promise<ScopedTournamentCommitResult> {
  const { kind, "reservation-token": reservation, ...payload } = input;
  const result = await request(base, token, MASTER_PATHS[kind], payload) as { revision: number; status: string };
  return parseCommit({ ...result, "published-revision": result.revision }, input["expected-revision"]);
}

/** 結果不明時は配信APIへの再POSTではなく、実配信版の照合だけを依頼する。 */
export async function reconcileStaticPublication(base: string, token: string): Promise<CloudflarePreviewDeploymentStatus> {
  await request(base, token, PATHS.reconcile, {});
  return loadStaticPublicationStatus(base, token);
}

export async function releaseStaticReservation(base: string, token: string, draftToken: string): Promise<void> {
  await request(base, token, PATHS.release, { token: draftToken });
}

export async function loadStaticRatingHistory(base: string, token: string, revision: number): Promise<RatingReplayHistory> {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("公開番号が不正です。");
  const result = await request(base, token, PATHS.ratingHistory + "?revision=" + revision) as { revision: number; history: RatingReplayHistory };
  if (result?.revision !== revision || result.history?.version !== 1
    || !Array.isArray(result.history.checkpoints) || !Array.isArray(result.history.resets)) throw new Error("確定レート履歴が一致しません。");
  return result.history;
}

/** マスターのFirestore確定前に、固定下書きトークンで予約します。 */
export async function reserveStaticDraft(base: string, token: string, revision: number, draftToken: string): Promise<void> {
  const result = await request(base, token, PATHS.reserve, { "expected-revision": revision, token: draftToken }) as { token: string; "expires-at": number };
  if (result?.token !== draftToken || !Number.isFinite(result["expires-at"])) throw new Error("公開予約の応答が不正です。");
}

/** 編集権のある大会だけ管理用原本へ置換し、他大会の運営情報は取得しません。 */
export async function loadStaticEditableTournaments(base: string, token: string, revision: number, bundles: TournamentBundle[]): Promise<TournamentBundle[]> {
  const result = await request(base, token, PATHS.editableTournaments + "?revision=" + revision) as { revision: number; "tournament-ids": string[] };
  const ids = result?.["tournament-ids"];
  const published = new Map(bundles.map(bundle => [bundle.tournament["tournament-id"], bundle]));
  const valid = result?.revision === revision && Array.isArray(ids) && new Set(ids).size === ids.length
    && ids.every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && published.has(id));
  if (!valid) throw new Error("編集可能大会の一覧が不正です。");
  const originals = new Map<string, TournamentBundle>();
  // 同時通信数を抑え、確定原本の大会ID・revisionを照合します。
  for (let start = 0; start < ids.length; start += 8) {
    const group = await Promise.all(ids.slice(start, start + 8).map(async id => {
      const item = await request(base, token, PATHS.tournamentPrefix + id + "?revision=" + revision) as TournamentBundle & { version: number };
      const previous = published.get(id);
      if (item?.version !== 2 || item.tournament?.["tournament-id"] !== id || item.tournament.revision !== previous?.tournament.revision
        || !Array.isArray(item.matches)) throw new Error("管理用大会原本が一致しません。");
      const { version, ...bundle } = item;
      return [id, bundle] as const;
    }));
    for (const [id, bundle] of group) originals.set(id, bundle);
  }
  return bundles.map(bundle => originals.get(bundle.tournament["tournament-id"]) ?? bundle);
}


/** 確定済み選手を取得する。他管理者のログイン属性は取得せず、既存画面の型に合わせて空欄にする。 */
export async function loadStaticPlayers(base: string, token: string, revision: number, access: WorkspaceAccess): Promise<PlayerRecord[]> {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("公開番号が不正です。");
  const result = await request(base, token, PATHS.players + "?revision=" + revision) as { revision: number; players: Partial<PlayerRecord>[] };
  if (result?.revision !== revision || !Array.isArray(result.players)) throw new Error("確定選手一覧が一致しません。");
  const ids = new Set<string>();
  const players: PlayerRecord[] = [];
  for (const player of result.players) {
    const id = player?.["management-id"];
    const name = player?.["player-name"];
    const owner = player?.["created-by-uid"];
    const createdAt = player?.["created-at"];
    const updatedAt = player?.["updated-at"];
    const valid = typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !ids.has(id)
      && typeof name === "string" && !!name.trim()
      && (owner === undefined || typeof owner === "string")
      && typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))
      && typeof updatedAt === "string" && Number.isFinite(Date.parse(updatedAt))
      && typeof player["is-active"] === "boolean" && typeof player["is-anonymous"] === "boolean"
      && typeof player["is-rating-participant"] === "boolean" && typeof player["is-login-enabled"] === "boolean";
    if (!valid) throw new Error("確定選手の形式が不正です。");
    const canEdit = access.role === "super-admin" || owner === access.uid;
    const loginId = player["login-id"];
    const firebaseUid = player["firebase-uid"];
    const validAuth = canEdit ? typeof loginId === "string" && typeof firebaseUid === "string"
      : !Object.hasOwn(player, "login-id") && !Object.hasOwn(player, "firebase-uid");
    if (!validAuth) throw new Error("確定選手の認証属性が不正です。");
    ids.add(id);
    players.push({
      "management-id": id, "player-name": name,
      "is-active": player["is-active"] as boolean, "is-anonymous": player["is-anonymous"] as boolean,
      "is-rating-participant": player["is-rating-participant"] as boolean, "is-login-enabled": player["is-login-enabled"] as boolean,
      "created-at": createdAt, "updated-at": updatedAt, "login-id": loginId ?? "", "firebase-uid": firebaseUid ?? "",
      ...(owner ? { "created-by-uid": owner } : {}),
    });
  }
  return players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}
