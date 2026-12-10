import { canEditPlayer, canEditTournament, canManageGlobalData } from "@shared/access";
import { applyWorkspaceNoticeDraft } from "@workspace/features/notices/noticeDraftChanges";
import type { PartsData, PlayerRecord, WorkspaceAccess } from "@shared/types";
import { parseTournamentDraft } from "@workspace/features/tournament-drafts/draftModel";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { draftPlayerRecord, parseMasterDraft, playerDraftBaseKey } from "./draftModel";
import type { ActiveWorkspaceDraft, MasterDraftValue } from "./types";

type DraftNavigation =
  | { page: "matches"; id: string; token: string }
  | { page: "players" | "parts" | "notices"; key: string; token: string };

const MASTER_DRAFT_PAGES = {
  player: "players",
  parts: "parts",
  notice: "notices",
} as const satisfies Record<MasterDraftValue["kind"], Exclude<DraftNavigation["page"], "matches">>;

interface RestoredDraft {
  data: WorkspaceData;
  parts: PartsData;
  navigation?: DraftNavigation;
}

/** 公開済み基準を変更せず、権限と版が一致する一時保存だけを画面用データへ合成します。 */
export async function applyWorkspaceDraftOnLoad({
  access, serverDraft, committed, loadedData, loadedParts,
  replaceTournamentBundle, recalculateWorkspaceInWorker,
}: {
  access: WorkspaceAccess;
  serverDraft: ActiveWorkspaceDraft | undefined;
  committed: PlayerRecord[];
  loadedData: WorkspaceData;
  loadedParts: PartsData;
  replaceTournamentBundle: (data: WorkspaceData, replacement: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
}): Promise<RestoredDraft> {
  const revision = loadedData["cloudflare-preview-revision"] ?? 0;
  if (!serverDraft) return { data: loadedData, parts: loadedParts };
  if (serverDraft["draft-kind"] === "tournament-drafts") {
    const id = serverDraft["target-id"];
    const item = parseTournamentDraft(serverDraft.document, id);
    const existing = loadedData.tournaments.find(bundle => bundle.tournament["tournament-id"] === id);
    const canRestore = canEditTournament(access, item.bundle.tournament)
      && (!existing || canEditTournament(access, existing.tournament));
    if (!canRestore) throw new Error("一時保存した大会の編集権限がありません。");
    if (item.document["base-revision"] !== revision) {
      throw new Error("一時保存の公開基準が変更されています。下書きは保持しています。");
    }
    loadedData = await recalculateWorkspaceInWorker(existing
      ? replaceTournamentBundle(loadedData, item.bundle)
      : { ...loadedData, tournaments: [item.bundle, ...loadedData.tournaments] });
    return { data: loadedData, parts: loadedParts, navigation: { page: "matches", id, token: item.document["draft-token"] } };
  }
  const kind = serverDraft["draft-kind"];
  const id = serverDraft["target-id"];
  const { document, value } = parseMasterDraft(serverDraft.document, id, kind);
  if (document["base-revision"] !== revision) {
    throw new Error("一時保存の公開基準が変更されています。下書きは保持しています。");
  }
  if (kind !== "player-drafts" && !canManageGlobalData(access)) throw new Error("編集権限がありません。");
  if (value.kind === "player") {
    const original = committed.find(player => player["management-id"] === id);
    const isCommittedDraft = !!serverDraft["commit-started"] && !!value.player
      && playerDraftBaseKey(original) === playerDraftBaseKey(value.player);
    if (!isCommittedDraft && playerDraftBaseKey(original) !== value["base-player-key"]) throw new Error("確定選手情報が変更されています。");
    if ([original, value.player].some(player => !!player && !canEditPlayer(access, player))) throw new Error("選手の編集権限がありません。");
    const players = loadedData.players.filter(player => player["management-id"] !== id);
    if (value.player) players.push(draftPlayerRecord(value.player));
    else if (original?.["firebase-uid"] || loadedData.tournaments.some(bundle => bundle.matches.some(match => Object.values(match).includes(id)))) throw new Error("使用済み選手は削除できません。");
    players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
    loadedData = await recalculateWorkspaceInWorker({ ...loadedData, players });
  } else if (value.kind === "parts") {
    loadedParts = value.parts;
  } else {
    loadedData = { ...loadedData, notices: applyWorkspaceNoticeDraft(loadedData.notices, id, value.notice) };
  }
  return { data: loadedData, parts: loadedParts, navigation: {
    page: MASTER_DRAFT_PAGES[value.kind],
    key: `${kind}:${id}`, token: document["draft-token"],
  } };
}
