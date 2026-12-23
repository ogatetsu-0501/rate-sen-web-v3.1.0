import { PublicWorkerError } from "../publication/publication-errors.mjs";
import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { uploadPreviewAssets, uploadPreparedPreviewAssets } from "./static-assets-upload.mjs";
import { writerSecretValues } from "../auth/player-auth-writer-credentials.mjs";

const SCRIPT_NAME = "beyrate-data-preview";
const API_ROOT = "https://api.cloudflare.com/client/v4";
const REQUIRED_BINDINGS = ["FIREBASE_PROJECT_ID", "ALLOWED_ORIGINS", "CF_ACCOUNT_ID", "CF_API_TOKEN"];
const LEGACY_R2_BINDINGS = Object.freeze(["TOURNAMENT_R2", "BATTLE_ANALYSIS_R2"]);
const VERSION_SETTINGS = ["compatibility_date", "compatibility_flags", "limits", "placement", "usage_model"];

/** Cloudflareの応答本文や認証情報をエラーに含めない共通クライアントです。 */
function createClient(config, fetcher) {
  const hasAccount = typeof config?.accountId === "string" && /^[0-9a-f]{32}$/i.test(config.accountId);
  if (!hasAccount || !config.apiToken) {
    throw new PublicWorkerError("Cloudflareプレビュー用の認証設定が不足しています。");
  }
  const root = API_ROOT + "/accounts/" + config.accountId + "/workers/";
  return async (path, method = "GET", body) => {
    const options = {
      method,
      headers: { authorization: "Bearer " + config.apiToken, "content-type": "application/json" },
    };
    if (body) options.body = JSON.stringify(body);
    const response = await fetcher(root + path, { ...options, redirect: "error", cache: "no-store" });
    if (!response.ok) throw new PublicWorkerError("Cloudflareバージョン操作に失敗しました (HTTP " + response.status + ")。");
    const envelope = await response.json();
    if (!envelope.success || !envelope.result) throw new PublicWorkerError("Cloudflareバージョン操作の応答が不正です。");
    return envelope.result;
  };
}

/** 段階配信中は自動更新せず、現在100%配信中の版だけを基準とします。 */
async function activeDeployment(client) {
  const result = await client("scripts/" + SCRIPT_NAME + "/deployments");
  const current = result.deployments?.[0];
  const versions = current?.versions;
  const isSingleVersion = Array.isArray(versions) && versions.length === 1 && versions[0].percentage === 100;
  if (!isSingleVersion || !hasStandardUuid(versions[0].version_id ?? "") || !hasStandardUuid(current.id ?? "")) {
    throw new PublicWorkerError("単一の配信中Workerバージョンを確認できません。");
  }
  return { deploymentId: current.id, versionId: versions[0].version_id };
}

/** 基準版のコード、ヘッダー、設定を維持し、Secretを含む全バインディングをID指定で継承します。 */
function cloneVersion(base, completionToken, revision) {
  const modules = base.modules;
  const bindings = base.bindings;
  const validModules = Array.isArray(modules) && modules.some(module => module.name === base.main_module)
    && modules.every(module => typeof module.name === "string" && typeof module.content_type === "string"
      && typeof module.content_base64 === "string");
  const hasHeaders = validModules && modules.some(module => module.name === "_headers"
    && module.content_type === "text/plain" && !!module.content_base64);
  const validBindings = Array.isArray(bindings) && bindings.every(binding => typeof binding.name === "string" && !!binding.name)
    && REQUIRED_BINDINGS.every(name => bindings.some(binding => binding.name === name));
  const assetConfig = base.assets?.config;
  const rules = assetConfig?.run_worker_first;
  const validRouting = Array.isArray(rules) && rules.length === 1 && rules[0] === "/api/*"
    && assetConfig.not_found_handling === "none";
  const hasCompatibility = typeof base.compatibility_date === "string" && !!base.compatibility_date;
  if (!hasHeaders || !validBindings || !validRouting || !hasCompatibility) {
    throw new PublicWorkerError("基準Workerのコード・ヘッダー・設定・バインディングが不足しています。");
  }

  const settings = {};
  for (const name of VERSION_SETTINGS) {
    if (Object.hasOwn(base, name)) settings[name] = base[name];
  }
  // 既存版の読み取り専用フィールドやSecretの値は新規作成リクエストへ渡しません。
  return {
    ...settings,
    main_module: base.main_module,
    modules: modules.map(module => ({
      name: module.name, content_type: module.content_type, content_base64: module.content_base64,
    })),
    bindings: bindings.map(binding => binding.type === "assets"
      ? { name: binding.name, type: "assets" }
      : { name: binding.name, type: "inherit", version_id: base.id }),
    assets: { jwt: completionToken, config: assetConfig },
    annotations: { "workers/message": "BEYRate preview publication " + revision },
  };
}

/**
 * 配信中のコードを基準に静的ファイルだけを変更した新バージョンを作成します。
 * 作成時には配信を変更しません。呼び出し元で排他制御することが前提です。
 */
export async function createPreviewAssetVersion(config, files, revision, fetcher = fetch, storedManifest) {
  return createVersion(config, revision, fetcher, () => uploadPreviewAssets(config, files, fetcher, storedManifest), (_metadata, base) => {
    if (!base.bindings.some(binding => binding.name === "TOURNAMENT_R2")) throw new PublicWorkerError("旧R2公開のバインディングが不足しています。");
  });
}

/** 新形式は全本体を読み直さず、検証済みmanifestと差分取得関数で新バージョンを作成します。 */
export async function createStaticCatalogVersion(config, prepared, revision, fetcher = fetch) {
  return createVersion(config, revision, fetcher, () => uploadPreparedPreviewAssets(config, prepared, fetcher));
}

async function createVersion(config, revision, fetcher, uploadAssets, replaceCode, verifyCreated) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new PublicWorkerError("公開リビジョンが不正です。");
  const client = createClient(config, fetcher);
  const active = await activeDeployment(client);
  // JSON形式のバージョンAPIは旧scripts APIではなくworkers APIを使用します。
  const versionPath = "workers/" + SCRIPT_NAME + "/versions";
  const base = await client(versionPath + "/" + active.versionId + "?include=modules");
  if (base.id !== active.versionId) throw new PublicWorkerError("基準Workerバージョンが一致しません。");
  // 不足設定がある場合は差分アップロードの前に停止します。
  const metadata = cloneVersion(base, "", revision);
  if (replaceCode) replaceCode(metadata, base);
  const upload = await uploadAssets();
  metadata.assets.jwt = upload.completionToken;
  const created = await client(versionPath + "?deploy=false", "POST", metadata);
  if (!hasStandardUuid(created.id ?? "") || created.id === active.versionId) {
    throw new PublicWorkerError("新規Workerバージョンを確認できません。");
  }
  if (verifyCreated) {
    const candidate = await client(versionPath + "/" + created.id + "?include=modules");
    if (candidate.id !== created.id) throw new PublicWorkerError("新規Workerバージョンが一致しません。");
    verifyCreated(candidate, metadata);
  }
  return {
    versionId: created.id,
    previousVersionId: active.versionId,
    previousDeploymentId: active.deploymentId,
    fileCount: upload.fileCount,
    uploadedCount: upload.uploadedCount,
  };
}

/** 専用認証の4 Secretだけを差し替え、コード・データ・既存のバインディングを維持します。 */
export async function createStaticWriterSecretVersion(config, prepared, revision, credentials, fetcher = fetch) {
  const values = writerSecretValues(credentials);
  return createVersion(config, revision, fetcher, () => uploadPreparedPreviewAssets(config, prepared, fetcher), (metadata, base) => {
    const required = ["PUBLICATION_COORDINATOR", "STATIC_ASSETS", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"];
    if (!required.every(name => base.bindings.some(binding => binding.name === name))) throw new PublicWorkerError("認証Secret更新に必要なバインディングが不足しています。");
    // 初回設定限定。既存の資格情報を誤って上書きしない。
    if (base.bindings.some(binding => Object.hasOwn(values, binding.name))) throw new PublicWorkerError("認証Secretが設定済みです。");
    for (const [name, value] of Object.entries(values)) metadata.bindings.push({ name, type: "secret_text", text: value });
    metadata.annotations = { "workers/message": "BEYRate preview writer secret installation (data " + revision + ")" };
  });
}

/** 専用Secretを継承したまま、認証機能の固定フラグだけを有効化します。 */
export async function createStaticAuthEnableVersion(config, prepared, revision, fetcher = fetch) {
  return createVersion(config, revision, fetcher, () => uploadPreparedPreviewAssets(config, prepared, fetcher), (metadata, base) => {
    const required = ["PUBLICATION_COORDINATOR", "STATIC_ASSETS", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"];
    const secrets = ["UID", "EMAIL", "PASSWORD", "API_KEY"].map(name => "PLAYER_AUTH_WRITER_" + name);
    if (!required.every(name => base.bindings.some(binding => binding.name === name))
      || !secrets.every(name => base.bindings.some(binding => binding.name === name && binding.type === "secret_text"))) {
      throw new PublicWorkerError("認証機能の有効化に必要な設定が不足しています。");
    }
    metadata.bindings = metadata.bindings.filter(binding => binding.name !== "STATIC_PLAYER_AUTH_ENABLED");
    metadata.bindings.push({ name: "STATIC_PLAYER_AUTH_ENABLED", type: "plain_text", text: "true" });
    metadata.annotations = { "workers/message": "BEYRate preview enable player authentication (data " + revision + ")" };
  });
}

/** コード差替え時にも、既存のヘッダーと共通設定を維持します。 */
function replaceWorkerCode(metadata, base, revision, code) {
  const required = ["PUBLICATION_COORDINATOR", "STATIC_ASSETS", "STATIC_ADMIN_KEYS", "STATIC_CODE_UPDATE_KEY", "STATIC_MIGRATION_FREEZE"];
  if (!required.every(name => base.bindings.some(binding => binding.name === name))) throw new PublicWorkerError("コード更新に必要なバインディングが不足しています。");
  if (typeof code !== "string" || !code || code.length > 2 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(code) || code.length % 4) {
    throw new PublicWorkerError("コード更新のモジュールが不正です。");
  }
  const headers = metadata.modules.find(module => module.name === "_headers");
  metadata.main_module = "entry.js";
  metadata.modules = [{ name: "entry.js", content_type: "application/javascript+module", content_base64: code }, headers];
  metadata.annotations = { "workers/message": "BEYRate preview code update (data " + revision + ")" };
}

/** コードだけを差し替え、データ・ヘッダー・設定・秘密鍵は基準配信版から継承します。 */
export async function createStaticCodeVersion(config, prepared, revision, code, fetcher = fetch) {
  return createVersion(config, revision, fetcher, () => uploadPreparedPreviewAssets(config, prepared, fetcher),
    (metadata, base) => replaceWorkerCode(metadata, base, revision, code));
}

function hasR2Binding(binding) {
  return LEGACY_R2_BINDINGS.includes(binding.name) || binding.type === "r2_bucket";
}

/** 既知の2バケットだけを解除し、想定外のR2接続は勝手に削除しません。 */
export function inspectLegacyR2Bindings(version) {
  const bindings = version?.bindings;
  const valid = Array.isArray(bindings) && bindings.every(binding => typeof binding.name === "string" && !!binding.name)
    && new Set(bindings.map(binding => binding.name)).size === bindings.length;
  if (!valid) throw new PublicWorkerError("Workerバインディングを確認できません。");
  const r2 = bindings.filter(hasR2Binding);
  if (r2.some(binding => !LEGACY_R2_BINDINGS.includes(binding.name) || binding.type !== "r2_bucket")) {
    throw new PublicWorkerError("想定外のR2バインディングがあります。");
  }
  return r2.map(binding => binding.name).sort();
}

function assertR2RetirementPrerequisites(base) {
  const r2 = inspectLegacyR2Bindings(base);
  const required = ["STATIC_PLAYER_AUTH_ENABLED", ...["UID", "EMAIL", "PASSWORD", "API_KEY"].map(name => "PLAYER_AUTH_WRITER_" + name)];
  if (r2.length !== LEGACY_R2_BINDINGS.length || !required.every(name => base.bindings.some(binding => binding.name === name))) {
    throw new PublicWorkerError("R2切離しに必要な設定が不足しています。");
  }
}

/** 新しい通常運用コードとR2接続解除を同じ未配信バージョンにまとめます。 */
export async function createStaticR2FreeCodeVersion(config, prepared, revision, code, fetcher = fetch) {
  return createVersion(config, revision, fetcher, () => uploadPreparedPreviewAssets(config, prepared, fetcher), (metadata, base) => {
    assertR2RetirementPrerequisites(base);
    replaceWorkerCode(metadata, base, revision, code);
    metadata.bindings = metadata.bindings.filter(binding => !LEGACY_R2_BINDINGS.includes(binding.name));
    metadata.annotations = { "workers/message": "BEYRate preview R2 retirement (data " + revision + ")" };
  }, (candidate, metadata) => {
    // 配信前にCloudflareが生成した版を再取得し、除外と継承が実際に反映されたことを確認します。
    const expectedNames = metadata.bindings.map(binding => binding.name).sort();
    const actualNames = candidate.bindings?.map(binding => binding.name).sort();
    const sameNames = JSON.stringify(actualNames) === JSON.stringify(expectedNames);
    const sameModules = candidate.main_module === metadata.main_module && candidate.modules?.length === metadata.modules.length
      && metadata.modules.every(module => candidate.modules.some(value => value.name === module.name
        && value.content_type === module.content_type && value.content_base64 === module.content_base64));
    if (inspectLegacyR2Bindings(candidate).length || !sameNames || !sameModules) {
      throw new PublicWorkerError("R2切離し候補版のコードまたはバインディングが一致しません。");
    }
  });
}

/**
 * 作成済み版を100%配信へ切り替えます。
 * 配信前に基準版を再照合しますが、外部操作との完全なCASは提供されないため、
 * 呼び出し側の排他制御と手動デプロイ禁止の運用が必要です。
 */
export async function activatePreviewAssetVersion(config, prepared, fetcher = fetch, beforeSwitch = async () => {}) {
  if (!hasStandardUuid(prepared?.versionId ?? "") || !hasStandardUuid(prepared.previousVersionId ?? "")
    || !hasStandardUuid(prepared.previousDeploymentId ?? "")) {
    throw new PublicWorkerError("配信対象のバージョン情報が不正です。");
  }
  const client = createClient(config, fetcher);
  const active = await activeDeployment(client);
  // 配信要求の応答を受け取れなかった場合は、既に反映済みなら成功として復元します。
  if (active.versionId === prepared.versionId) {
    return { deploymentId: active.deploymentId, versionId: active.versionId };
  }
  const isSameBase = active.versionId === prepared.previousVersionId
    && active.deploymentId === prepared.previousDeploymentId;
  if (!isSameBase) throw new PublicWorkerError("配信中Workerが変更されています。配信切り替えを中止しました。");
  // 外部POSTの直前で確定記録を保存します。失敗したら配信要求そのものを送りません。
  await beforeSwitch();
  const result = await client("scripts/" + SCRIPT_NAME + "/deployments", "POST", {
    strategy: "percentage",
    versions: [{ version_id: prepared.versionId, percentage: 100 }],
  });
  if (!hasStandardUuid(result.id ?? "")) throw new PublicWorkerError("配信切り替えの結果を確認できません。");
  return { deploymentId: result.id, versionId: prepared.versionId };
}

/** 初回コード更新時の設定確認。呼び出し元は秘密情報を含み得る全体を出力しません。 */
export async function readActivePreviewVersion(config, fetcher = fetch) {
  const client = createClient(config, fetcher);
  const active = await activeDeployment(client);
  const version = await client("workers/" + SCRIPT_NAME + "/versions/" + active.versionId + "?include=modules");
  if (version.id !== active.versionId) throw new PublicWorkerError("基準Workerバージョンが一致しません。");
  return { active, version };
}

/** 配信状態の照合に使用し、認証情報は返しません。 */
export async function readActivePreviewDeployment(config, fetcher = fetch) {
  return activeDeployment(createClient(config, fetcher));
}
