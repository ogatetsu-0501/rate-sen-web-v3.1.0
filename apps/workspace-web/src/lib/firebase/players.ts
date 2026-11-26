import { collection, doc, getDocs, getDocsFromServer, runTransaction, writeBatch } from "firebase/firestore";
import { currentTimestamp } from "@shared/date";
import type { AccountRecord, PendingLoginCredential, PlayerRecord } from "@shared/types";
import { createOrRecoverAuthUser } from "./auth";
import { getWorkspaceFirebaseClients } from "./clients";
import { canEditPlayer } from "@shared/access";
import { draftCleanupDecision, parseMasterDraft, playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import { validatePlayerMasterPublication } from "@workspace/features/publish/masterPublication";
import type { CommitPlayerMasterDraftInput } from "@workspace/features/publish/types";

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


/** 選手1件の確定と再送トークンを原子的に記録します。ID衝突時は何も書き込みません。 */
export async function commitPlayerMasterDraft(input: CommitPlayerMasterDraftInput): Promise<void> {
  const { access, draft } = input;
  const { auth, database } = getWorkspaceFirebaseClients();
  if (auth.currentUser?.uid !== access.uid || draft["draft-kind"] !== "player-drafts") {
    throw new Error("管理者ログイン・選手下書きを確認してください。");
  }
  const id = draft["target-id"];
  const token = draft.document["draft-token"];
  const draftRef = doc(database, "workspace-drafts", access.uid);
  const playerRef = doc(database, "players", id);
  await runTransaction(database, async transaction => {
    const draftSnapshot = await transaction.get(draftRef);
    const playerSnapshot = await transaction.get(playerRef);
    const active = draftSnapshot.exists() ? draftSnapshot.data() as ActiveWorkspaceDraft : undefined;
    const isMatching = active?.["draft-kind"] === "player-drafts" && active["target-id"] === id
      && !!active["is-publishing"] && draftCleanupDecision(active.document, id, draft.document) === "deleted";
    if (!isMatching || !active) throw new Error("選手の公開ロックが変更されています。");
    const { value } = parseMasterDraft(active.document, id, "player-drafts");
    if (value.kind !== "player" || !value.player) throw new Error("公開する選手を確認してください。");
    const raw = playerSnapshot.data();
    const current = raw ? normalizeStoredPlayer(raw) : undefined;
    const pendingToken = raw?.["publication-draft-token"];
    // トランザクション応答を失った場合も同じ原本を再利用し、再書込みしません。
    if (active["commit-started"]) {
      const isSameCommit = active["proposal-id"] === token && pendingToken === token
        && !!current && canEditPlayer(access, current)
        && playerDraftBaseKey(current) === playerDraftBaseKey(value.player);
      if (!isSameCommit) throw new Error("確定済み選手の内容が変更されています。公開を停止しました。");
      return;
    }
    if (pendingToken) throw new Error("別の選手公開が完了していません。");
    const player = validatePlayerMasterPublication({ access, value, current });
    // 旧マスターの拡張項目を消さないよう、既存レコードは変更対象だけを更新します。
    if (current) {
      transaction.update(playerRef, { "player-name": player["player-name"], "is-anonymous": player["is-anonymous"],
        "is-active": player["is-active"], "updated-at": player["updated-at"], "publication-draft-token": token });
    } else {
      transaction.set(playerRef, { ...player, "publication-draft-token": token });
    }
    transaction.update(draftRef, { "commit-started": true, "proposal-id": token });
  });
}
