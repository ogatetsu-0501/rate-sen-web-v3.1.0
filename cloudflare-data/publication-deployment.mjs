import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { readPublicationHead, updatePublicationState, PublicationConflictError } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { createPreviewAssetVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "./static-assets-deployment.mjs";

const DEFAULT_OPERATIONS = {
  create: createPreviewAssetVersion,
  activate: activatePreviewAssetVersion,
  active: readActivePreviewDeployment,
};

/** 通常管理者は自分が確定した候補だけを配信・再試行できます。 */
export function assertScopedDeploymentAccess(admin, head) {
  const canDeploy = admin.role === "super-admin"
    || (!!admin.uid && head.record?.["scoped-publisher-uid"] === admin.uid);
  if (!canDeploy) throw new PublicationRequestError("この公開候補を配信する権限がありません。", 403);
}

/** ブラウザには公開状態だけを返し、R2の内部キーや認証情報を返しません。 */
export function publicDeploymentStatus(head) {
  return {
    revision: head.revision,
    status: head.status ?? "empty",
    "published-revision": head.record?.["published-revision"] ?? 0,
    "updated-at": head.record?.["updated-at"] ?? "",
    "error-code": head.record?.["error-code"] ?? "",
  };
}

/**
 * 確定済み候補を配信します。ETagによる取得権の確定後にだけ外部APIを呼びます。
 * タイムアウトした実行のロックを自動奪取しません。外部APIがまだ実行中の
 * 可能性があるため、異常終了時は運用者による確認が必要です。
 */
export async function deployPublication(bucket, config, revision, operations = DEFAULT_OPERATIONS) {
  const hasConfig = typeof config?.accountId === "string"
    && /^[a-f0-9]{32}$/i.test(config.accountId) && !!config.apiToken;
  if (!hasConfig) throw new PublicationRequestError("プレビュー配信設定が不足しています。", 503);
  let head = await readPublicationHead(bucket);
  if (!head.candidateKey || head.revision !== revision) throw new PublicationConflictError();
  if (head.status === "published") return publicDeploymentStatus(head);
  const canStart = ["staged", "failed", "activation-uncertain"].includes(head.status);
  if (!canStart) throw new PublicationConflictError();
  // 別の候補確定処理が残っている場合は、ロック解除後に配信を再試行します。
  const hasDomainLocks = !!Object.keys(head.record?.["domain-locks"] ?? {}).length;
  if (hasDomainLocks) throw new PublicationConflictError();

  // 候補全体を検証してからロックを取得します。
  const object = await bucket.get(head.candidateKey);
  if (!object) throw new PublicationRequestError("公開候補が見つかりません。", 503);
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  if (candidate.revision !== revision || !candidate.files) {
    throw new PublicationRequestError("公開候補が不正です。", 503);
  }
  let prepared = head.record["prepared-version"];
  if (head.status === "activation-uncertain" && !prepared) {
    throw new PublicationRequestError("配信先の確認が必要です。", 409);
  }
  head = await updatePublicationState(bucket, head, {
    status: "publishing", "error-code": "", phase: prepared ? "activation" : "upload",
  });

  try {
    // 外部サービスに切り替えを要求する前に、対象バージョンを必ず永続化します。
    if (!prepared) {
      prepared = await operations.create(config, candidate.files, revision, undefined, candidate["asset-manifest"]);
      head = await updatePublicationState(bucket, head, {
        "prepared-version": prepared, phase: "activation",
      });
    }
    await operations.activate(config, prepared);
    const active = await operations.active(config);
    if (active.versionId !== prepared.versionId) throw new Error("配信版の確認に失敗しました。");
    // 配信成功と本人の復旧記録を同じETag更新で確定します。
    const receipts = { ...head.record["published-draft-receipts"] };
    const uid = head.record["scoped-publisher-uid"];
    if (uid && head.record["draft-token"] && head.record["draft-target-id"]) {
      Object.defineProperty(receipts, uid, { enumerable: true, configurable: true, writable: true, value: {
        revision, "draft-token": head.record["draft-token"], "draft-target-id": head.record["draft-target-id"],
      } });
    }
    head = await updatePublicationState(bucket, head, {
      "published-draft-receipts": receipts,
      status: "published", phase: "complete",
      "published-revision": revision,
      "published-candidate-key": head.candidateKey,
      "deployment-id": active.deploymentId,
      "version-id": active.versionId,
      "error-code": "",
    });
    return publicDeploymentStatus(head);
  } catch {
    // 切り替え要求後の失敗は未配信と決めつけず、同じ版を使って再照合します。
    const hasActivationCheckpoint = !!head.record["prepared-version"];
    head = await updatePublicationState(bucket, head, {
      status: hasActivationCheckpoint ? "activation-uncertain" : "failed",
      "error-code": hasActivationCheckpoint ? "activation-check-required" : "asset-preparation-failed",
    });
    return publicDeploymentStatus(head);
  }
}
