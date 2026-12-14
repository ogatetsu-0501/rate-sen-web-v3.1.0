import type { PartsData, PendingLoginCredential, PlayerRecord, RatingStateDocument } from "@shared/types";
import type { PublishedDraftBase } from "@workspace/features/workspace-drafts/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { loadTerminalRestoreSnapshot } from "./loadTerminalRestoreSnapshot";

type TerminalRestoreSnapshot = Awaited<ReturnType<typeof loadTerminalRestoreSnapshot>>;

interface TerminalRestoreStateTarget {
  isStaticWorkspace: boolean;
  replacePartsDraftFromPublished: (parts: PartsData) => void;
  setPublishedDraftBase: (base: PublishedDraftBase) => void;
  setCommittedPlayers: (players: PlayerRecord[]) => void;
  setPublishedRatingState: (ratingState: RatingStateDocument | null) => void;
  setPartsData: (parts: PartsData) => void;
  setPartsDirty: (isDirty: boolean) => void;
  setPendingCredentials: (credentials: PendingLoginCredential[]) => void;
  setData: (workspace: WorkspaceData) => void;
  setSelectedTournamentId: (id: string) => void;
}

/** 照合済みの復元結果を画面と次回一時保存の基準へ反映します。それ以外の読み書きはしません。 */
export function applyTerminalRestoreSnapshot(
  { restoredData, publishedParts }: TerminalRestoreSnapshot,
  target: TerminalRestoreStateTarget,
): void {
  target.replacePartsDraftFromPublished(publishedParts);
  if (target.isStaticWorkspace) {
    target.setPublishedDraftBase({
      revision: restoredData["cloudflare-preview-revision"] ?? 0,
      data: restoredData,
      parts: publishedParts,
    });
  }
  target.setCommittedPlayers(restoredData.players);
  target.setPublishedRatingState(restoredData["rating-state"]);
  target.setPartsData(publishedParts);
  target.setPartsDirty(false);
  target.setPendingCredentials([]);
  target.setData(restoredData);
  target.setSelectedTournamentId(restoredData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
}
