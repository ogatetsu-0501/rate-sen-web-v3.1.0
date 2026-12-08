import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readStaticCatalog, readCatalogAsset } from "./storage/static-data-catalog.mjs";
import { loadStaticPlayerOriginals, assertStaticPlayerMaster } from "./players/static-player-master.mjs";
import { openAdminAsset } from "./admin/static-admin-crypto.mjs";
import { planPlayerAuthMigration } from "./migration/player-auth-migration.mjs";

const PROJECT_ID = "beyrate-prod";
const STATE_PATH = "/data/admin/publication-state.json";
const EMAIL_DOMAIN = "@rate-sen.invalid";
const AUTH_LOOKUP_SIZE = 100;

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

/** 必須引数だけを受け付け、実際に書き込むモードは提供しません。 */
export function parsePlayerAuthMigrationArgs(args) {
  const [staticDir, revisionText, digest, adminKeysPath, serviceAccountPath, sdkDir] = args;
  const revision = Number(revisionText);
  const valid = args.length === 6 && args.every(Boolean) && /^\d+$/.test(revisionText)
    && Number.isSafeInteger(revision) && revision >= 1 && /^[a-f0-9]{64}$/.test(digest);
  if (!valid) throw new Error("Usage: node player-auth-migration-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir>");
  return { staticDir, revision, digest, adminKeysPath, serviceAccountPath, sdkDir };
}

/** 確定配信の照合値を基準に、手元の暗号化静的バックアップを検証します。 */
export async function loadVerifiedStaticPlayers(options) {
  const keys = await readJson(options.adminKeysPath);
  const assets = { async fetch(request) {
    const path = new URL(request.url).pathname;
    return new Response(await readFile(join(resolve(options.staticDir), path.slice(1)), "utf8"));
  } };
  const catalog = await readStaticCatalog(assets, { revision: options.revision, "catalog-digest": options.digest });
  const players = await loadStaticPlayerOriginals(assets, catalog, keys);
  const { text: publicText } = await readCatalogAsset(assets, catalog, "/data/players.json");
  const { text: stateText } = await readCatalogAsset(assets, catalog, STATE_PATH);
  const state = await openAdminAsset(STATE_PATH, stateText, keys);
  if (state?.version !== 1) throw new Error("確定済み計算属性が不正です。");
  assertStaticPlayerMaster(JSON.parse(publicText), state["calculation-players"], players);
  return players;
}

/** Authでは対象ログインIDとUIDだけを検索し、無関係な利用者一覧を取得しません。 */
export async function loadMigrationAuthUsers(auth, players) {
  const uids = new Set();
  const emails = new Set();
  for (const { data } of players) {
    if (typeof data["firebase-uid"] === "string" && data["firebase-uid"]) uids.add(data["firebase-uid"]);
    if (typeof data["login-id"] === "string" && data["login-id"]) emails.add(data["login-id"] + EMAIL_DOMAIN);
  }
  const identifiers = [...[...uids].map(uid => ({ uid })), ...[...emails].map(email => ({ email }))];
  const users = new Map();
  for (let offset = 0; offset < identifiers.length; offset += AUTH_LOOKUP_SIZE) {
    const result = await auth.getUsers(identifiers.slice(offset, offset + AUTH_LOOKUP_SIZE));
    for (const user of result.users) {
      // パスワードハッシュ、電話番号、カスタムクレームは保存・出力しません。
      const record = { uid: user.uid, email: user.email, disabled: user.disabled };
      const previous = users.get(user.uid);
      if (previous && (previous.email !== record.email || previous.disabled !== record.disabled)) {
        throw new Error("Firebase Authの照合中に変更が発生しました。");
      }
      users.set(user.uid, record);
    }
  }
  return [...users.values()];
}

export function snapshotRows(snapshot) {
  return snapshot.docs.map(document => ({ id: document.id, data: document.data(),
    "update-time": document.updateTime.seconds + ":" + document.updateTime.nanoseconds }));
}

/** ローカル移行CLIだけが管理SDKを使用します。Workerへ管理SDK鍵は渡しません。 */
export async function withMigrationFirebase(options, operation) {
  const account = await readJson(options.serviceAccountPath);
  if (account.project_id !== PROJECT_ID) throw new Error("対象Firebaseプロジェクトが一致しません。");
  const require = createRequire(join(resolve(options.sdkDir), "package.json"));
  const { initializeApp, cert, deleteApp } = require("firebase-admin/app");
  const { getFirestore } = require("firebase-admin/firestore");
  const { getAuth } = require("firebase-admin/auth");
  const app = initializeApp({ credential: cert(account), projectId: PROJECT_ID });
  try {
    return await operation(getFirestore(app), getAuth(app));
  } finally {
    await deleteApp(app);
  }
}

/** players/accounts/切替状態は同じFirestoreトランザクションで取得します。 */
export async function readMigrationSource(db, transaction) {
  const players = snapshotRows(await transaction.get(db.collection("players")));
  const accounts = snapshotRows(await transaction.get(db.collection("accounts")));
  const mode = await transaction.get(db.doc("system-config/player-auth-mode"));
  const registry = await transaction.get(db.doc("system-config/player-auth-registry"));
  return { players, accounts, mode: mode.exists ? mode.data() : null, registry: registry.exists ? registry.data() : null };
}

async function inspectFirestore(options, staticPlayers) {
  return withMigrationFirebase(options, async (db, auth) => {
    const inspect = async () => {
      const source = await db.runTransaction(transaction => readMigrationSource(db, transaction), { readOnly: true });
      if (source.mode || source.registry) throw new Error("認証専用モードが既に有効です。移行前検証は実行できません。");
      const authUsers = await loadMigrationAuthUsers(auth, source.players);
      return planPlayerAuthMigration({ players: source.players, accounts: source.accounts,
        staticPlayers, authUsers, revision: options.revision });
    };
    const first = await inspect();
    const second = await inspect();
    if (first.report["source-digest"] !== second.report["source-digest"]) {
      throw new Error("検証中に認証原本が変更されました。再取得してください。");
    }
    return second.report;
  });
}

async function main() {
  const options = parsePlayerAuthMigrationArgs(process.argv.slice(2));
  const staticPlayers = await loadVerifiedStaticPlayers(options);
  const report = await inspectFirestore(options, staticPlayers);
  // 原本・氏名・UID・パスワードは出力しません。書き込み用ファイルも生成しません。
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // SDKの生エラーに資格情報や個人データが含まれる可能性があるため出力しません。
    console.error("認証移行のdry-runに失敗しました。設定・確定データ・認証整合性を確認してください。");
    // 原本や外部SDKのエラーに含まれる任意文字列は出力しません。
    // 引数不正時だけ固定の利用方法を返します。
    if (error instanceof Error && error.message.startsWith("Usage: node player-auth-migration-cli.mjs ")) {
      console.error("Usage: node player-auth-migration-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir>");
    }
    process.exitCode = 1;
  });
}
