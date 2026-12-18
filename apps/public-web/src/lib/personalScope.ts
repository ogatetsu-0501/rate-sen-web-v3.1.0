import type { User } from "firebase/auth";
import { isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import { fetchAuthenticatedJson } from "@shared/authenticatedJsonFetch";
import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { canManageTournamentByUid } from "@shared/access";
import { loadPublicWorkspaceRole, loadAllPlayersForAdmin, loadPersonalAccount, loadLinkedPlayers } from "@public/lib/firebase";
import { withPublicReadDeadline } from "./publicReadDeadline";
import type { PersonalScope, PersonalScopePlayer } from "./personalScopeTypes";
import { PersonalScopeRevisionError } from "./personalScopeRevision";

const PERSONAL_SCOPE_MISMATCH_MESSAGE = "個人データと公開大会一覧が一致しません。";


function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isScopePlayer(value: unknown): value is PersonalScopePlayer {
  return isRecord(value) && Object.keys(value).length === 2
    && typeof value["management-id"] === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value["management-id"])
    && typeof value["player-name"] === "string" && !!value["player-name"].trim();
}

function isScopeRole(value: unknown): value is PersonalScope["role"] {
  return value === null || value === "admin" || value === "super-admin";
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === "string");
}

/** HTTPの成功応答も、版・参照先・形式が一致した分だけ表示に渡します。 */
function readStaticScopeResult(value: unknown, tournaments: PublicTournamentIndexEntry[], revision: number) {
  if (!isRecord(value) || !isPublishedRevisionNumber(value.revision) || !isScopeRole(value.role)
    || !Array.isArray(value.players) || !value.players.every(isScopePlayer)
    || !isStringList(value["tournament-ids"])) {
    throw new Error(PERSONAL_SCOPE_MISMATCH_MESSAGE);
  }
  if (value.revision !== revision) throw new PersonalScopeRevisionError(PERSONAL_SCOPE_MISMATCH_MESSAGE);
  const { players, role, "tournament-ids": ids } = value;
  const tournamentIds = new Set(tournaments.map(entry => entry["tournament-id"]));
  const hasDuplicateResponseIds = new Set(players.map(player => player["management-id"])).size !== players.length
    || new Set(ids).size !== ids.length;
  if (hasDuplicateResponseIds || ids.some(id => !tournamentIds.has(id))
    || tournamentIds.size !== tournaments.length) {
    throw new Error(PERSONAL_SCOPE_MISMATCH_MESSAGE);
  }
  return { role, players, ids };
}

/** 新方式では公開版を指定し、Workerが認可した表示情報だけを読みます。 */
export async function loadStaticPersonalScope(base: string, user: User, tournaments: PublicTournamentIndexEntry[], revision?: number, recoverySignal?: AbortSignal): Promise<PersonalScope> {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("個人データの公開基準が不正です。");
  }
  const isInvalidOrigin = !!(url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash);
  if (isInvalidOrigin || !isPublishedRevisionNumber(revision)) {
    throw new Error("個人データの公開基準が不正です。");
  }
  recoverySignal?.throwIfAborted();
  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    recoverySignal?.throwIfAborted();
    throw new Error("個人データを読み込むためのログイン情報を確認できませんでした。");
  }
  recoverySignal?.throwIfAborted();
  const body: unknown = await withPublicReadDeadline("個人データ", async signal => {
    const requestSignal = recoverySignal ? AbortSignal.any([signal, recoverySignal]) : signal;
    let response: Response;
    try {
      response = await fetchAuthenticatedJson(url.origin + PATHS.personalScope + "?revision=" + revision, token, { signal: requestSignal });
    } catch {
      requestSignal.throwIfAborted();
      throw new Error("個人データを取得できませんでした。通信状態を確認して再試行してください。");
    }
    if (response.status === 409) throw new PersonalScopeRevisionError("確定済み個人データを取得できません。公開情報を再読み込みしてください。");
    if (!response.ok) throw new Error("確定済み個人データを取得できません。公開情報を再読み込みしてください。");
    return response.json().catch(() => {
      throw new Error("個人データの形式を確認できませんでした。");
    });
  });
  const { role, players, ids } = readStaticScopeResult(body, tournaments, revision);
  const allowed = new Set(ids);
  const managedTournaments = tournaments.filter(entry => allowed.has(entry["tournament-id"]));
  const participants = new Set(managedTournaments.flatMap(entry => entry["participant-ids"]));
  const isScopeValid = role === "admin" ? players.every(player => participants.has(player["management-id"]))
    : managedTournaments.length === tournaments.length;
  if (!isScopeValid) throw new Error("個人データの閲覧範囲が不正です。");
  return { role, visiblePlayers: players, managedTournaments };
}

/** 個人戦績・統計で同じ閲覧範囲を使用。Firebase版の既存動作は維持します。 */
export async function loadPersonalScope(user: User, tournaments: PublicTournamentIndexEntry[], revision?: number, recoverySignal?: AbortSignal): Promise<PersonalScope> {
  const base = import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL?.trim();
  if (base) return loadStaticPersonalScope(base, user, tournaments, revision, recoverySignal);
  const role = await loadPublicWorkspaceRole(user.uid);
  const managedTournaments = role === "admin" ? tournaments.filter(entry => canManageTournamentByUid(user.uid, entry)) : tournaments;
  const players = role ? await loadAllPlayersForAdmin() : await Promise.all([
    loadPersonalAccount(user.uid), loadLinkedPlayers(user.uid),
  ]).then(([, linkedPlayers]) => linkedPlayers);
  const participantIds = new Set(managedTournaments.flatMap(entry => entry["participant-ids"]));
  const visible = role === "admin" ? players.filter(player => participantIds.has(player["management-id"])) : players;
  return { role, managedTournaments, visiblePlayers: visible.map(player => ({
    "management-id": player["management-id"], "player-name": player["player-name"],
  })) };
}
