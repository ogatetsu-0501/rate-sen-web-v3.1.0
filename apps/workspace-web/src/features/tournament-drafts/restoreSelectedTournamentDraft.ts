import { assertSelectedDraft } from "@workspace/features/workspace-drafts/selectedDraft";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { loadTournamentDraft } from "./firestoreDrafts";
import type { RestoreSelectedTournamentDraftOptions } from "./types";

/** 選んだ大会下書きを照合し、画面へ反映する前にレートの再計算まで済ませます。 */
export async function restoreSelectedTournamentDraft({
  uid, summary, data, assertCanEditTournament, replaceTournamentBundle,
}: RestoreSelectedTournamentDraftOptions): Promise<WorkspaceData> {
  const item = await loadTournamentDraft(uid, summary.id);
  assertSelectedDraft(item.document, summary, data["cloudflare-preview-revision"] ?? 0);
  const existing = data.tournaments.find(bundle => bundle.tournament["tournament-id"] === summary.id);
  assertCanEditTournament(item.bundle.tournament);
  if (existing) assertCanEditTournament(existing.tournament);
  const nextData = existing
    ? replaceTournamentBundle(data, item.bundle)
    : { ...data, tournaments: [item.bundle, ...data.tournaments] };
  return recalculateWorkspaceInWorker(nextData);
}
