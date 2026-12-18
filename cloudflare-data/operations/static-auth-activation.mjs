import { hasOperationDigest, hasOperationUuid } from "./operation-plan-values.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { readConfiguredWriterMode } from "../auth/player-auth-writer.mjs";
import { readStaticCodeBase, sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { authActivationMessage } from "./static-auth-activation-signature.mjs";
import { readStaticCatalog, preserveStaticCatalog } from "../storage/static-data-catalog.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { createStaticAuthEnableVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { runStaticPublication } from "../publication/static-publication-runner.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";

const UID = /^[a-zA-Z0-9_-]{1,128}$/;
const DEFAULT_OPERATIONS = { active: readActivePreviewDeployment, create: createStaticAuthEnableVersion,
  activate: activatePreviewAssetVersion, readMode: readConfiguredWriterMode, fetcher: fetch };

function decodeMode(value) {
  const fields = value.fields;
  const phase = fields?.phase?.stringValue;
  const revision = Number(fields?.revision?.integerValue);
  const mode = { phase, "writer-uid": value.uid, revision, "catalog-digest": fields?.["catalog-digest"]?.stringValue,
    "source-digest": fields?.["source-digest"]?.stringValue, "target-digest": fields?.["target-digest"]?.stringValue };
  const valid = ["migration-pending", "active"].includes(phase) && UID.test(value.uid ?? "")
    && Number.isSafeInteger(revision) && revision >= 1
    && ["catalog-digest", "source-digest", "target-digest"].every(key => typeof mode[key] === "string" && hasOperationDigest(mode[key]));
  if (!valid) throw new PublicationRequestError("認証移行の照合情報が不正です。", 409);
  return mode;
}

/** 実配信中のSecretで署名済み認証トークンを取得し、切替文書と読み取り制限を確認します。 */
export async function inspectStaticAuthActivation(env, admin, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const base = await readStaticCodeBase(env, admin, operations);
  await readStaticCatalog(env.STATIC_ASSETS, { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] });
  try {
    const writer = await operations.readMode(env);
    const mode = decodeMode(writer);
    const pending = mode.phase === "migration-pending";
    if (pending && (mode.revision !== base["expected-revision"] || mode["catalog-digest"] !== base["catalog-digest"])) {
      throw new PublicationRequestError("移行時の確定公開版が変更されています。", 409);
    }
    // pending中に原本登録一覧が読めてしまう場合は、Rulesの適用不足として再開を禁止。
    const name = "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/system-config/player-auth-registry";
    // グローバルfetchをoperationsのメソッドとして呼ぶとWorkersでIllegal invocationになるため、単独の関数として呼び出します。
    const { fetcher } = operations;
    const registry = await fetcher("https://firestore.googleapis.com/v1/" + name, {
      headers: { authorization: "Bearer " + writer.token }, redirect: "error", cache: "no-store",
    });
    if (pending ? registry.status !== 403 : !registry.ok) throw new PublicationRequestError("認証原本の読み取り権限が一致しません。", 409);
    if (!pending) {
      const document = await registry.json();
      if (document?.name !== name || !document.fields?.["player-ids"]?.arrayValue) throw new PublicationRequestError("認証登録一覧が不正です。", 409);
    }
    const latest = await readStaticCodeBase(env, admin, operations);
    if (!sameVersion(base["expected-active"], latest["expected-active"]) || base["expected-revision"] !== latest["expected-revision"]
      || base["catalog-digest"] !== latest["catalog-digest"]) throw new CoordinatorError("照合中に公開版が変更されました。");
    return { status: "verified", ...base, mode, "worker-enabled": env.STATIC_PLAYER_AUTH_ENABLED === "true" };
  } catch {
    throw new PublicationRequestError("実配信中の認証設定を照合できません。", 409);
  }
}

/** 初回有効化限定。Firestoreはpendingのまま維持し、データとSecretを変更しません。 */
export async function enableStaticAuth(env, admin, input, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  const keys = ["expected-revision", "expected-active", "catalog-digest", "update-token", "writer-uid", "source-digest", "target-digest", "signature"];
  const active = input?.["expected-active"];
  const valid = !!input && Object.keys(input).length === keys.length && keys.every(key => Object.hasOwn(input, key))
    && Number.isSafeInteger(input["expected-revision"]) && input["expected-revision"] >= 1
    && hasOperationUuid(active?.versionId ?? "") && hasOperationUuid(active?.deploymentId ?? "") && hasOperationUuid(input["update-token"] ?? "")
    && UID.test(input["writer-uid"] ?? "") && ["catalog-digest", "source-digest", "target-digest", "signature"].every(key => typeof input[key] === "string" && hasOperationDigest(input[key]));
  if (!valid || env.STATIC_MIGRATION_FREEZE !== "true" || env.STATIC_PLAYER_AUTH_ENABLED === "true") {
    throw new PublicationRequestError("認証機能の初回有効化条件が不正です。", 409);
  }
  await verifyVersionUpdateSignature(env, input, authActivationMessage);
  const checked = await inspectStaticAuthActivation(env, admin, operations);
  const matches = checked.mode.phase === "migration-pending" && !checked["worker-enabled"]
    && checked["expected-revision"] === input["expected-revision"] && sameVersion(checked["expected-active"], active)
    && checked["catalog-digest"] === input["catalog-digest"]
    && ["writer-uid", "source-digest", "target-digest"].every(key => checked.mode[key] === input[key]);
  if (!matches) throw new CoordinatorError("認証移行の照合値が一致しません。");
  const prepared = await preserveStaticCatalog(env.STATIC_ASSETS, { revision: checked["expected-revision"], "catalog-digest": checked["catalog-digest"] });
  const reserved = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "reserve-code", {
    owner: admin.uid, token: input["update-token"], revision: checked["expected-revision"], active,
    "catalog-digest": checked["catalog-digest"],
  });
  const result = await runStaticPublication(env.PUBLICATION_COORDINATOR, staticDeploymentConfig(env), reserved.reservation, prepared, operations,
    async () => {
      // 外部切替の直前にもFirestore側が移行中の同じ原本であることを確認。
      const mode = decodeMode(await operations.readMode(env));
      if (mode.phase !== "migration-pending" || mode.revision !== input["expected-revision"]
        || ["catalog-digest", "writer-uid", "source-digest", "target-digest"].some(key => mode[key] !== input[key])) {
        throw new CoordinatorError("認証移行状態が変更されました。");
      }
    });
  return { status: "published", revision: result.revision, active: result.active, "catalog-digest": result["catalog-digest"] };
}
