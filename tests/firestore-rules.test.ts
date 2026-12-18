import { readFile } from "node:fs/promises";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteField,
  doc,
  getDoc,
  deleteDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// 本番プロジェクトを参照しないローカルEmulator専用のIDです。
const PROJECT_ID = "demo-beyrate-rules-test";
const CONTROL_UID = "control-uid";
const PLAYER_UID = "player-uid";
const DISABLED_UID = "disabled-uid";
const OTHER_UID = "other-uid";
const FIRST_SETUP_UID = "first-setup-uid";
const ATTACKER_UID = "attacker-uid";
let testEnvironment: RulesTestEnvironment;

describe("Firestore Security Rules", () => {
  beforeAll(async () => {
    const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
    testEnvironment = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: "127.0.0.1",
        port: 8080,
        rules,
      },
    });
  });

  beforeEach(async () => {
    await testEnvironment.clearFirestore();
    await testEnvironment.withSecurityRulesDisabled(async (context) => {
      const database = context.firestore();
      await setDoc(doc(database, "control-users", CONTROL_UID), { enabled: true });
      await setDoc(doc(database, "control-users", "organizer-uid"), { enabled: true, role: "admin" });
      await setDoc(doc(database, "accounts", PLAYER_UID), {
        enabled: true,
        "player-id": "0001",
      });
      await setDoc(doc(database, "accounts", DISABLED_UID), {
        enabled: false,
        "player-id": "0002",
      });
      await setDoc(doc(database, "players", "0001"), {
        "management-id": "0001",
        "player-name": "兄",
        "login-id": "issued-user",
        "firebase-uid": PLAYER_UID,
        "is-login-enabled": true,
      });
      await setDoc(doc(database, "players", "0006"), {
        "management-id": "0006",
        "player-name": "弟",
        "login-id": "issued-user",
        "firebase-uid": PLAYER_UID,
        "is-login-enabled": true,
      });
      await setDoc(doc(database, "players", "0003"), {
        "management-id": "0003",
        "player-name": "初回設定A",
        "login-id": "first-user",
        "firebase-uid": "",
        "is-login-enabled": true,
        "updated-at": "2026-10-09T00:00:00.000Z",
      });
      await setDoc(doc(database, "players", "0005"), {
        "management-id": "0005",
        "player-name": "初回設定B",
        "login-id": "first-user",
        "firebase-uid": "",
        "is-login-enabled": true,
        "updated-at": "2026-10-09T00:00:00.000Z",
      });
      await setDoc(doc(database, "players", "0004"), {
        "management-id": "0004",
        "player-name": "無効",
        "login-id": "disabled-first-user",
        "firebase-uid": "",
        "is-login-enabled": false,
        "updated-at": "2026-10-09T00:00:00.000Z",
      });
      await setDoc(doc(database, "private-config", "private-data"), {
        "active-key-id": "private-v1",
        keys: { "private-v1": "secret" },
      });
    });
  });

  afterAll(async () => {
    await testEnvironment?.cleanup();
  });

  it("認証専用モード未切替の旧Firebase版では通常管理者の既存読取りを維持する", async () => {
    await testEnvironment.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db, "players", "0010"), { "management-id": "0010", "created-by-uid": "organizer-uid" });
      await setDoc(doc(db, "accounts", "owned-account"), { "player-id": "0010", enabled: true });
    });
    const organizer = testEnvironment.authenticatedContext("organizer-uid").firestore();
    await assertSucceeds(getDocs(collection(organizer, "players")));
    await assertSucceeds(getDoc(doc(organizer, "accounts", "owned-account")));
  });

  it("大会一時保存は有効な本人管理者だけが読み書きできる", async () => {
    const owner = testEnvironment.authenticatedContext("organizer-uid").firestore();
    const other = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    const player = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const anonymous = testEnvironment.unauthenticatedContext().firestore();
    const reference = (database: typeof owner) => doc(database, "workspace-drafts", "organizer-uid", "tournament-drafts", "t-1");
    const value = {
      version: 1, "tournament-id": "t-1", "base-revision": 1,
      "draft-token": "00000000-0000-4000-8000-000000000000",
      "saved-at": "2026-11-25T00:00:00.000Z", payload: "{}",
    };
    await assertSucceeds(setDoc(reference(owner), value));
    await assertSucceeds(getDoc(reference(owner)));
    await assertSucceeds(getDocs(collection(owner, "workspace-drafts", "organizer-uid", "tournament-drafts")));
    await assertFails(getDoc(reference(other)));
    await assertFails(setDoc(reference(other), value));
    await assertFails(deleteDoc(reference(other)));
    await assertFails(getDoc(reference(player)));
    await assertFails(getDoc(reference(anonymous)));
    await assertFails(setDoc(reference(owner), { ...value, "tournament-id": "wrong" }));
    await assertFails(setDoc(reference(owner), { ...value, extra: "not-allowed" }));
    await assertSucceeds(deleteDoc(reference(owner)));
  });

  it("マスター下書きは本人と管理者種別で分離する", async () => {
    const admin = testEnvironment.authenticatedContext("organizer-uid").firestore();
    const superAdmin = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    const player = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const value = { version: 1, "record-id": "p1", "base-revision": 1,
      "draft-token": "00000000-0000-4000-8000-000000000000", "saved-at": "2026-11-25T00:00:00.000Z", payload: "{}" };
    const playerRef = (db: typeof admin) => doc(db, "workspace-drafts", "organizer-uid", "player-drafts", "p1");
    await assertSucceeds(setDoc(playerRef(admin), value));
    await assertSucceeds(getDoc(playerRef(admin)));
    await assertFails(getDoc(playerRef(superAdmin)));
    await assertFails(getDoc(playerRef(player)));
    await assertFails(setDoc(doc(admin, "workspace-drafts", "organizer-uid", "parts-drafts", "master"), { ...value, "record-id": "master" }));
    await assertFails(setDoc(doc(admin, "workspace-drafts", "organizer-uid", "notice-drafts", "p1"), value));
    await assertFails(setDoc(doc(admin, "workspace-drafts", "organizer-uid", "unknown-drafts", "p1"), value));
    await assertSucceeds(setDoc(doc(superAdmin, "workspace-drafts", CONTROL_UID, "parts-drafts", "master"), { ...value, "record-id": "master" }));
    await assertSucceeds(setDoc(doc(superAdmin, "workspace-drafts", CONTROL_UID, "notice-drafts", "p1"), value));
    await assertFails(setDoc(doc(superAdmin, "workspace-drafts", CONTROL_UID, "parts-drafts", "wrong"), { ...value, "record-id": "wrong" }));
  });

  it("選手確定トークンは固定下書きと一括登録し、公開完了まで他の書込みを拒否する", async () => {
    const admin = testEnvironment.authenticatedContext("organizer-uid").firestore();
    const other = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    const token = "00000000-0000-4000-8000-000000000099";
    const draft = doc(admin, "workspace-drafts", "organizer-uid");
    const player = doc(admin, "players", "new-player");
    const value = { "management-id": "new-player", "created-by-uid": "organizer-uid", "player-name": "新規",
      "publication-draft-token": token };
    await assertFails(setDoc(player, value));
    await assertSucceeds(setDoc(draft, { "draft-kind": "player-drafts", "target-id": "new-player",
      "is-publishing": true, "commit-started": false, document: { version: 1, "record-id": "new-player",
        "base-revision": 1, "draft-token": token, "saved-at": "2026-11-26T00:00:00Z", payload: "{}" } }));
    const commit = writeBatch(admin);
    commit.set(player, value);
    commit.update(draft, { "commit-started": true, "proposal-id": token });
    await assertSucceeds(commit.commit());
    await assertFails(setDoc(doc(other, "players", "new-player"), { "player-name": "別管理者" }, { merge: true }));
    await assertFails(deleteDoc(doc(other, "players", "new-player")));
    await assertFails(deleteDoc(draft));
    const cleanup = writeBatch(admin);
    cleanup.update(player, { "publication-draft-token": deleteField() });
    cleanup.delete(draft);
    await assertSucceeds(cleanup.commit());
    await assertSucceeds(setDoc(doc(other, "players", "new-player"), { "player-name": "解除後" }, { merge: true }));
  });

  it("未ログイン利用者はFirestore内部データを読めない", async () => {
    const database = testEnvironment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(database, "players", "0001")));
    await assertFails(getDoc(doc(database, "private-config", "private-data")));
  });

  it("許可された管理者だけが選手マスターを読み書きできる", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertSucceeds(getDoc(doc(database, "players", "0001")));
    await assertSucceeds(setDoc(doc(database, "players", "0002"), {
      "management-id": "0002",
      "player-name": "追加",
    }));
  });

  it("本人のaccountは初回設定前・無効状態でも単一GETでき、他人は読めない", async () => {
    const playerDatabase = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const otherDatabase = testEnvironment.authenticatedContext(OTHER_UID).firestore();
    await assertSucceeds(getDoc(doc(playerDatabase, "accounts", PLAYER_UID)));
    await assertFails(getDoc(doc(otherDatabase, "accounts", PLAYER_UID)));
    const missing = await assertSucceeds(getDoc(doc(otherDatabase, "accounts", OTHER_UID)));
    expect(missing.exists()).toBe(false);
    const disabledDatabase = testEnvironment.authenticatedContext(DISABLED_UID).firestore();
    const disabled = await assertSucceeds(getDoc(doc(disabledDatabase, "accounts", DISABLED_UID)));
    expect(disabled.data()?.enabled).toBe(false);
    await assertFails(getDocs(collection(disabledDatabase, "accounts")));
    await assertFails(setDoc(doc(disabledDatabase, "accounts", DISABLED_UID), {
      "player-id": "0002", enabled: true, "updated-at": "2026-11-01T00:00:00Z",
    }));
  });

  it("有効な登録ユーザーは共通復号鍵を読める", async () => {
    const playerDatabase = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const disabledDatabase = testEnvironment.authenticatedContext(DISABLED_UID).firestore();
    await assertSucceeds(getDoc(doc(playerDatabase, "private-config", "private-data")));
    await assertFails(getDoc(doc(disabledDatabase, "private-config", "private-data")));
  });

  it("同じUIDに紐づく複数ブレーダーを本人が取得できる", async () => {
    const database = testEnvironment.authenticatedContext(PLAYER_UID, {
      email: "issued-user@rate-sen.invalid",
    }).firestore();
    const snapshot = await assertSucceeds(getDocs(query(
      collection(database, "players"),
      where("firebase-uid", "==", PLAYER_UID),
      where("is-login-enabled", "==", true),
    )));
    expect(snapshot.size).toBe(2);
  });

  it("通常ユーザーは選手・鍵を書き換えられない", async () => {
    const database = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    await assertFails(setDoc(doc(database, "players", "0001"), {
      "management-id": "0001",
      "player-name": "改ざん",
    }));
    await assertFails(setDoc(doc(database, "private-config", "private-data"), {
      keys: {},
    }));
  });

  it("初回設定中は同じlogin-idの複数ブレーダーを取得できる", async () => {
    const database = testEnvironment.authenticatedContext(FIRST_SETUP_UID, {
      email: "first-user@rate-sen.invalid",
    }).firestore();

    const snapshot = await assertSucceeds(getDocs(query(
      collection(database, "players"),
      where("login-id", "==", "first-user"),
    )));
    expect(snapshot.size).toBe(2);
    await assertFails(getDoc(doc(database, "players", "0001")));
  });

  it("初回設定中は同じlogin-idの複数ブレーダーを1UIDへ一括紐付けできる", async () => {
    const database = testEnvironment.authenticatedContext(FIRST_SETUP_UID, {
      email: "first-user@rate-sen.invalid",
    }).firestore();
    const batch = writeBatch(database);
    for (const playerId of ["0003", "0005"]) {
      batch.update(doc(database, "players", playerId), {
        "firebase-uid": FIRST_SETUP_UID,
        "updated-at": "2026-10-09T01:00:00.000Z",
      });
    }
    batch.set(doc(database, "accounts", FIRST_SETUP_UID), {
      "player-id": "0003",
      enabled: true,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });

    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(database, "accounts", FIRST_SETUP_UID)));
  });

  it("初回設定は未作成accountをトランザクションで読み、同じUIDで安全に再試行できる", async () => {
    const database = testEnvironment.authenticatedContext(FIRST_SETUP_UID, {
      email: "first-user@rate-sen.invalid",
    }).firestore();
    const accountRef = doc(database, "accounts", FIRST_SETUP_UID);
    const first = doc(database, "players", "0003");
    const second = doc(database, "players", "0005");
    const timestamp = "2026-11-01T00:00:00Z";
    async function claim() {
      await runTransaction(database, async transaction => {
        const account = await transaction.get(accountRef);
        const players = await Promise.all([transaction.get(first), transaction.get(second)]);
        for (const player of players) {
          if (!player.data()?.["firebase-uid"]) transaction.update(player.ref, {
            "firebase-uid": FIRST_SETUP_UID, "updated-at": timestamp,
          });
        }
        if (!account.exists()) transaction.set(accountRef, {
          "player-id": "0003", enabled: true, "updated-at": timestamp,
        });
      });
    }
    await assertSucceeds(claim());
    await assertSucceeds(claim());
    const account = await assertSucceeds(getDoc(accountRef));
    expect(account.data()).toEqual({ "player-id": "0003", enabled: true, "updated-at": timestamp });
  });

  describe("認証専用モード", () => {
    const writerUid = "auth-writer";
    const date = "2026-11-01T00:00:00Z";
    const player = (id: string, uid = "") => ({
      "management-id": id, "created-by-uid": "organizer-uid", "login-id": "managed-user",
      "firebase-uid": uid, "is-login-enabled": true, "updated-at": date,
    });

    beforeEach(async () => {
      await testEnvironment.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, "system-config", "player-auth-mode"), { "writer-uid": writerUid, phase: "active" });
        await setDoc(doc(db, "system-config", "player-auth-registry"), { "player-ids": ["0010", "0011"], "last-added-id": "" });
        await setDoc(doc(db, "players", "0010"), player("0010", "managed-uid"));
        await setDoc(doc(db, "players", "0011"), player("0011"));
        await setDoc(doc(db, "accounts", "managed-uid"), { "player-id": "0010", enabled: true, "updated-at": date });
      });
    });

    it("通常管理者もスーパー管理者も認証原本を直接編集・削除できない", async () => {
      for (const uid of ["organizer-uid", CONTROL_UID]) {
        const db = testEnvironment.authenticatedContext(uid).firestore();
        const readPlayer = getDoc(doc(db, "players", "0010"));
        if (uid === CONTROL_UID) await assertSucceeds(readPlayer);
        else await assertFails(readPlayer);
        await assertFails(setDoc(doc(db, "players", "0010"), { "is-login-enabled": false }, { merge: true }));
        await assertFails(setDoc(doc(db, "players", "0012"), player("0012")));
        await assertFails(deleteDoc(doc(db, "players", "0010")));
        await assertFails(setDoc(doc(db, "accounts", "managed-uid"), { enabled: false }, { merge: true }));
        await assertFails(deleteDoc(doc(db, "accounts", "managed-uid")));
        await assertFails(setDoc(doc(db, "system-config", "player-auth-mode"), { "writer-uid": uid }));
        await assertFails(deleteDoc(doc(db, "system-config", "player-auth-mode")));
      }
    });

    it("認証専用モードの通常管理者は担当内外の認証原本を直接取得できない", async () => {
      const organizer = testEnvironment.authenticatedContext("organizer-uid").firestore();
      const superAdmin = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
      // 管理者権限による取得はスーパー管理者と専用Workerだけに限定します。
      await assertFails(getDoc(doc(organizer, "players", "0010")));
      await assertFails(getDoc(doc(organizer, "players", "0001")));
      await assertFails(getDocs(collection(organizer, "players")));
      await assertFails(getDocs(query(collection(organizer, "players"), where("created-by-uid", "==", "organizer-uid"))));
      await assertFails(getDoc(doc(organizer, "accounts", "managed-uid")));
      await assertFails(getDocs(collection(organizer, "accounts")));
      await assertSucceeds(getDocs(collection(superAdmin, "players")));
      await assertSucceeds(getDocs(collection(superAdmin, "accounts")));
      await assertFails(getDoc(doc(organizer, "system-config", "player-auth-registry")));
    });

    it("管理者も本人ログインとしては自分の認証紐付けを取得できる", async () => {
      await testEnvironment.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, "players", "0010"), {
          ...player("0010", "organizer-uid"), "login-id": "organizer-login",
        });
        await setDoc(doc(db, "accounts", "organizer-uid"), {
          "player-id": "0010", enabled: true, "updated-at": date,
        });
      });
      const organizer = testEnvironment.authenticatedContext("organizer-uid", {
        email: "organizer-login@rate-sen.invalid",
      }).firestore();
      await assertSucceeds(getDoc(doc(organizer, "accounts", "organizer-uid")));
      const linked = await assertSucceeds(getDocs(query(collection(organizer, "players"),
        where("firebase-uid", "==", "organizer-uid"), where("is-login-enabled", "==", true))));
      expect(linked.docs.map(item => item.id)).toEqual(["0010"]);
      await assertFails(getDoc(doc(organizer, "players", "0011")));
      await assertFails(getDocs(collection(organizer, "players")));
    });

    it("本人初回設定用のログインID検索と既存アカウントの戦績用検索を維持する", async () => {
      const linked = testEnvironment.authenticatedContext("managed-uid", { email: "managed-user@rate-sen.invalid" }).firestore();
      const own = await assertSucceeds(getDocs(query(collection(linked, "players"),
        where("firebase-uid", "==", "managed-uid"), where("is-login-enabled", "==", true))));
      expect(own.docs.map(item => item.id)).toEqual(["0010"]);
      const shared = await assertSucceeds(getDocs(query(collection(linked, "players"), where("login-id", "==", "managed-user"))));
      expect(shared.docs.map(item => item.id).sort()).toEqual(["0010", "0011"]);
      await assertFails(getDoc(doc(linked, "players", "0001")));
      await assertFails(getDocs(collection(linked, "players")));
    });

    it("専用UIDとクレームを要求し、既発行UIDや所有者・表示情報の改変を拒否する", async () => {
      const noClaim = testEnvironment.authenticatedContext(writerUid).firestore();
      const wrongUid = testEnvironment.authenticatedContext("other-writer", { "player-auth-writer": true }).firestore();
      for (const db of [noClaim, wrongUid]) {
        await assertFails(getDoc(doc(db, "players", "0010")));
        await assertFails(getDoc(doc(db, "system-config", "player-auth-mode")));
        await assertFails(setDoc(doc(db, "players", "0012"), player("0012")));
      }
      const db = testEnvironment.authenticatedContext(writerUid, { "player-auth-writer": true }).firestore();
      await assertSucceeds(getDoc(doc(db, "system-config", "player-auth-mode")));
      await assertFails(setDoc(doc(db, "system-config", "player-auth-mode"), { "writer-uid": "other" }));
      await assertSucceeds(getDocs(collection(db, "players")));
      await assertSucceeds(getDocs(collection(db, "accounts")));
      await assertFails(getDoc(doc(db, "private-config", "private-data")));
      await assertFails(setDoc(doc(db, "players", "0012"), { ...player("0012"), "player-name": "表示情報" }));
      const registry = doc(db, "system-config", "player-auth-registry");
      await assertSucceeds(getDoc(registry));
      await assertSucceeds(getDoc(doc(db, "control-users", "organizer-uid")));
      await assertFails(getDocs(collection(db, "control-users")));
      await assertFails(setDoc(doc(db, "players", "0012"), player("0012")));
      await assertFails(setDoc(registry, { "player-ids": ["0010", "0011", "0012"], "last-added-id": "0012" }));
      const registration = writeBatch(db);
      registration.set(doc(db, "players", "0012"), player("0012"));
      registration.set(registry, { "player-ids": ["0010", "0011", "0012"], "last-added-id": "0012" });
      await assertSucceeds(registration.commit());
      await assertFails(deleteDoc(registry));
      await assertFails(setDoc(registry, { "player-ids": ["0012"], "last-added-id": "0012" }));
      await assertFails(setDoc(doc(db, "players", "0010"), { "created-by-uid": "other" }, { merge: true }));
      await assertFails(setDoc(doc(db, "players", "0010"), { "firebase-uid": "other" }, { merge: true }));
      await assertFails(setDoc(doc(db, "players", "0010"), { "login-id": "other" }, { merge: true }));
      await assertFails(deleteDoc(doc(db, "players", "0010")));
      await assertFails(setDoc(doc(db, "accounts", "managed-uid"), { "player-id": "0011" }, { merge: true }));
      await assertFails(setDoc(doc(db, "control-users", writerUid), { role: "super-admin", enabled: true }));
      const batch = writeBatch(db);
      batch.update(doc(db, "players", "0010"), { "is-login-enabled": false, "updated-at": date });
      batch.update(doc(db, "accounts", "managed-uid"), { enabled: false, "updated-at": date });
      await assertSucceeds(batch.commit());
    });

    it("移行照合中は専用Workerと本人の認証書込みを止め、既存の本人読取りを維持する", async () => {
      await testEnvironment.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, "system-config", "player-auth-mode"), { "writer-uid": writerUid, phase: "migration-pending" });
        await setDoc(doc(db, "players", "0020"), { ...player("0020"), "login-id": "fresh-user" });
      });
      const writer = testEnvironment.authenticatedContext(writerUid, { "player-auth-writer": true }).firestore();
      await assertSucceeds(getDoc(doc(writer, "system-config", "player-auth-mode")));
      await assertFails(getDoc(doc(writer, "system-config", "player-auth-registry")));
      await assertFails(getDoc(doc(writer, "players", "0010")));
      await assertFails(getDocs(collection(writer, "accounts")));
      await assertFails(setDoc(doc(writer, "system-config", "player-auth-mode"), { phase: "active" }, { merge: true }));
      await assertFails(setDoc(doc(writer, "players", "0010"), { "is-login-enabled": false }, { merge: true }));
      const linked = testEnvironment.authenticatedContext("managed-uid", { email: "managed-user@rate-sen.invalid" }).firestore();
      await assertSucceeds(getDoc(doc(linked, "players", "0010")));
      await assertFails(setDoc(doc(linked, "players", "0011"), { "firebase-uid": "managed-uid" }, { merge: true }));
      const fresh = testEnvironment.authenticatedContext("fresh-uid", { email: "fresh-user@rate-sen.invalid" }).firestore();
      const batch = writeBatch(fresh);
      batch.update(doc(fresh, "players", "0020"), { "firebase-uid": "fresh-uid", "updated-at": date });
      batch.set(doc(fresh, "accounts", "fresh-uid"), { "player-id": "0020", enabled: true, "updated-at": date });
      await assertFails(batch.commit());
    });

    it("本人の初回設定を維持し、無効アカウントからの紐付けを拒否する", async () => {
      await testEnvironment.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, "players", "0020"), { ...player("0020"), "login-id": "fresh-user" });
        await setDoc(doc(db, "accounts", "managed-uid"), { "player-id": "0010", enabled: false, "updated-at": date });
      });
      const fresh = testEnvironment.authenticatedContext("fresh-uid", { email: "fresh-user@rate-sen.invalid" }).firestore();
      const batch = writeBatch(fresh);
      batch.update(doc(fresh, "players", "0020"), { "firebase-uid": "fresh-uid", "updated-at": date });
      batch.set(doc(fresh, "accounts", "fresh-uid"), { "player-id": "0020", enabled: true, "updated-at": date });
      await assertSucceeds(batch.commit());
      const disabled = testEnvironment.authenticatedContext("managed-uid", { email: "managed-user@rate-sen.invalid" }).firestore();
      await assertFails(setDoc(doc(disabled, "players", "0011"), { "firebase-uid": "managed-uid", "updated-at": date }, { merge: true }));
      await assertFails(setDoc(doc(disabled, "accounts", "managed-uid"), { enabled: true }, { merge: true }));
    });
  });

  it("別のlogin-idでは初回設定対象を横取りできない", async () => {
    const database = testEnvironment.authenticatedContext(ATTACKER_UID, {
      email: "other-user@rate-sen.invalid",
    }).firestore();
    const batch = writeBatch(database);
    batch.update(doc(database, "players", "0003"), {
      "firebase-uid": ATTACKER_UID,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });
    batch.set(doc(database, "accounts", ATTACKER_UID), {
      "player-id": "0003",
      enabled: true,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });

    await assertFails(batch.commit());
  });

  it("初回設定時でも選手名などは変更できない", async () => {
    const database = testEnvironment.authenticatedContext(FIRST_SETUP_UID, {
      email: "first-user@rate-sen.invalid",
    }).firestore();
    const batch = writeBatch(database);
    batch.update(doc(database, "players", "0003"), {
      "firebase-uid": FIRST_SETUP_UID,
      "player-name": "改ざん",
      "updated-at": "2026-10-09T01:00:00.000Z",
    });
    batch.set(doc(database, "accounts", FIRST_SETUP_UID), {
      "player-id": "0003",
      enabled: true,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });

    await assertFails(batch.commit());
  });

  it("ログイン無効の選手は初回設定できない", async () => {
    const database = testEnvironment.authenticatedContext(FIRST_SETUP_UID, {
      email: "disabled-first-user@rate-sen.invalid",
    }).firestore();
    const batch = writeBatch(database);
    batch.update(doc(database, "players", "0004"), {
      "firebase-uid": FIRST_SETUP_UID,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });
    batch.set(doc(database, "accounts", FIRST_SETUP_UID), {
      "player-id": "0004",
      enabled: true,
      "updated-at": "2026-10-09T01:00:00.000Z",
    });

    await assertFails(batch.commit());
  });

  it("廃止した大会・レート・戦績コレクションにはアクセスできない", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertFails(setDoc(doc(database, "tournaments", "t-1"), { name: "廃止" }));
    await assertFails(setDoc(doc(database, "rating-state", "current"), { players: {} }));
    await assertFails(setDoc(doc(database, "accounts", PLAYER_UID, "history-chunks", "chunk-0001"), {
      tournaments: [],
    }));
  });

  it("既存選手に紐づく有効なログインアカウントだけに管理者権限を付与できる", async () => {
    const organizerDatabase = testEnvironment.authenticatedContext("organizer-uid").firestore();
    const superDatabase = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    const validGrant = {
      enabled: true,
      role: "admin",
      "player-id": "0001",
      "login-id": "issued-user",
    };
    // 同じ選手アカウントへの昇格は通常管理者には許可しません。
    await assertFails(setDoc(doc(organizerDatabase, "control-users", PLAYER_UID), validGrant));
    await assertSucceeds(setDoc(doc(superDatabase, "control-users", PLAYER_UID), validGrant));

    // 選手ID・UIDの関係を維持し、別の選手へ付け替える更新は禁止します。
    await assertFails(setDoc(doc(superDatabase, "control-users", PLAYER_UID), {
      ...validGrant,
      "player-id": "0006",
    }));
    await assertFails(setDoc(doc(superDatabase, "control-users", CONTROL_UID), {
      enabled: false, role: "admin",
    }));
  });

  it("選手未紐付け・UID不一致・ログイン無効のアカウントには権限を発行できない", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertFails(setDoc(doc(database, "control-users", OTHER_UID), {
      enabled: true,
      role: "admin",
      "player-id": "0001",
      "login-id": "issued-user",
    }));
    await assertFails(setDoc(doc(database, "control-users", DISABLED_UID), {
      enabled: true,
      role: "admin",
      "player-id": "0002",
      "login-id": "disabled-first-user",
    }));
    await assertFails(setDoc(doc(database, "control-users", PLAYER_UID), {
      enabled: true,
      role: "admin",
      "player-id": "0001",
      "login-id": "spoofed-login",
    }));
  });

  it("移行前に作成されたスーパー管理者のロール変更は従来どおり実行できる", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertSucceeds(setDoc(doc(database, "control-users", "organizer-uid"), {
      enabled: true,
      role: "super-admin",
    }));
  });

  it("通常管理者は自分の選手だけを変更し、他の管理者の選手は閲覧専用", async () => {
    const organizerDatabase = testEnvironment.authenticatedContext("organizer-uid").firestore();
    await assertSucceeds(getDoc(doc(organizerDatabase, "players", "0001")));
    await assertSucceeds(setDoc(doc(organizerDatabase, "players", "0010"), {
      "management-id": "0010",
      "player-name": "管理者Aが登録",
      "created-by-uid": "organizer-uid",
    }));
    await assertSucceeds(setDoc(doc(organizerDatabase, "players", "0010"), {
      "management-id": "0010",
      "player-name": "管理者Aが更新",
      "created-by-uid": "organizer-uid",
    }));
    await assertFails(setDoc(doc(organizerDatabase, "players", "0001"), {
      "management-id": "0001",
      "player-name": "無断変更",
    }));
    await assertFails(setDoc(doc(organizerDatabase, "players", "0010"), {
      "management-id": "0010",
      "player-name": "作成者すり替え",
      "created-by-uid": CONTROL_UID,
    }));
  });

  it("通常管理者は暗号鍵を変更できず、スーパー管理者は変更できる", async () => {
    const organizerDatabase = testEnvironment.authenticatedContext("organizer-uid").firestore();
    const superDatabase = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertFails(setDoc(doc(organizerDatabase, "private-config", "private-data"), {
      keys: {},
    }));
    await assertSucceeds(setDoc(doc(superDatabase, "private-config", "private-data"), {
      keys: {},
    }));
  });
  it("廃止済みの旧詳細対戦投稿は認証移行状態に関係なく読み書きできない", async () => {
    const database = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const admin = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    const events = Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" }));
    const entry = {
      version: 1,
      "owner-id": PLAYER_UID,
      "left-bey": { parts: ["Bl-1", "Ra-1", "Bi-1"] },
      "right-bey": { parts: ["Bl-2", "Ra-2", "Bi-2"] },
      events,
      "created-at": "2026-11-09T00:00:00.000Z",
    };

    // 旧データが残っている場合でも、クライアントからの読み書きは許可しません。
    await testEnvironment.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), "battle-analysis-batches", "existing"), entry);
    });
    for (const phase of ["not-migrated", "migration-pending", "active"]) {
      if (phase !== "not-migrated") {
        await testEnvironment.withSecurityRulesDisabled(async context => {
          await setDoc(doc(context.firestore(), "system-config", "player-auth-mode"), {
            "writer-uid": "writer-uid", phase,
          });
        });
      }
      const existing = doc(database, "battle-analysis-batches", "existing");
      await assertFails(getDoc(existing));
      await assertFails(getDocs(collection(database, "battle-analysis-batches")));
      await assertFails(getDoc(doc(admin, "battle-analysis-batches", "existing")));
      await assertFails(getDocs(collection(admin, "battle-analysis-batches")));
      await assertFails(setDoc(doc(database, "battle-analysis-batches", "new"), entry));
      await assertFails(setDoc(existing, { ...entry, "created-at": "2026-12-04T00:00:00.000Z" }));
      await assertFails(deleteDoc(existing));
      await assertFails(setDoc(doc(admin, "battle-analysis-batches", "admin-new"), { ...entry, "owner-id": CONTROL_UID }));
      await assertFails(deleteDoc(doc(admin, "battle-analysis-batches", "existing")));
    }
  });

  it("詳細対戦分析の記録は未ログイン・無効アカウントからアクセスできない", async () => {
    const guestDatabase = testEnvironment.unauthenticatedContext().firestore();
    const disabledDatabase = testEnvironment.authenticatedContext(DISABLED_UID).firestore();
    await assertFails(getDocs(collection(guestDatabase, "battle-analysis-batches")));
    await assertFails(getDocs(collection(disabledDatabase, "battle-analysis-batches")));
  });

});
