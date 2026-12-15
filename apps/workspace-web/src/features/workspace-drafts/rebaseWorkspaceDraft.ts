import { isConfirmedPublicationRevision } from "@workspace/features/publish/cloudflarePublicationProtocol";
import { canEditPlayer, canEditTournament } from "@shared/access";
import type { PlayerRecord, WorkspaceAccess } from "@shared/types";
import type { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { parseTournamentDraft } from "@workspace/features/tournament-drafts/draftModel";
import { saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { assertDraftRebase, draftTargetKey, parseMasterDraft, playerDraftBaseKey } from "./draftModel";
import { saveMasterDraft } from "./firestoreDrafts";
import { PUBLICATION_IN_PROGRESS_RELOAD_MESSAGE } from "./messages";
import type { ActiveWorkspaceDraft, PublishedDraftBase } from "./types";

interface RebaseWorkspaceDraftOptions {
  access: WorkspaceAccess;
  draft: ActiveWorkspaceDraft;
  nextBase: PublishedDraftBase;
  committed: PlayerRecord[];
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
  assertCanManageGlobal: () => void;
}

/** 公開版と編集対象が一致している場合にだけ下書きの基準を更新します。 */
export async function rebaseWorkspaceDraft({
  access, draft, nextBase, committed, loadPublicationStatus, assertCanManageGlobal,
}: RebaseWorkspaceDraftOptions): Promise<ActiveWorkspaceDraft> {
  const revision = nextBase.revision;
  const kind = draft["draft-kind"];
  const id = draft["target-id"];
  // 配信中に異なる版の静的JSONが混ざった場合は基準を書き換えません。
  const state = await loadPublicationStatus();
  if (!isConfirmedPublicationRevision(state, revision) || state["publication-reserved"]) {
    throw new Error(PUBLICATION_IN_PROGRESS_RELOAD_MESSAGE);
  }
  const targetKey = kind === "player-drafts" ? undefined : await draftTargetKey({ kind, id, base: nextBase });
  const playerDraft = kind === "player-drafts" ? parseMasterDraft(draft.document, id, kind).value : undefined;
  const currentPlayer = committed.find(player => player["management-id"] === id);
  const isPlayerBaseMatching = playerDraft?.kind === "player"
    && playerDraftBaseKey(currentPlayer) === playerDraft["base-player-key"]
    && [currentPlayer, playerDraft.player].every(player => !player || canEditPlayer(access, player));
  assertDraftRebase({ draft: draft, revision, targetKey, isPlayerBaseMatching });
  let saved;
  if (kind === "tournament-drafts") {
    const { bundle } = parseTournamentDraft(draft.document, id);
    const current = nextBase.data.tournaments.find(item => item.tournament["tournament-id"] === id);
    if (!canEditTournament(access, bundle.tournament) || (current && !canEditTournament(access, current.tournament))) {
      throw new Error("一時保存した大会の編集権限がありません。");
    }
    saved = await saveTournamentDraft({ uid: access.uid, bundle, baseRevision: revision,
      baseTargetKey: targetKey, expectedToken: draft.document["draft-token"] });
  } else {
    if (kind !== "player-drafts") assertCanManageGlobal();
    const { value } = parseMasterDraft(draft.document, id, kind);
    saved = await saveMasterDraft({ uid: access.uid, id, value, baseRevision: revision,
      baseTargetKey: targetKey, expectedToken: draft.document["draft-token"] });
  }
  return { "draft-kind": kind, "target-id": id, document: saved };
}
