import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { readPublicationHead, updatePublicationState, PublicationConflictError, PublicationBusyError, PUBLICATION_RESERVATION_MS } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { createPreviewAssetVersion, activatePreviewAssetVersion, readActivePreviewDeployment } from "../storage/static-assets-deployment.mjs";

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

/** 配信成功と本人の復旧記録を一つのETag更新で確定します。 */
async function finishDeployment(bucket, head, active) {
  const receipts = { ...head.record["published-draft-receipts"] };
  const uid = head.record["scoped-publisher-uid"];
  if (uid && head.record["draft-token"] && head.record["draft-target-id"]) {
    Object.defineProperty(receipts, uid, { enumerable: true, configurable: true, writable: true, value: {
      revision: head.revision, "draft-token": head.record["draft-token"], "draft-target-id": head.record["draft-target-id"],
    } });
  }
  const next = await updatePublicationState(bucket, head, {
    "published-draft-receipts": receipts,
    status: "published", phase: "complete",
    "published-revision": head.revision,
    "published-candidate-key": head.candidateKey,
    "deployment-id": active.deploymentId,
    "version-id": active.versionId,
    "deployment-lease-until": null,
    "error-code": "",
  });
  return publicDeploymentStatus(next);
}

/** 切り替え結果が不明なら、外部APIへ再送せず配信中の版を照合します。 */
async function reconcileActivation(bucket, config, head, operations) {
  const prepared = head.record["prepared-version"];
  if (!prepared) throw new PublicationRequestError("配信先の確認が必要です。", 409);
  let active;
  try {
    active = await operations.active(config);
  } catch {
    // 外部状態を確認できなければ候補・公開番号を変更しません。
    throw new PublicationRequestError("現在の配信版を確認できません。時間をおいて再試行してください。", 503);
  }
  if (active.versionId === prepared.versionId) return finishDeployment(bucket, head, active);
  // 切り替え要求が遅れて実行される可能性があるため、別の切り替えを送信しません。
  const next = await updatePublicationState(bucket, head, {
    status: "activation-uncertain", "error-code": "activation-check-required",
    "deployment-lease-until": null,
  });
  return publicDeploymentStatus(next);
}

/**
 * アップロード中の停止は期限後に再取得し、古い処理はETagで排除します。
 * 切り替え開始後は読み取りによる確認だけを許可し、重複した配信要求を防ぎます。
 */
export async function deployPublication(bucket, config, revision, operations = DEFAULT_OPERATIONS) {
  const hasConfig = typeof config?.accountId === "string"
    && /^[a-f0-9]{32}$/i.test(config.accountId) && !!config.apiToken;
  if (!hasConfig) throw new PublicationRequestError("プレビュー配信設定が不足しています。", 503);
  let head = await readPublicationHead(bucket);
  if (!head.candidateKey || head.revision !== revision) throw new PublicationConflictError();
  if (head.status === "published") return publicDeploymentStatus(head);
  const isRunning = head.status === "publishing";
  const leaseUntil = head.record["deployment-lease-until"];
  const isExpired = Number.isFinite(leaseUntil) && leaseUntil <= Date.now();
  if (isRunning && !isExpired) throw new PublicationBusyError();
  const hasActivationCheckpoint = !!head.record["prepared-version"];
  // 準備済みでも、切り替え要求をまだ送信していない段階なら安全に最初からやり直せます。
  const isBeforeSwitch = head.record.phase === "activation-ready";
  if (head.status === "activation-uncertain" || (isRunning && hasActivationCheckpoint && !isBeforeSwitch)) {
    return reconcileActivation(bucket, config, head, operations);
  }
  const canRestartUpload = isRunning && isExpired
    && (isBeforeSwitch || (head.record.phase === "upload" && !hasActivationCheckpoint));
  const canStart = ["staged", "failed"].includes(head.status) || canRestartUpload;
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
  // 途中成果のバージョンは引き継がず、確定済み候補から配信準備をやり直します。
  head = await updatePublicationState(bucket, head, {
    status: "publishing", "error-code": "", phase: "upload", "prepared-version": null,
    "deployment-lease-until": Date.now() + PUBLICATION_RESERVATION_MS,
  });

  try {
    const prepared = await operations.create(config, candidate.files, revision, undefined, candidate["asset-manifest"]);
    head = await updatePublicationState(bucket, head, {
      "prepared-version": prepared, phase: "activation-ready",
      "deployment-lease-until": Date.now() + PUBLICATION_RESERVATION_MS,
    });
    // 事前照合と外部POSTを区別します。事前照合で止まった場合は安全に再準備できます。
    await operations.activate(config, prepared, undefined, async () => {
      head = await updatePublicationState(bucket, head, {
        phase: "activation", "deployment-lease-until": Date.now() + PUBLICATION_RESERVATION_MS,
      });
    });
    const active = await operations.active(config);
    if (active.versionId !== prepared.versionId) throw new Error("配信版の確認に失敗しました。");
    return await finishDeployment(bucket, head, active);
  } catch {
    // POST前の失敗は途中成果を破棄して再試行可能にします。POST後だけ結果を再照合します。
    const mayHaveSwitched = head.record.phase === "activation";
    head = await updatePublicationState(bucket, head, {
      status: mayHaveSwitched ? "activation-uncertain" : "failed",
      phase: mayHaveSwitched ? "activation" : "upload",
      "prepared-version": mayHaveSwitched ? head.record["prepared-version"] : null,
      "error-code": mayHaveSwitched ? "activation-check-required" : "asset-preparation-failed",
      "deployment-lease-until": null,
    });
    return publicDeploymentStatus(head);
  }
}
