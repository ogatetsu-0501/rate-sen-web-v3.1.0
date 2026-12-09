import type { TournamentRecord } from "@shared/types";
import { assertSelectedDraft } from "@workspace/features/workspace-drafts/selectedDraft";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { loadTournamentDraft } from "./firestoreDrafts";
import type { TournamentDraftSummary } from "./types";

/** 選んだ大会下書きを照合し、画面へ反映する前にレートの再計算まで済ませます。 */
export async function restoreSelectedTournamentDraft({
  uid, summary, data, assertCanEditTournament, replaceTournamentBundle,
}: {
  uid: string;
  summary: Pick<TournamentDraftSummary, "id" | "token">;
  data: WorkspaceData;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  replaceTournamentBundle: (data: WorkspaceData, replacement: TournamentBundle) => WorkspaceData;
}): Promise<WorkspaceData> {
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
