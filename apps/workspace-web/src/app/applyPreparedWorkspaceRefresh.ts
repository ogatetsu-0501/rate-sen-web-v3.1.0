import type { Dispatch, SetStateAction } from "react";
import type { PartsData, PendingLoginCredential, PlayerRecord, RatingStateDocument } from "@shared/types";
import type { WorkspacePageKey } from "@workspace/features/workspace-navigation/navigation";
import type { PublishedDraftBase } from "@workspace/features/workspace-drafts/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { prepareWorkspaceRefresh } from "./prepareWorkspaceRefresh";

type PreparedWorkspace = NonNullable<Awaited<ReturnType<typeof prepareWorkspaceRefresh>>>;

interface ApplyPreparedWorkspaceTarget {
  isStaticWorkspace: boolean;
  savePartsDraft: (parts: PartsData, timestamp: string) => void;
  replacePartsDraftFromPublished: (parts: PartsData) => void;
  isPartsDraftDirty: () => boolean;
  setDraftTokens: (tokens: Record<string, string>) => void;
  setMasterDraftTokens: (tokens: Record<string, string>) => void;
  setCurrentPage: (page: WorkspacePageKey) => void;
  setSelectedTournamentId: Dispatch<SetStateAction<string>>;
  setPendingCredentials: (credentials: PendingLoginCredential[]) => void;
  setCommittedPlayers: (players: PlayerRecord[]) => void;
  setPublishedRatingState: (ratingState: RatingStateDocument | null) => void;
  setPartsData: (parts: PartsData) => void;
  setPartsDirty: (isDirty: boolean) => void;
  setData: (data: WorkspaceData) => void;
  setPublishedDraftBase: (base: PublishedDraftBase) => void;
  setStatus: (message: string) => void;
}

/** 最新と照合済みの再読込結果を、既存の順序で画面と端末の下書きへ反映します。 */
export function applyPreparedWorkspaceRefresh({
  serverDraft, nextBase, didRebase, committed, currentPublishedRatingState,
  resolvedLoadState, loadedData, loadedParts, navigation,
}: PreparedWorkspace, target: ApplyPreparedWorkspaceTarget): PreparedWorkspace["resolvedLoadState"] {
  if (navigation) {
    if (navigation.page === "matches") {
      target.setDraftTokens({ [navigation.id]: navigation.token });
      target.setSelectedTournamentId(navigation.id);
    } else {
      target.setMasterDraftTokens({ [navigation.key]: navigation.token });
    }
    target.setCurrentPage(navigation.page);
  }
  if (target.isStaticWorkspace) {
    if (serverDraft?.["draft-kind"] === "parts-drafts") target.savePartsDraft(loadedParts, loadedParts["updated-at"]);
    else target.replacePartsDraftFromPublished(loadedParts);
    target.setPendingCredentials([]);
  }
  target.setCommittedPlayers(committed);
  target.setPublishedRatingState(currentPublishedRatingState);
  target.setPartsData(loadedParts);
  target.setPartsDirty(target.isPartsDraftDirty());
  target.setData(loadedData);
  target.setSelectedTournamentId((current) => {
    const isCurrentPresent = loadedData.tournaments.some((bundle) => bundle.tournament["tournament-id"] === current);
    return isCurrentPresent
      ? current
      : loadedData.tournaments.at(0)?.tournament["tournament-id"] ?? "";
  });
  if (target.isStaticWorkspace) target.setPublishedDraftBase(nextBase);
  if (didRebase) target.setStatus("編集対象が変更されていないため、一時保存を最新の公開基準へ更新しました。「公開情報を更新」から再実行できます。");
  return resolvedLoadState;
}
