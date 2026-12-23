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
  const ownIds = value["own-player-ids"];
  const managedIds = value["managed-tournament-ids"];
  if (ownIds === undefined && managedIds === undefined) return { role, players, ids, ownIds: undefined, managedIds: undefined };
  if (role !== "admin" || !isStringList(ownIds) || !isStringList(managedIds)
    || new Set(ownIds).size !== ownIds.length || new Set(managedIds).size !== managedIds.length
    || managedIds.some(id => !tournamentIds.has(id))) throw new Error(PERSONAL_SCOPE_MISMATCH_MESSAGE);
  return { role, players, ids, ownIds, managedIds };
}

/** 個別の閲覧権限と、過去戦績を読む大会範囲を区別して照合します。 */
function validateAdminHistoryScope(
  players: PersonalScopePlayer[], ids: string[], ownIds: string[], managedIds: string[], tournaments: PublicTournamentIndexEntry[],
): boolean {
  const visible = new Set(players.map(player => player["management-id"]));
  const managed = new Set(managedIds);
  const granted = new Set([...ownIds, ...tournaments.filter(entry => managed.has(entry["tournament-id"])).flatMap(entry => entry["participant-ids"])]);
  if (ownIds.some(id => !visible.has(id)) || players.some(player => !granted.has(player["management-id"]))) return false;
  // 過去大会の参加者全員を閲覧対象に追加するのではなく、固定済み対象選手の参加大会だけを要求。
  const expected = tournaments.filter(entry => entry["participant-ids"].some(id => visible.has(id)));
  const history = new Set(ids);
  return expected.length === history.size && expected.every(entry => history.has(entry["tournament-id"]));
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
  const { role, players, ids, ownIds, managedIds } = readStaticScopeResult(body, tournaments, revision);
  const allowed = new Set(ids);
  const managedTournaments = tournaments.filter(entry => allowed.has(entry["tournament-id"]));
  const participants = new Set(managedTournaments.flatMap(entry => entry["participant-ids"]));
  const isScopeValid = role === "admin"
    ? ownIds !== undefined && managedIds !== undefined
      ? validateAdminHistoryScope(players, ids, ownIds, managedIds, tournaments)
      : players.every(player => participants.has(player["management-id"])) // 反映中の旧Worker
    : managedTournaments.length === tournaments.length;
  if (!isScopeValid) throw new Error("個人データの閲覧範囲が不正です。");
  return { role, visiblePlayers: players, managedTournaments };
}

/** 個人戦績・統計で同じ閲覧範囲を使用。旧Firebase経路も同じ選手単位の閲覧方針。 */
export async function loadPersonalScope(user: User, tournaments: PublicTournamentIndexEntry[], revision?: number, recoverySignal?: AbortSignal): Promise<PersonalScope> {
  const base = import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL?.trim();
  if (base) return loadStaticPersonalScope(base, user, tournaments, revision, recoverySignal);
  const role = await loadPublicWorkspaceRole(user.uid);
  const players = role ? await loadAllPlayersForAdmin() : await Promise.all([
    loadPersonalAccount(user.uid), loadLinkedPlayers(user.uid),
  ]).then(([, linkedPlayers]) => linkedPlayers);
  let historyTournaments = tournaments;
  let visible = players;
  if (role === "admin") {
    const managed = tournaments.filter(entry => canManageTournamentByUid(user.uid, entry));
    const participantIds = new Set(managed.flatMap(entry => entry["participant-ids"]));
    const ownCandidates = players.filter(player => player["firebase-uid"] === user.uid && player["is-login-enabled"] !== false);
    // 旧Firebase経路でも本人の有効アカウントだけを対象に加えます。
    const account = ownCandidates.length ? await loadPersonalAccount(user.uid).catch(() => null) : null;
    const ownIds = new Set(account?.enabled ? ownCandidates.map(player => player["management-id"]) : []);
    visible = players.filter(player => ownIds.has(player["management-id"])).concat(
      players.filter(player => !ownIds.has(player["management-id"]) && participantIds.has(player["management-id"])),
    );
    const ids = new Set(visible.map(player => player["management-id"]));
    historyTournaments = tournaments.filter(entry => entry["participant-ids"].some(id => ids.has(id)));
  }
  return { role, managedTournaments: historyTournaments, visiblePlayers: visible.map(player => ({
    "management-id": player["management-id"], "player-name": player["player-name"],
  })) };
}
