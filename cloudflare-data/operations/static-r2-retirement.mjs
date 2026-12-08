import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { inspectStaticAuthActivation } from "./static-auth-activation.mjs";
import { loadPlayerAuthWriterToken } from "../auth/player-auth-writer.mjs";
import { publishSignedStaticCode, sameVersion, verifyVersionUpdateSignature } from "./static-code-publication.mjs";
import { r2RetirementMessage } from "./static-r2-retirement-signature.mjs";
import { createStaticR2FreeCodeVersion, inspectLegacyR2Bindings, readActivePreviewVersion,
  readActivePreviewDeployment, activatePreviewAssetVersion } from "../storage/static-assets-deployment.mjs";
import { verifyConfirmedStaticAssets } from "../publication/static-asset-verification.mjs";
import { staticDeploymentConfig } from "../publication/static-update.mjs";

const DEFAULT_OPERATIONS = { create: createStaticR2FreeCodeVersion, active: readActivePreviewDeployment,
  activate: activatePreviewAssetVersion, readVersion: readActivePreviewVersion,
  inspectAuth: inspectStaticAuthActivation, verifyAssets: verifyConfirmedStaticAssets, checkWriter: loadPlayerAuthWriterToken };

async function codeDigest(version) {
  const main = version.modules?.find(module => module.name === version.main_module);
  if (typeof main?.content_base64 !== "string" || !main.content_base64) throw new Error("実配信コードを確認できません。");
  const bytes = Uint8Array.from(atob(main.content_base64), char => char.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

/** 実配信の認証状態とR2接続だけを確認し、Secretやコード本体は返しません。 */
export async function inspectR2Retirement(env, admin, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  if (env.STATIC_MIGRATION_FREEZE !== "true" || env.STATIC_PLAYER_AUTH_ENABLED !== "true") {
    throw new PublicationRequestError("認証移行と旧経路停止が必要です。", 409);
  }
  const checked = await operations.inspectAuth(env, admin);
  if (!checked["worker-enabled"] || checked.mode.phase !== "active") {
    throw new PublicationRequestError("認証専用モードの運用再開が必要です。", 409);
  }
  const { active, version } = await operations.readVersion(staticDeploymentConfig(env));
  if (!sameVersion(active, checked["expected-active"])) throw new PublicationRequestError("確認中に配信版が変更されました。", 409);
  const bindings = inspectLegacyR2Bindings(version);
  return { status: "verified", "expected-revision": checked["expected-revision"], "expected-active": active,
    "catalog-digest": checked["catalog-digest"], "r2-bindings": bindings, "code-digest": await codeDigest(version) };
}

/** 認証移行完了・全JSON照合・独立署名が揃った場合のみR2接続を解除する配信を行います。 */
export async function retireStaticR2(env, admin, input, operations = DEFAULT_OPERATIONS) {
  assertGlobalPublisher(admin);
  // 署名不正なら外部サービスへの追加照合も行いません。
  await verifyVersionUpdateSignature(env, input, r2RetirementMessage);
  const checked = await inspectR2Retirement(env, admin, operations);
  if (checked["r2-bindings"].length !== 2 || checked["expected-revision"] !== input["expected-revision"]
    || checked["catalog-digest"] !== input["catalog-digest"] || !sameVersion(checked["expected-active"], input["expected-active"])) {
    throw new PublicationRequestError("R2切離しの基準版が一致しません。", 409);
  }
  const verified = await operations.verifyAssets(env, admin, checked["expected-revision"]);
  if (verified.status !== "verified" || verified["catalog-digest"] !== checked["catalog-digest"]) {
    throw new PublicationRequestError("静的データの全件照合に失敗しました。", 409);
  }
  return publishSignedStaticCode(env, admin, input, operations, r2RetirementMessage, async () => {
    // 公開予約取得後は別のコード更新を許さず、外部配信直前に認証の稼働状態を再確認。
    await operations.checkWriter(env);
  });
}
