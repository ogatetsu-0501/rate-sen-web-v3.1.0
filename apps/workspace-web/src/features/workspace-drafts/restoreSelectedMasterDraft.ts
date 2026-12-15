import { canEditPlayer } from "@shared/access";
import type { NoticeEntry, PartsData, PlayerRecord, WorkspaceAccess } from "@shared/types";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { draftPlayerRecord, playerDraftBaseKey } from "./draftModel";
import { loadMasterDraft } from "./firestoreDrafts";
import { assertSelectedDraft } from "./selectedDraft";
import type { MasterDraftCollection } from "./types";

type RestoredMasterDraft =
  | { kind: "player"; data: WorkspaceData }
  | { kind: "parts"; parts: PartsData }
  | { kind: "notice"; notice: NoticeEntry | null };

/** 選んだ下書きの版・権限を確認して、画面へ反映できる変更だけを返します。 */
export async function restoreSelectedMasterDraft({
  access, kind, summary, data, committedPlayers, protectedPlayerIds, usedPartIds,
  loadConfirmedPlayers, assertConfirmedRevision,
}: {
  access: WorkspaceAccess;
  kind: MasterDraftCollection;
  summary: { id: string; token: string };
  data: WorkspaceData;
  committedPlayers: PlayerRecord[];
  protectedPlayerIds: ReadonlySet<string>;
  usedPartIds: ReadonlySet<string>;
  loadConfirmedPlayers: (revision: number) => Promise<PlayerRecord[]>;
  assertConfirmedRevision: (revision: number) => Promise<void>;
}): Promise<RestoredMasterDraft> {
  const { document, value } = await loadMasterDraft(access.uid, kind, summary.id);
  assertSelectedDraft(document, summary, data["cloudflare-preview-revision"] ?? 0);
  if (value.kind === "player") {
    const latestPlayers = await loadConfirmedPlayers(document["base-revision"]);
    await assertConfirmedRevision(document["base-revision"]);
    const committed = latestPlayers.find(player => player["management-id"] === summary.id);
    const local = data.players.find(player => player["management-id"] === summary.id);
    const localCommitted = committedPlayers.find(player => player["management-id"] === summary.id);
    const baseKey = value["base-player-key"];
    const isMatchingPlayer = playerDraftBaseKey(committed) === baseKey && playerDraftBaseKey(localCommitted) === baseKey;
    if (!isMatchingPlayer) throw new Error("確定選手情報が変更されています。再読み込みして最新情報を確認してください。");
    const targets = [committed, local, value.player];
    const hasForbiddenPlayer = targets.some(player => !!player && !canEditPlayer(access, player));
    if (hasForbiddenPlayer) throw new Error("この選手の編集権限がありません。");
    const hasProtectedDeletion = !value.player && (protectedPlayerIds.has(summary.id) || !!committed?.["firebase-uid"] || !!local?.["firebase-uid"]);
    if (hasProtectedDeletion) throw new Error("参加履歴またはログイン登録がある選手は削除できません。");
    const players = data.players.filter(player => player["management-id"] !== summary.id);
    if (value.player) {
      const restored = draftPlayerRecord(value.player);
      // 認証UIDと所有者は確定マスターを信頼します。
      restored["firebase-uid"] = committed?.["firebase-uid"] ?? "";
      if (committed) {
        if (committed["created-by-uid"]) restored["created-by-uid"] = committed["created-by-uid"];
        else delete restored["created-by-uid"];
      } else {
        restored["created-by-uid"] = access.uid;
      }
      players.push(restored);
    }
    players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
    return { kind: "player", data: await recalculateWorkspaceInWorker({ ...data, players }) };
  } else if (value.kind === "parts") {
    if (usedPartIds.size === 0) return value;
    const missingIds = new Set(usedPartIds);
    for (const part of value.parts.parts) {
      missingIds.delete(part["part-id"]);
      if (missingIds.size === 0) return value;
    }
    throw new Error("使用済みパーツが不足しています。現在のマスターを確認してください。");
  }
  return value;
}
