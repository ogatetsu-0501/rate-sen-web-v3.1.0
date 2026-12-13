import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import type { publishWorkspaceMaster } from "./publishWorkspaceMaster";
import type { publishWorkspaceTournament } from "./publishWorkspaceTournament";
import type { recoverTournamentPublication } from "./recoverTournamentPublication";
import type { readWorkspacePublicationSession } from "./workspacePublicationSession";

type MasterPublication = Parameters<typeof publishWorkspaceMaster>[0];
type TournamentPublication = Parameters<typeof publishWorkspaceTournament>[0];

interface WorkspacePublicationActionsOptions {
  uid: string;
  apiBaseUrl: string;
  data: WorkspaceData;
  activeDraft?: ActiveWorkspaceDraft;
  selectedTournamentId: string;
  draftTokens: Record<string, string>;
  currentDraftTargetKey: (id: string, revision: number) => Promise<string | undefined>;
  assertCanManageGlobal: MasterPublication["assertCanManageGlobal"];
  assertCanEditTournament: TournamentPublication["assertCanEditTournament"];
  loadConfirmedWorkspace: MasterPublication["loadConfirmedWorkspace"];
  refreshData: MasterPublication["refreshData"];
  handleSaveTournamentDraft: () => Promise<void>;
  publishWorkspaceMaster: typeof publishWorkspaceMaster;
  publishWorkspaceTournament: typeof publishWorkspaceTournament;
  recoverTournamentPublication: typeof recoverTournamentPublication;
  readWorkspacePublicationSession: typeof readWorkspacePublicationSession;
  setIsBusy: (value: boolean) => void;
  setError: (value: string) => void;
  setStatus: (value: string) => void;
  setActiveDraft: MasterPublication["onActiveDraft"];
  setDraftTokens: (value: Record<string, string>) => void;
  setMasterDraftTokens: (value: Record<string, string>) => void;
}

export function createWorkspacePublicationActions({
  uid, apiBaseUrl, data, activeDraft, selectedTournamentId, draftTokens,
  currentDraftTargetKey, assertCanManageGlobal, assertCanEditTournament, loadConfirmedWorkspace, refreshData,
  handleSaveTournamentDraft, publishWorkspaceMaster, publishWorkspaceTournament, recoverTournamentPublication,
  readWorkspacePublicationSession, setIsBusy, setError, setStatus, setActiveDraft, setDraftTokens, setMasterDraftTokens,
}: WorkspacePublicationActionsOptions) {
  /** 選手・パーツ・お知らせの固定下書きだけを確定し、配信失敗時も同じ申請を再利用します。 */
  async function handlePublishMasterDraft(expectedDraftToken = activeDraft?.document["draft-token"]) {
    const session = readWorkspacePublicationSession(apiBaseUrl, uid);
    if (!session) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await publishWorkspaceMaster({
        ...session, uid: uid, expectedDraftToken,
        assertCanManageGlobal, loadConfirmedWorkspace, refreshData, onActiveDraft: setActiveDraft,
        onDraftToken: (key, token) => setMasterDraftTokens({ [key]: token }),
        onStatus: setStatus, onError: setError,
      });
    } finally {
      setIsBusy(false);
    }
  }

  /**
   * Cloudflare版の固定下書きを計算・公開します。
   * 既存Firebase Hostingへの書き込みは行いません。
   */
  async function handleSaveCloudflarePreview(onProgress: (message: string) => void, shouldDeploy = false) {
    if (!shouldDeploy) {
      await handleSaveTournamentDraft();
      return;
    }
    const session = readWorkspacePublicationSession(apiBaseUrl, uid);
    const bundle = data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    const revision = data["cloudflare-preview-revision"];
    if (!session || !bundle || !revision) {
      setError("管理者ログイン・対象大会・公開基準を確認してください。");
      return;
    }
    // 未確定大会などの事前条件も、共通のエラー表示で利用者へ伝えます。
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await publishWorkspaceTournament({
        ...session, uid: uid, bundle, revision, draftToken: draftTokens[selectedTournamentId],
        assertCanEditTournament,
        currentDraftTargetKey: () => currentDraftTargetKey(selectedTournamentId, revision),
        loadConfirmedWorkspace, refreshData, recover: handleRecoverTournamentPublication,
        onActiveDraft: setActiveDraft, onDraftToken: token => setDraftTokens({ [selectedTournamentId]: token }),
        onError: setError, onStatus: setStatus, onProgress,
      });
    } finally {
      setIsBusy(false);
    }
  }

  /** 読込失敗画面からも、固定された大会申請だけを使って公開を再試行します。 */
  async function handleRecoverTournamentPublication(onProgress: (message: string) => void = setStatus): Promise<void> {
    const session = readWorkspacePublicationSession(apiBaseUrl, uid);
    if (!session) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    try {
      await recoverTournamentPublication({
        ...session, uid: uid,
        loadConfirmedWorkspace, refreshData, onProgress,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "大会の公開復旧に失敗しました。");
    } finally {
      setIsBusy(false);
    }
  }

  return { handlePublishMasterDraft, handleSaveCloudflarePreview, handleRecoverTournamentPublication };
}
