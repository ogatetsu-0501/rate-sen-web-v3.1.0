import type { ActiveWorkspaceDraft, DraftCollection } from "@workspace/features/workspace-drafts/types";
import type { WorkspacePageKey } from "@workspace/types/workspaceType";

const DRAFT_PAGE: Record<DraftCollection, WorkspacePageKey> = {
  "tournament-drafts": "tournaments",
  "player-drafts": "players",
  "parts-drafts": "parts",
  "notice-drafts": "notices",
};

/** 下書きによって使えるタブと、公開を再試行できる状態を揃えます。 */
export function workspaceDraftControls(
  draft: ActiveWorkspaceDraft | undefined,
  activePage: WorkspacePageKey,
  isCloudflare: boolean,
  isSuperAdmin: boolean,
) {
  const activeDraft = isCloudflare ? draft : undefined;
  const draftKind = activeDraft?.["draft-kind"];
  const canPublishMaster = draftKind === "player-drafts"
    || (isSuperAdmin && (draftKind === "parts-drafts" || draftKind === "notice-drafts"));
  const canRecoverTournament = draftKind === "tournament-drafts"
    && !!activeDraft?.["is-publishing"] && !!activeDraft["commit-started"];
  const isLockedPage = !!activeDraft && activePage !== "export" && activePage !== DRAFT_PAGE[activeDraft["draft-kind"]];
  return { activeDraft, canPublishMaster, canRecoverTournament, isLockedPage };
}
