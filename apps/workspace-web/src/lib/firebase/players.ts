import { collection, doc, getDocs, getDocsFromServer, writeBatch } from "firebase/firestore";
import { currentTimestamp } from "@shared/date";
import type { AccountRecord, PendingLoginCredential, PlayerRecord } from "@shared/types";
import { createOrRecoverAuthUser } from "./auth";
import { getWorkspaceFirebaseClients } from "./clients";

function normalizeStoredPlayer(stored: Record<string, unknown>): PlayerRecord {
  const isActive = stored["is-active"] !== false;
  const isLoginEnabled = typeof stored["is-login-enabled"] === "boolean"
    ? !!stored["is-login-enabled"]
    : isActive;

  const ownerUid = stored["created-by-uid"];
  return {
    "management-id": String(stored["management-id"] ?? ""),
    ...(typeof ownerUid === "string" ? { "created-by-uid": ownerUid } : {}),
    "player-name": String(stored["player-name"] ?? ""),
    "is-anonymous": !!stored["is-anonymous"],
    "login-id": String(stored["login-id"] ?? stored["user-id"] ?? ""),
    "firebase-uid": String(stored["firebase-uid"] ?? ""),
    "is-active": isActive,
    "is-rating-participant": stored["is-rating-participant"] !== false,
    "is-login-enabled": isLoginEnabled,
    "created-at": String(stored["created-at"] ?? currentTimestamp()),
    "updated-at": String(stored["updated-at"] ?? currentTimestamp()),
  };
}

export async function loadCommittedPlayers(fromServer = false): Promise<PlayerRecord[]> {
  const { database } = getWorkspaceFirebaseClients();
  const reference = collection(database, "players");
  const snapshot = fromServer ? await getDocsFromServer(reference) : await getDocs(reference);
  return snapshot.docs
    .map((item) => normalizeStoredPlayer(item.data() as Record<string, unknown>))
    .sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}

function credentialsByPlayerId(credentials: PendingLoginCredential[]): Map<string, PendingLoginCredential> {
  return new Map(credentials.map((credential) => [credential["player-id"], credential]));
}

function groupPlayersByLoginId(players: PlayerRecord[]): Map<string, PlayerRecord[]> {
  const groups = new Map<string, PlayerRecord[]>();
  for (const player of players) {
    const loginKey = player["login-id"].trim().toLowerCase();
    if (!loginKey) {
      continue;
    }
    const group = groups.get(loginKey) ?? [];
    group.push(player);
    groups.set(loginKey, group);
  }
  return groups;
}

function validateIssuedLoginIds(
  players: PlayerRecord[],
  committedById: Map<string, PlayerRecord>,
  dirtyPlayerIds: Set<string>,
): void {
  for (const player of players) {
    if (!dirtyPlayerIds.has(player["management-id"])) {
      continue;
    }
    const committed = committedById.get(player["management-id"]);
    if (committed?.["firebase-uid"] && committed["login-id"] !== player["login-id"]) {
      throw new Error(`${player["player-name"]} のログインIDは発行後に変更できません。`);
    }
  }
}

async function resolveSharedLoginUids(
  players: PlayerRecord[],
  credentials: PendingLoginCredential[],
  effectiveDirtyIds: Set<string>,
  timestamp: string,
): Promise<void> {
  const credentialMap = credentialsByPlayerId(credentials);

  for (const group of groupPlayersByLoginId(players).values()) {
    const loginId = group[0]["login-id"].trim();
    const issuedUids = [...new Set(group.map((player) => player["firebase-uid"]).filter(Boolean))];
    if (issuedUids.length > 1) {
      throw new Error(`${loginId} は複数のFirebaseアカウントに紐付いています。運営データを確認してください。`);
    }

    let sharedUid = issuedUids[0] ?? "";
    if (!sharedUid) {
      const passwords = [...new Set(
        group
          .map((player) => credentialMap.get(player["management-id"]))
          .filter((credential): credential is PendingLoginCredential => {
            return !!credential
              && credential["login-id"].trim().toLowerCase() === loginId.toLowerCase()
              && !!credential.password;
          })
          .map((credential) => credential.password),
      )];
      if (passwords.length > 1) {
        throw new Error(`${loginId} に異なる初期パスワードが入力されています。`);
      }
      if (passwords.length === 1) {
        sharedUid = await createOrRecoverAuthUser(loginId, passwords[0]);
      }
    }

    if (!sharedUid) {
      continue;
    }

    for (const player of group) {
      if (player["firebase-uid"] === sharedUid) {
        continue;
      }
      player["firebase-uid"] = sharedUid;
      player["updated-at"] = timestamp;
      effectiveDirtyIds.add(player["management-id"]);
    }
  }
}

function validateDeletedPlayers(
  deletedPlayers: PlayerRecord[],
  protectedPlayerIds: Set<string>,
): void {
  for (const player of deletedPlayers) {
    if (protectedPlayerIds.has(player["management-id"])) {
      throw new Error(`${player["player-name"]} は過去大会への参加履歴があるため削除できません。`);
    }
    if (player["firebase-uid"]) {
      throw new Error(`${player["player-name"]} はログインアカウント発行済みのため削除できません。`);
    }
  }
}

function accountForUid(players: PlayerRecord[], firebaseUid: string, timestamp: string): AccountRecord | null {
  const linkedPlayers = players
    .filter((player) => player["firebase-uid"] === firebaseUid)
    .sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
  if (!linkedPlayers.length) {
    return null;
  }
  return {
    "player-id": linkedPlayers[0]["management-id"],
    enabled: linkedPlayers.some((player) => player["is-login-enabled"]),
    "updated-at": timestamp,
  };
}

export async function applyPlayersToFirebase(
  players: PlayerRecord[],
  committedPlayers: PlayerRecord[],
  dirtyPlayerIds: string[],
  credentials: PendingLoginCredential[],
  protectedPlayerIds: Set<string>,
): Promise<PlayerRecord[]> {
  const { database } = getWorkspaceFirebaseClients();
  const committedById = new Map(committedPlayers.map((player) => [player["management-id"], player]));
  const dirtyIds = new Set(dirtyPlayerIds);
  const currentPlayerIds = new Set(players.map((player) => player["management-id"]));
  const deletedPlayers = committedPlayers.filter((player) => {
    return dirtyIds.has(player["management-id"]) && !currentPlayerIds.has(player["management-id"]);
  });

  validateIssuedLoginIds(players, committedById, dirtyIds);
  validateDeletedPlayers(deletedPlayers, protectedPlayerIds);

  const timestamp = currentTimestamp();
  const resolvedPlayers = players.map((player) => ({ ...player }));
  const effectiveDirtyIds = new Set(dirtyPlayerIds);
  await resolveSharedLoginUids(resolvedPlayers, credentials, effectiveDirtyIds, timestamp);

  const batch = writeBatch(database);
  for (const player of deletedPlayers) {
    batch.delete(doc(database, "players", player["management-id"]));
  }
  for (const player of resolvedPlayers) {
    if (effectiveDirtyIds.has(player["management-id"])) {
      const storedPlayer = { ...player };
      if (!storedPlayer["created-by-uid"]) {
        delete storedPlayer["created-by-uid"];
      }
      batch.set(doc(database, "players", player["management-id"]), storedPlayer);
    }
  }

  const affectedUids = new Set(
    resolvedPlayers
      .filter((player) => effectiveDirtyIds.has(player["management-id"]))
      .map((player) => player["firebase-uid"])
      .filter(Boolean),
  );
  for (const firebaseUid of affectedUids) {
    const account = accountForUid(resolvedPlayers, firebaseUid, timestamp);
    if (account) {
      batch.set(doc(database, "accounts", firebaseUid), account);
    }
  }

  await batch.commit();
  return resolvedPlayers.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}
