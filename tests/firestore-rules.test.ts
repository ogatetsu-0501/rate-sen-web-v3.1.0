import { readFile } from "node:fs/promises";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const PROJECT_ID = "rate-sen-v31-rules-test";
const CONTROL_UID = "control-uid";
const PLAYER_UID = "player-uid";
const DISABLED_UID = "disabled-uid";
const OTHER_UID = "other-uid";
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
        "player-name": "テスト",
      });
      await setDoc(doc(database, "private-config", "private-data"), {
        "active-key-id": "private-v1",
        keys: { "private-v1": "secret" },
      });
    });
  });

  afterAll(async () => {
    await testEnvironment.cleanup();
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

  it("有効な本人だけが自分のaccountを読める", async () => {
    const playerDatabase = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const otherDatabase = testEnvironment.authenticatedContext(OTHER_UID).firestore();
    await assertSucceeds(getDoc(doc(playerDatabase, "accounts", PLAYER_UID)));
    await assertFails(getDoc(doc(otherDatabase, "accounts", PLAYER_UID)));
  });

  it("有効な登録ユーザーは共通復号鍵を読める", async () => {
    const playerDatabase = testEnvironment.authenticatedContext(PLAYER_UID).firestore();
    const disabledDatabase = testEnvironment.authenticatedContext(DISABLED_UID).firestore();
    await assertSucceeds(getDoc(doc(playerDatabase, "private-config", "private-data")));
    await assertFails(getDoc(doc(disabledDatabase, "private-config", "private-data")));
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

  it("廃止した大会・レート・戦績コレクションにはアクセスできない", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertFails(setDoc(doc(database, "tournaments", "t-1"), { name: "廃止" }));
    await assertFails(setDoc(doc(database, "rating-state", "current"), { players: {} }));
    await assertFails(setDoc(doc(database, "accounts", PLAYER_UID, "history-chunks", "chunk-0001"), {
      tournaments: [],
    }));
  });

  it("ブラウザから管理者許可一覧を書き換えられない", async () => {
    const database = testEnvironment.authenticatedContext(CONTROL_UID).firestore();
    await assertFails(setDoc(doc(database, "control-users", OTHER_UID), {
      enabled: true,
    }));
  });
});
