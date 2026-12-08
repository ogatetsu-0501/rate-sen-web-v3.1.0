import { ensurePrivateDataKeyDocument } from "@workspace/lib/firebase";
import { parseTournamentDraft } from "@workspace/features/tournament-drafts/draftModel";
import { saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { ActiveWorkspaceDraft, DraftCleanupInput } from "@workspace/features/workspace-drafts/types";
import type { InitialPublishedWorkspaceResult, TournamentBundle } from "@workspace/types/workspaceType";
import { calculateScopedTournament } from "./scopedTournamentCalculation";
import { staticTournamentProposal } from "./staticTournamentProposal";
import { commitStaticTournament, loadStaticPublicationStatus, loadStaticTournamentCalculation, releaseStaticReservation } from "./staticPublicationClient";

interface PublishWorkspaceTournamentOptions {
  apiBaseUrl: string;
  uid: string;
  bundle: TournamentBundle;
  revision: number;
  draftToken?: string;
  getIdToken: () => Promise<string>;
  assertCanEditTournament: (tournament: TournamentBundle["tournament"]) => void;
  currentDraftTargetKey: () => Promise<string | undefined>;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  refreshData: () => Promise<void>;
  recover: (onProgress: (message: string) => void) => Promise<void>;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onDraftToken: (token: string) => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
  onProgress: (message: string) => void;
}

/** 画面の編集内容を下書きに固定し、計算と確定を同一申請で実行します。 */
export async function publishWorkspaceTournament({
  apiBaseUrl, uid, bundle, revision, draftToken, getIdToken, assertCanEditTournament, currentDraftTargetKey,
  loadConfirmedWorkspace, refreshData, recover, onActiveDraft, onDraftToken, onError, onStatus, onProgress,
}: PublishWorkspaceTournamentOptions): Promise<void> {
  const selectedTournamentId = bundle.tournament["tournament-id"];
  let publicationLock: DraftCleanupInput | undefined;
  let hasCommitStarted = false;
  let reservationToken: string | undefined;
  let reservationAuthToken: string | undefined;
  try {
    assertCanEditTournament(bundle.tournament);
    if (!bundle.tournament["finalized-at"]) throw new Error("大会結果を確定してください。");
    // 確定開始済みの大会は固定申請だけで復旧します。
    const locked = await loadActiveWorkspaceDraft(uid);
    if (locked?.["is-publishing"] && locked["commit-started"]) {
      if (locked["draft-kind"] !== "tournament-drafts" || locked["target-id"] !== selectedTournamentId) {
        throw new Error("復旧対象の公開申請を確認できません。");
      }
      await recover(onProgress);
      return;
    }
    // 後からの手動操作では最新基準を確認し、画面の未保存入力も先に保持します。
    const token = await getIdToken();
    const latest = await loadStaticPublicationStatus(apiBaseUrl, token);
    if (latest.status === "published" && latest.revision > revision) {
      const saved = await saveTournamentDraft({ uid: uid, bundle, baseRevision: revision,
        baseTargetKey: await currentDraftTargetKey(),
        expectedToken: draftToken });
      onActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved });
      await refreshData();
      return;
    }
    // 公開済み基準から大会revisionを取得します。端末内の編集回数は基準にしません。
    if (latest.status !== "published" || latest["publication-reserved"]) throw new Error("別の公開処理が進行中です。");
    const published = await loadConfirmedWorkspace();
    if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== revision) {
      throw new Error("公開基準が変わりました。最新公開情報との照合が必要です。");
    }
    const original = published.data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    // 公開前に最新入力を固定下書きへ保存し、競合時は確定を開始しません。
    const saved = await saveTournamentDraft({
      uid: uid, bundle, baseRevision: revision,
      baseTargetKey: await currentDraftTargetKey("tournament-drafts", selectedTournamentId, revision),
      expectedToken: draftTokens[selectedTournamentId], isPublishing: true,
    });
    publicationLock = { uid: uid, collection: "tournament-drafts", id: selectedTournamentId, expected: saved };
    onDraftToken(saved["draft-token"]);
    onActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved,
      "is-publishing": true, "commit-started": false });
    reservationToken = saved["draft-token"];
    reservationAuthToken = token;
    const proposalId = reservationToken;
    const fixed = parseTournamentDraft(saved, selectedTournamentId).bundle;
    const proposal = staticTournamentProposal(fixed, revision, original?.tournament.revision ?? 0, proposalId);
    onProgress("確定済み原本からレートと統計を計算しています…");
    const input = await loadStaticTournamentCalculation(apiBaseUrl, token, proposal);
    const calculated = await calculateScopedTournament(input, await ensurePrivateDataKeyDocument());
    // Firestore上で確定開始を記録してからStatic Assetsへ送信します。解除済みなら送信しません。
    const canCommit = await transitionPublicationLock(publicationLock, "commit", proposalId);
    if (!canCommit) throw new Error("公開準備が取り消されました。再読み込みしてください。");
    hasCommitStarted = true;
    onActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved,
      "is-publishing": true, "commit-started": true, "proposal-id": proposalId });
    const result = await commitStaticTournament(apiBaseUrl, token, { proposal, commit: calculated });
    // 配信成功後だけ、公開した内容と一致する一時保存を削除します。
    let message = `公開リビジョン ${result.revision} の配信が完了しました。`;
    try {
      const cleanup = await deleteMatchingWorkspaceDraft({
        uid: uid, collection: "tournament-drafts", id: selectedTournamentId, expected: saved, allowPublishing: true,
      });
      if (cleanup === "changed") {
        message += " 別端末の下書きを保持しました。";
      } else {
        await refreshData();
      }
    } catch {
      message += " 一時保存の削除に失敗しました。下書きを保持しています。";
    }
    onStatus(message);
    onProgress(message);
  } catch (caughtError) {
    // 確定前だけ解除を試みます。通信結果不明でもトランザクションが確定開始済みを拒否します。
    if (publicationLock && !hasCommitStarted) {
      try {
        await transitionPublicationLock(publicationLock, "release");
        onActiveDraft(await loadActiveWorkspaceDraft(uid));
      } catch {
        onStatus("一時保存を保持しています。再読み込みして公開状態を確認してください。");
      }
    }
    onError(caughtError instanceof Error ? caughtError.message : "大会の確定に失敗しました。");
    throw caughtError;
  } finally {
    if (reservationToken && reservationAuthToken) {
      try { await releaseStaticReservation(apiBaseUrl, reservationAuthToken, reservationToken); }
      catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
    }
  }
}
