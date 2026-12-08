import { ensurePrivateDataKeyDocument } from "@workspace/lib/firebase";
import { loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { parseTournamentDraft } from "@workspace/features/tournament-drafts/draftModel";
import { draftTargetKey } from "@workspace/features/workspace-drafts/draftModel";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { InitialPublishedWorkspaceResult } from "@workspace/types/workspaceType";
import { resolveMasterPublicationRevision } from "./masterPublication";
import { calculateScopedTournament } from "./scopedTournamentCalculation";
import { staticTournamentProposal } from "./staticTournamentProposal";
import {
  commitStaticTournament, loadStaticPublicationStatus, loadStaticTournamentCalculation,
  reconcileStaticPublication, releaseStaticReservation,
} from "./staticPublicationClient";

/** 保存済みの大会申請だけを使い、確定状態を確認してから必要な場合に再試行します。 */
export async function recoverTournamentPublication({
  apiBaseUrl, uid, getIdToken, loadConfirmedWorkspace, refreshData, onProgress,
}: {
  apiBaseUrl: string;
  uid: string;
  getIdToken: () => Promise<string>;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  refreshData: () => Promise<void>;
  onProgress: (message: string) => void;
}): Promise<void> {
  let reservationToken: string | undefined;
  let authToken: string | undefined;
  try {
    const locked = await loadActiveWorkspaceDraft(uid);
    const proposalId = locked?.["proposal-id"];
    const isRecoverable = locked?.["draft-kind"] === "tournament-drafts" && !!locked["is-publishing"]
      && !!locked["commit-started"] && !!proposalId;
    if (!isRecoverable || !locked || !proposalId) throw new Error("復旧対象の公開申請を確認できません。");
    authToken = await getIdToken();
    let state = await loadStaticPublicationStatus(apiBaseUrl, authToken);
    if (state.status === "activation-uncertain") state = await reconcileStaticPublication(apiBaseUrl, authToken);
    const existing = resolveMasterPublicationRevision(locked, state);
    if (existing?.isPublished) {
      await refreshData();
      return;
    }
    // 配信前に失敗した場合は固定下書きを使用して最新の確定版から再計算します。
    if (state.status !== "published" || state.revision < locked.document["base-revision"]) throw new Error("公開基準が不正です。");
    const published = await loadConfirmedWorkspace();
    if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== state.revision) throw new Error("公開基準が一致しません。");
    const id = locked["target-id"];
    const parts = await loadPublishedPartsData();
    const targetKey = await draftTargetKey({ kind: "tournament-drafts", id, base: { revision: state.revision,
      data: published.data, parts } });
    if (targetKey !== locked.document["base-target-key"]) throw new Error("同じ大会が変更されています。下書きを保持しています。");
    if (proposalId !== locked.document["draft-token"]) throw new Error("旧形式の確定申請です。移行前に復旧してください。");
    const bundle = parseTournamentDraft(locked.document, id).bundle;
    const original = published.data.tournaments.find(item => item.tournament["tournament-id"] === id);
    reservationToken = proposalId;
    const proposal = staticTournamentProposal(bundle, state.revision, original?.tournament.revision ?? 0, proposalId);
    onProgress("保存済み申請から最新基準でレート・統計を再計算しています…");
    const input = await loadStaticTournamentCalculation(apiBaseUrl, authToken, proposal);
    const calculated = await calculateScopedTournament(input, await ensurePrivateDataKeyDocument());
    const result = await commitStaticTournament(apiBaseUrl, authToken, { proposal, commit: calculated });
    await deleteMatchingWorkspaceDraft({ uid, collection: "tournament-drafts", id, expected: locked.document, allowPublishing: true });
    await refreshData();
    onProgress("公開リビジョン " + result.revision + " の配信が完了しました。");
  } finally {
    if (reservationToken && authToken) {
      try { await releaseStaticReservation(apiBaseUrl, authToken, reservationToken); }
      catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
    }
  }
}
