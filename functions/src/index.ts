import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { canEditTournament, resolveWorkspaceRole } from "@shared/access";
import type {
  NoticesData,
  PartsData,
  PlayerRecord,
  PrivateDataKeyDocument,
  WorkspaceAccess,
} from "@shared/types";
import { validateCompletedMatch, validateTournament } from "@core/validation";
import {
  approveTournamentPublication,
  buildFinalPublication,
  saveManagedTournament,
} from "@core/publication";
import type { TournamentWithMatches } from "@core/rating";
import type { ManagedTournamentPublication } from "@core/types/publicationType";
import { assessPublicationRecovery } from "@core/publicationRecovery";
import { activateHostingVersion, currentHostingVersion, prepareHostingVersion } from "./hostingRelease";
export {
  previewLegacyTournamentMigration,
  applyLegacyTournamentMigration,
} from "./legacyMigration";

initializeApp();

const database = getFirestore();
const TOURNAMENT_COLLECTION = "managed-tournaments";
const PUBLICATION_COLLECTION = "publication-operations";
const PUBLICATION_STATE_PATH = "publication-control/state";
const PRIVATE_KEY_PATH = "private-config/private-data";
const MAX_TOURNAMENT_BYTES = 400_000;
const REGION = "asia-northeast1";

interface TournamentRequest {
  bundle: TournamentWithMatches;
  expectedRevision: number;
}

interface PublishControl {
  "migration-complete"?: boolean;
  "operation-id"?: string;
  "tournament-id"?: string;
}

interface PublishOutcome {
  "tournament-id": string;
  "saved-revision": number;
  "hosting-version": string;
  "published-tournament-count": number;
}

interface PublishOperationContext {
  operationId: string;
  saved: ManagedTournamentPublication;
  tournamentId: string;
  uid: string;
}

/** Firebase AuthenticationのUIDをもとにFirestoreから権限を確認します。 */
async function authenticatedWorkspaceAccess(uid: string | undefined): Promise<WorkspaceAccess> {
  if (!uid) {
    throw new HttpsError("unauthenticated", "管理者としてログインしてください。");
  }
  const snapshot = await database.collection("control-users").doc(uid).get();
  const data = snapshot.data();
  if (!data?.enabled) {
    throw new HttpsError("permission-denied", "有効な管理者アカウントではありません。");
  }
  const role = resolveWorkspaceRole(data.role);
  if (!role) {
    throw new HttpsError("permission-denied", "管理者ロールが不正です。");
  }
  return { uid, role };
}

/** 呼び出し元のJSONを検証し、不正な大会や過大なドキュメントを保存させません。 */
function parseTournamentRequest(input: unknown): TournamentRequest {
  const hasObject = !!input && typeof input === "object" && !Array.isArray(input);
  if (!hasObject) {
    throw new HttpsError("invalid-argument", "大会情報が指定されていません。");
  }
  const data = input as Record<string, unknown>;
  const source = data.bundle;
  const hasBundle = !!source && typeof source === "object" && !Array.isArray(source);
  const hasRevision = Number.isSafeInteger(data.expectedRevision) && Number(data.expectedRevision) >= 0;
  if (!hasBundle || !hasRevision) {
    throw new HttpsError("invalid-argument", "大会情報または改訂番号が不正です。");
  }
  const bytes = Buffer.byteLength(JSON.stringify(source), "utf8");
  if (bytes > MAX_TOURNAMENT_BYTES) {
    throw new HttpsError("invalid-argument", "大会データがFirestoreの保存上限を超えています。");
  }
  const bundle = source as TournamentWithMatches;
  const hasTournament = !!bundle.tournament && typeof bundle.tournament === "object";
  const hasMatches = Array.isArray(bundle.matches);
  if (!hasTournament || !hasMatches) {
    throw new HttpsError("invalid-argument", "大会情報と試合一覧が揃っていません。");
  }
  try {
    validateTournament(bundle.tournament);
    for (const match of bundle.matches) {
      if (match.status === "completed") {
        validateCompletedMatch(match);
      }
    }
  } catch (caughtError) {
    throw new HttpsError(
      "invalid-argument",
      caughtError instanceof Error ? caughtError.message : "大会の入力内容が不正です。",
    );
  }
  return { bundle, expectedRevision: Number(data.expectedRevision) };
}

/**
 * 新規大会では作成者をログイン済みUIDに固定します。
 * 既存大会では、通常管理者が作成者・主担当・共同管理者を書き換えられないようにします。
 */
function authorizedTournamentDraft(
  access: WorkspaceAccess,
  draft: TournamentWithMatches,
  current: ManagedTournamentPublication | null,
): TournamentWithMatches {
  const source = draft.tournament;
  const oldTournament = current?.saved.tournament;
  if (oldTournament && !canEditTournament(access, oldTournament)) {
    throw new HttpsError("permission-denied", "担当外の大会は保存できません。");
  }
  const ownership = oldTournament && access.role !== "super-admin"
    ? {
      "created-by-uid": oldTournament["created-by-uid"],
      "owner-uid": oldTournament["owner-uid"],
      "manager-uids": oldTournament["manager-uids"] ?? [],
    }
    : {
      "created-by-uid": oldTournament?.["created-by-uid"] ?? access.uid,
      "owner-uid": oldTournament
        ? source["owner-uid"] || oldTournament["owner-uid"] || access.uid
        : access.uid,
      "manager-uids": oldTournament ? source["manager-uids"] ?? [] : [],
    };
  const createdAt = oldTournament?.["created-at"] ?? source["created-at"];
  return {
    tournament: {
      ...source,
      ...ownership,
      "created-at": createdAt,
    },
    matches: draft.matches,
  };
}

/** 旧公開データの移行完了が明示されるまでは、新APIからの公開を絶対に開始しません。 */
function assertMigrationComplete(control: PublishControl | undefined): void {
  if (!control || control["migration-complete"] !== true) {
    throw new HttpsError(
      "failed-precondition",
      "旧大会データの移行検証が未完了です。管理者による移行完了確認が必要です。",
    );
  }
}

/** 公開バージョンの取得先を明示設定とし、勝手に別サイトへ公開しません。 */
function requiredDataSiteConfig(): { siteId: string; baseUrl: string } {
  const siteId = process.env.DATA_HOSTING_SITE_ID?.trim() ?? "";
  const baseUrl = process.env.DATA_SITE_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
  if (!siteId || !baseUrl) {
    throw new HttpsError(
      "failed-precondition",
      "DATA_HOSTING_SITE_ID と DATA_SITE_BASE_URL を設定してください。",
    );
  }
  return { siteId, baseUrl };
}

/** パーツ・お知らせは現行Hostingの版を使い、欠落時には公開を停止します。 */
async function publishedJson<T>(baseUrl: string, path: string): Promise<T> {
  const response = await fetch(`${baseUrl}${path}?publication=${Date.now()}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`公開中の ${path} を取得できません (${response.status})。`);
  }
  return response.json() as Promise<T>;
}

/**
 * 担当大会のクラウド保存版を取得します。
 * 全件取得はサーバー内部で行い、通常管理者には担当外の下書きを返しません。
 */
export const listManagedTournamentDrafts = onCall(
  { region: REGION, memory: "512MiB" },
  async (request: CallableRequest<unknown>) => {
    const access = await authenticatedWorkspaceAccess(request.auth?.uid);
    const snapshot = await database.collection(TOURNAMENT_COLLECTION).get();
    return {
      records: snapshot.docs
        .map((docSnapshot) => docSnapshot.data() as ManagedTournamentPublication)
        .filter((record) => canEditTournament(access, record.saved.tournament)),
    };
  },
);

/**
 * 管理用原稿のみを保存します。Firebase UID/大会権限はサーバー側で照合し、
 * 他管理者が先に書き込んだ場合は期待リビジョンとの不一致で拒否します。
 */
export const saveTournamentDraft = onCall(
  { region: REGION, memory: "512MiB" },
  async (request: CallableRequest<unknown>) => {
    const access = await authenticatedWorkspaceAccess(request.auth?.uid);
    const input = parseTournamentRequest(request.data);
    const tournamentId = input.bundle.tournament["tournament-id"];
    const tournamentRef = database.collection(TOURNAMENT_COLLECTION).doc(tournamentId);
    const controlRef = database.doc(PUBLICATION_STATE_PATH);

    return database.runTransaction(async (transaction) => {
      const [snapshot, controlSnapshot] = await Promise.all([
        transaction.get(tournamentRef),
        transaction.get(controlRef),
      ]);
      const control = controlSnapshot.data() as PublishControl | undefined;
      // 旧大会の移行前に新規原稿が増えると、移行対象との突合が破綻するため保存も止めます。
      assertMigrationComplete(control);
      const isTargetBeingPublished = !!control?.["operation-id"]
        && control["tournament-id"] === tournamentId;
      if (isTargetBeingPublished) {
        throw new HttpsError("aborted", "この大会は公開処理中です。公開完了後に保存してください。");
      }

      const current = snapshot.exists
        ? snapshot.data() as ManagedTournamentPublication
        : null;
      const authorizedDraft = authorizedTournamentDraft(access, input.bundle, current);
      const next = saveManagedTournament(current, authorizedDraft, input.expectedRevision);
      transaction.set(tournamentRef, next);
      return {
        "tournament-id": tournamentId,
        "saved-revision": next["saved-revision"],
      };
    });
  },
);

/**
 * 公開中の全大会をサーバーだけが読み、全体集計する前提でロックを取得します。
 * 保存が成功した時点で下書きは残り、一般公開版の切替にはまだ影響しません。
 */
async function beginPublication(
  access: WorkspaceAccess,
  input: TournamentRequest,
): Promise<PublishOperationContext> {
  const tournamentId = input.bundle.tournament["tournament-id"];
  const tournamentRef = database.collection(TOURNAMENT_COLLECTION).doc(tournamentId);
  const controlRef = database.doc(PUBLICATION_STATE_PATH);
  const operationId = randomUUID();
  const operationRef = database.collection(PUBLICATION_COLLECTION).doc(operationId);

  return database.runTransaction(async (transaction) => {
    const [snapshot, controlSnapshot] = await Promise.all([
      transaction.get(tournamentRef),
      transaction.get(controlRef),
    ]);
    const control = controlSnapshot.data() as PublishControl | undefined;
    assertMigrationComplete(control);
    if (control?.["operation-id"]) {
      // 前の公開操作がクラッシュした場合も勝手に解除せず、人によるリリース照合を要求します。
      throw new HttpsError("aborted", "別の公開処理が実行中または復旧待ちです。");
    }

    const current = snapshot.exists
      ? snapshot.data() as ManagedTournamentPublication
      : null;
    const draft = authorizedTournamentDraft(access, input.bundle, current);
    const next = saveManagedTournament(current, draft, input.expectedRevision);
    if (!next.saved.tournament["finalized-at"]) {
      throw new HttpsError("failed-precondition", "大会結果を確定してから公開してください。");
    }

    transaction.set(tournamentRef, next);
    transaction.update(controlRef, {
      "operation-id": operationId,
      "tournament-id": tournamentId,
      "started-at": new Date().toISOString(),
    });
    transaction.create(operationRef, {
      "operation-id": operationId,
      "tournament-id": tournamentId,
      "requested-by-uid": access.uid,
      "saved-revision": next["saved-revision"],
      status: "preparing",
      "created-at": new Date().toISOString(),
    });
    return { operationId, saved: next, tournamentId, uid: access.uid };
  });
}

/** 公開切替前に失敗した場合だけロックを解除します。保存済み大会原稿は残します。 */
async function abortPublication(context: PublishOperationContext, message: string): Promise<void> {
  const controlRef = database.doc(PUBLICATION_STATE_PATH);
  const operationRef = database.collection(PUBLICATION_COLLECTION).doc(context.operationId);
  await database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(controlRef);
    if (snapshot.data()?.["operation-id"] !== context.operationId) {
      return;
    }
    transaction.update(controlRef, {
      "operation-id": "",
      "tournament-id": "",
    });
    transaction.update(operationRef, {
      status: "failed",
      "error-message": message.slice(0, 500),
      "updated-at": new Date().toISOString(),
    });
  });
}

/**
 * 既存の全公開承認済み大会に今回の大会を差し込みます。
 * 公開されていない他管理者の下書きは、集計やJSON出力に使いません。
 */
async function preparePublicationContent(context: PublishOperationContext) {
  const { baseUrl } = requiredDataSiteConfig();
  const [managedSnapshot, playerSnapshot, keySnapshot, parts, notices] = await Promise.all([
    database.collection(TOURNAMENT_COLLECTION).get(),
    database.collection("players").get(),
    database.doc(PRIVATE_KEY_PATH).get(),
    publishedJson<PartsData>(baseUrl, "/data/parts.json"),
    publishedJson<NoticesData>(baseUrl, "/data/notices.json"),
  ]);
  if (!keySnapshot.exists) {
    throw new Error("大会の暗号鍵が登録されていません。");
  }
  if (!Array.isArray(parts.parts) || !Array.isArray(notices.notices)) {
    throw new Error("公開中のパーツ・お知らせデータが不正です。");
  }
  const records = managedSnapshot.docs.map((snapshot) => {
    return snapshot.data() as ManagedTournamentPublication;
  });
  const targetIndex = records.findIndex((record) => record["tournament-id"] === context.tournamentId);
  if (targetIndex < 0) {
    throw new Error("公開対象の管理用大会が見つかりません。");
  }
  const target = records[targetIndex];
  if (target["saved-revision"] !== context.saved["saved-revision"]) {
    throw new Error("公開準備中に大会の改訂番号が変わりました。");
  }
  records[targetIndex] = approveTournamentPublication(
    context.saved,
    context.saved["saved-revision"],
  );

  const players = playerSnapshot.docs.map((snapshot) => snapshot.data() as PlayerRecord);
  return buildFinalPublication({
    records,
    players,
    parts,
    keyDocument: keySnapshot.data() as PrivateDataKeyDocument,
    notices: notices.notices,
    generatedAt: new Date().toISOString(),
  });
}

/** Hosting切替後にのみ公開済みスナップショットを確定し、ロックを解除します。 */
async function finalizePublication(
  context: PublishOperationContext,
  version: string,
): Promise<void> {
  const tournamentRef = database.collection(TOURNAMENT_COLLECTION).doc(context.tournamentId);
  const controlRef = database.doc(PUBLICATION_STATE_PATH);
  const operationRef = database.collection(PUBLICATION_COLLECTION).doc(context.operationId);
  await database.runTransaction(async (transaction) => {
    const [tournament, control] = await Promise.all([
      transaction.get(tournamentRef),
      transaction.get(controlRef),
    ]);
    const isOperationCurrent = control.data()?.["operation-id"] === context.operationId;
    const record = tournament.data() as ManagedTournamentPublication | undefined;
    const isRevisionCurrent = record?.["saved-revision"] === context.saved["saved-revision"];
    if (!isOperationCurrent || !record || !isRevisionCurrent) {
      throw new Error("Hostingへの公開後、管理用大会の整合性が確認できませんでした。");
    }
    transaction.update(tournamentRef, {
      published: structuredClone(record.saved),
      "published-revision": record["saved-revision"],
    });
    transaction.update(operationRef, {
      status: "completed",
      "hosting-version": version,
      "updated-at": new Date().toISOString(),
    });
    transaction.update(controlRef, {
      "operation-id": "",
      "tournament-id": "",
      "latest-hosting-version": version,
      "updated-at": new Date().toISOString(),
    });
  });
}

/**
 * 管理者が「公開情報を更新」を押した時に呼ぶAPI。
 * 1. 画面の最新版を保存
 * 2. 全管理者の承認済み大会でレート・統計・月別JSONを再生成
 * 3. Hostingへ新Versionをアップロード
 * 4. リリース成功時だけ公開スナップショットを確定
 */
export const publishTournament = onCall(
  { region: REGION, timeoutSeconds: 540, memory: "1GiB" },
  async (request: CallableRequest<unknown>): Promise<PublishOutcome> => {
    const access = await authenticatedWorkspaceAccess(request.auth?.uid);
    const input = parseTournamentRequest(request.data);
    const configuration = requiredDataSiteConfig();
    const context = await beginPublication(access, input);
    let releaseAttempted = false;

    try {
      const contents = await preparePublicationContent(context);
      const version = await prepareHostingVersion(contents.files, configuration.siteId);
      const operationRef = database.collection(PUBLICATION_COLLECTION).doc(context.operationId);
      await operationRef.update({
        status: "ready-for-release",
        "hosting-version": version.name,
        "updated-at": new Date().toISOString(),
      });

      // 公開直前に権限が停止されていないか再検証します。
      const latestAccess = await authenticatedWorkspaceAccess(access.uid);
      const isStillAuthorized = canEditTournament(latestAccess, context.saved.saved.tournament);
      if (!isStillAuthorized) {
        throw new HttpsError("permission-denied", "公開準備中に大会の担当権限が変更されました。");
      }

      await operationRef.update({
        status: "releasing",
        "updated-at": new Date().toISOString(),
      });
      releaseAttempted = true;
      await activateHostingVersion(version, configuration.siteId);
      await finalizePublication(context, version.name);
      return {
        "tournament-id": context.tournamentId,
        "saved-revision": context.saved["saved-revision"],
        "hosting-version": version.name,
        "published-tournament-count": contents["published-tournament-ids"].length,
      };
    } catch (caughtError) {
      if (!releaseAttempted) {
        await abortPublication(
          context,
          caughtError instanceof Error ? caughtError.message : "公開準備に失敗しました。",
        );
      }
      // API通信断後にリリースされた可能性があるため、ロックを自動解除しません。
      const failureReason = caughtError instanceof Error ? caughtError.message : "公開できませんでした。";
      const message = releaseAttempted
        ? `大会情報はFirestoreへ保存済みです。ただし公開の成否は未確定です（操作ID: ${context.operationId}）。管理者に連絡してください。`
        : `大会情報はFirestoreへ保存済みですが、公開は失敗しました: ${failureReason}`;
      // 保存だけ成功した場合にも画面へ改訂番号を返し、次回保存で誤った競合判定を起こさせません。
      // release APIを呼び出した後は公開済みか不明なため、公開失敗とは断定しません。
      throw new HttpsError("internal", message, {
        "tournament-id": context.tournamentId,
        "saved-revision": context.saved["saved-revision"],
        "saved-but-not-published": !releaseAttempted,
        "publication-outcome-unknown": releaseAttempted,
        "operation-id": context.operationId,
      });
    }
  },
);

/**
 * Hosting切替後にFunctionsが中断した場合の安全な復旧APIです。
 * 最新のHosting Releaseと操作に記録されたVersionが完全一致した場合のみ、
 * スーパー管理者が公開スナップショットとロックを確定できます。
 */
export const recoverTournamentPublication = onCall(
  { region: REGION, memory: "512MiB" },
  async (request: CallableRequest<unknown>) => {
    const access = await authenticatedWorkspaceAccess(request.auth?.uid);
    if (access.role !== "super-admin") {
      throw new HttpsError("permission-denied", "公開状態の復旧はスーパー管理者専用です。");
    }

    const requestedId = (request.data as { "operation-id"?: unknown } | null)?.["operation-id"];
    if (typeof requestedId !== "string" || !/^[a-f\d-]{36}$/i.test(requestedId)) {
      throw new HttpsError("invalid-argument", "復旧対象の操作IDを指定してください。");
    }

    const controlRef = database.doc(PUBLICATION_STATE_PATH);
    const operationRef = database.collection(PUBLICATION_COLLECTION).doc(requestedId);
    const [controlSnapshot, operationSnapshot] = await Promise.all([
      controlRef.get(),
      operationRef.get(),
    ]);
    const control = controlSnapshot.data() as PublishControl | undefined;
    const operation = operationSnapshot.data();
    const version = operation?.["hosting-version"];
    const tournamentId = operation?.["tournament-id"];
    const savedRevision = operation?.["saved-revision"];
    const isValidOperation = typeof version === "string"
      && !!version
      && typeof tournamentId === "string"
      && !!tournamentId
      && Number.isSafeInteger(savedRevision);
    if (!isValidOperation) {
      throw new HttpsError("failed-precondition", "公開操作に必要な記録が不足しています。");
    }

    const { siteId } = requiredDataSiteConfig();
    const liveVersion = await currentHostingVersion(siteId);
    const tournamentRef = database.collection(TOURNAMENT_COLLECTION).doc(tournamentId);
    const tournamentSnapshot = await tournamentRef.get();
    const record = tournamentSnapshot.data() as ManagedTournamentPublication | undefined;

    // 公開記録の照合条件は純粋関数で判定し、異常があればロックを解除しません。
    const assessment = assessPublicationRecovery({
      requestedOperationId: requestedId,
      lockedOperationId: control?.["operation-id"] ?? "",
      recordedOperationId: operation?.["operation-id"] ?? "",
      operationStatus: operation?.status ?? "",
      expectedVersion: version,
      liveVersion,
      expectedRevision: savedRevision,
      savedRevision: record?.["saved-revision"] ?? 0,
    });
    if (assessment !== "ready" || !record) {
      throw new HttpsError(
        "failed-precondition",
        "公開操作・Hosting Version・保存改訂番号を照合できません。ロックを維持し、管理者による調査が必要です。",
        { assessment, "expected-version": version, "current-version": liveVersion },
      );
    }

    // finalizePublicationはFirestoreトランザクションで操作IDと改訂番号を再検証します。
    const context: PublishOperationContext = {
      operationId: requestedId,
      saved: record,
      tournamentId,
      uid: access.uid,
    };
    await finalizePublication(context, version);
    return {
      "recovered": true,
      "operation-id": requestedId,
      "hosting-version": version,
      "tournament-id": tournamentId,
      "saved-revision": savedRevision,
    };
  },
);
