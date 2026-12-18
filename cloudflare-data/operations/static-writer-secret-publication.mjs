import { hasOperationDigest, hasOperationUuid } from "./operation-plan-values.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { validateWriterCredentials } from "../auth/player-auth-writer-credentials.mjs";
import { signInPlayerAuthWriter } from "../auth/player-auth-writer.mjs";
import { readStaticCodeBase, sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { writerSecretUpdateMessage } from "./static-writer-secret-signature.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { preserveStaticCatalog } from "../storage/static-data-catalog.mjs";
import { createStaticWriterSecretVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";
import { runStaticPublication } from "../publication/static-publication-runner.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";

const FIELDS = ["expected-revision", "expected-active", "catalog-digest", "update-token", "credentials", "signature"];
const DEFAULT_OPERATIONS = { create: createStaticWriterSecretVersion, activate: activatePreviewAssetVersion,
  active: readActivePreviewDeployment, verifyWriter: signInPlayerAuthWriter };

/** 初回設定のみ。一般の任意Secret更新や稼働中の資格情報ローテーションには使用しません。 */
export async function publishStaticWriterSecrets(env, admin, input, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  if (env.STATIC_MIGRATION_FREEZE !== "true" || env.STATIC_PLAYER_AUTH_ENABLED === "true"
    || ["UID", "EMAIL", "PASSWORD", "API_KEY"].some(name => !!env["PLAYER_AUTH_WRITER_" + name])) {
    throw new PublicationRequestError("認証Secretの初回設定条件が一致しません。", 409);
  }
  const active = input?.["expected-active"];
  const valid = !!input && Object.keys(input).length === FIELDS.length && FIELDS.every(field => Object.hasOwn(input, field))
    && Number.isSafeInteger(input["expected-revision"]) && input["expected-revision"] >= 1
    && !!active && hasOperationUuid(active.versionId ?? "") && hasOperationUuid(active.deploymentId ?? "")
    && typeof input["catalog-digest"] === "string" && hasOperationDigest(input["catalog-digest"])
    && typeof input["update-token"] === "string" && hasOperationUuid(input["update-token"])
    && typeof input.signature === "string" && hasOperationDigest(input.signature);
  if (!valid) throw new PublicationRequestError("認証Secret更新の入力が不正です。");
  try { validateWriterCredentials(input.credentials); }
  catch { throw new PublicationRequestError("専用資格情報の形式が不正です。"); }
  if (input.credentials.projectId !== env.FIREBASE_PROJECT_ID) throw new PublicationRequestError("Firebaseプロジェクトが一致しません。");
  await verifyVersionUpdateSignature(env, input, writerSecretUpdateMessage);
  // 専用アカウントの署名・クレームを実際に確認してから、公開版の更新に進みます。
  try { await operations.verifyWriter(input.credentials); }
  catch { throw new PublicationRequestError("専用資格情報を確認できません。", 409); }
  const base = await readStaticCodeBase(env, admin, operations);
  const matches = base["expected-revision"] === input["expected-revision"]
    && base["catalog-digest"] === input["catalog-digest"] && sameVersion(base["expected-active"], active);
  if (!matches) throw new CoordinatorError("認証Secretの基準版が変更されました。");
  const namespace = env.PUBLICATION_COORDINATOR;
  const prepared = await preserveStaticCatalog(env.STATIC_ASSETS, { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] });
  // データを変更しない配信として、既存のコード更新予約・確定記録を再利用します。
  const reserved = await callPublicationCoordinator(namespace, "reserve-code", {
    owner: admin.uid, token: input["update-token"], revision: base["expected-revision"], active,
    "catalog-digest": base["catalog-digest"],
  });
  const secretOperations = { ...operations, create: (config, assets, revision) => operations.create(config, assets, revision, input.credentials) };
  try {
    const result = await runStaticPublication(namespace, staticDeploymentConfig(env), reserved.reservation, prepared, secretOperations);
    return { status: "published", revision: result.revision, active: result.active, "catalog-digest": result["catalog-digest"] };
  } catch {
    // APIやSDK由来の例外にはSecretが含まれ得るため、任意のエラー本文を返さない。
    throw new PublicationRequestError("認証Secretの配信結果を確認できません。再送せず確定記録を照合してください。", 503);
  }
}
