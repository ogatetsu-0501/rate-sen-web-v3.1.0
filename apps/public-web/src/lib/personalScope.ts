import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { canManageTournamentByUid } from "@shared/access";
import { loadPublicWorkspaceRole, loadAllPlayersForAdmin, loadPersonalAccount, loadLinkedPlayers } from "@public/lib/firebase";
import type { PersonalScope, PersonalScopePlayer } from "./personalScopeTypes";

/** 新方式では公開版を指定し、Workerが認可した表示情報だけを読みます。 */
export async function loadStaticPersonalScope(base: string, user: User, tournaments: PublicTournamentIndexEntry[], revision?: number): Promise<PersonalScope> {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("個人データの公開基準が不正です。");
  const response = await fetch(url.origin + PATHS.personalScope + "?revision=" + revision, {
    headers: { authorization: "Bearer " + await user.getIdToken() }, cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new Error("確定済み個人データを取得できません。公開情報を再読み込みしてください。");
  const result = await response.json() as { revision: number; role: PersonalScope["role"]; players: PersonalScopePlayer[]; "tournament-ids": string[] };
  const ids = result?.["tournament-ids"];
  const byId = new Map(tournaments.map(entry => [entry["tournament-id"], entry]));
  const valid = result?.revision === revision && (result.role === null || ["admin", "super-admin"].includes(result.role))
    && Array.isArray(result.players) && result.players.every(player => typeof player?.["management-id"] === "string"
      && /^[a-zA-Z0-9_-]{1,128}$/.test(player["management-id"]) && typeof player["player-name"] === "string"
      && !!player["player-name"].trim() && Object.keys(player).length === 2)
    && new Set(result.players.map(player => player["management-id"])).size === result.players.length
    && Array.isArray(ids) && new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && byId.has(id))
    && byId.size === tournaments.length;
  if (!valid) throw new Error("個人データと公開大会一覧が一致しません。");
  const allowed = new Set(ids);
  const managedTournaments = tournaments.filter(entry => allowed.has(entry["tournament-id"]));
  const participants = new Set(managedTournaments.flatMap(entry => entry["participant-ids"]));
  const validScope = result.role === "admin" ? result.players.every(player => participants.has(player["management-id"]))
    : managedTournaments.length === tournaments.length;
  if (!validScope) throw new Error("個人データの閲覧範囲が不正です。");
  return { role: result.role, visiblePlayers: result.players, managedTournaments };
}

/** 個人戦績・統計で同じ閲覧範囲を使用。Firebase版の既存動作は維持します。 */
export async function loadPersonalScope(user: User, tournaments: PublicTournamentIndexEntry[], revision?: number): Promise<PersonalScope> {
  const base = import.meta.env.VITE_STATIC_PERSONAL_API_BASE_URL?.trim();
  if (base) return loadStaticPersonalScope(base, user, tournaments, revision);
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
