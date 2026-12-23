import type { PendingLoginCredential, PlayerRecord } from "@shared/types";
import { draftPlayerRecord, playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import { applyPlayerDraftEdit, assertCanApplyPlayerChanges, prepareOwnedPlayerDraft, preparePlayerDraftDeletion } from "./playerDraftChanges";
import type { WorkspacePlayerActionsOptions } from "./types";

/** 選手の編集・削除・旧方式の反映だけを組み立てる。保存の境界は呼び出し元と共用する。 */
export function createWorkspacePlayerActions({
  access, data, committedPlayers, protectedPlayerIds, unsyncedPlayerIds, pendingCredentials, isStaticWorkspace,
  captureCurrent, recalculateWorkspaceInWorker, applyPlayersToFirebase, runBusy, persistMasterDraft, handlePublishMasterDraft,
  setData, setPendingCredentials, setCommittedPlayers, setError, setStatus,
}: WorkspacePlayerActionsOptions) {
  async function handleSavePlayerDraft(
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
    shouldPublish = false,
  ): Promise<void> {
    const { existing, ownedPlayer } = prepareOwnedPlayerDraft(access, data.players, player);
    const isCurrentSave = captureCurrent();
    let savedToken = "";
    await runBusy(async () => {
      const players = applyPlayerDraftEdit(data.players, ownedPlayer, !!existing);

      // 先にWorkerで計算し、成功した下書きだけを端末へ反映します。
      const updatedData = await recalculateWorkspaceInWorker({ ...data, players });
      // 再読込後や画面終了後に、旧版を基準とした選手下書きを送信しません。
      if (!isCurrentSave()) return;
      if (isStaticWorkspace) {
        const committed = committedPlayers.find(item => item["management-id"] === player["management-id"]);
        savedToken = await persistMasterDraft(player["management-id"], {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: draftPlayerRecord(ownedPlayer),
        }, isCurrentSave);
      }
      if (!isCurrentSave()) return;
      setData(updatedData);
      setPendingCredentials((current) => {
        const withoutPlayer = current.filter((item) => item["player-id"] !== player["management-id"]);
        return credential ? [...withoutPlayer, credential] : withoutPlayer;
      });
    }, isStaticWorkspace ? "選手情報をFirestoreへ一時保存しました。確定マスターは未更新です。" : "選手変更を端末内へ保存しました。Firestoreにはまだ反映していません。", isCurrentSave);
    if (isCurrentSave() && shouldPublish && !!savedToken) await handlePublishMasterDraft(savedToken);
  }

  async function handleDeletePlayerDraft(playerId: string): Promise<void> {
    const deletion = preparePlayerDraftDeletion({
      access, playerId, players: data.players, committedPlayers, protectedPlayerIds,
    });
    if (!deletion) return;
    if ("error" in deletion) {
      setError(deletion.error);
      return;
    }
    const isCurrentDelete = captureCurrent();
    let savedToken = "";
    if (isStaticWorkspace && !committedPlayers.some(player => player["management-id"] === playerId)) {
      throw new Error("未公開選手は一時保存を破棄してください。");
    }
    await runBusy(async () => {
      const updatedData = await recalculateWorkspaceInWorker({
        ...data,
        players: data.players.filter((player) => player["management-id"] !== playerId),
      });
      if (!isCurrentDelete()) return;
      if (isStaticWorkspace) {
        const committed = committedPlayers.find(item => item["management-id"] === playerId);
        savedToken = await persistMasterDraft(playerId, {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: null,
        }, isCurrentDelete);
      }
      if (!isCurrentDelete()) return;
      setData(updatedData);
      setPendingCredentials((current) => {
        return current.filter((credential) => credential["player-id"] !== playerId);
      });
    }, isStaticWorkspace ? "選手の削除予定をFirestoreへ一時保存しました。" : deletion.message, isCurrentDelete);
    if (isCurrentDelete() && isStaticWorkspace && savedToken) await handlePublishMasterDraft(savedToken);
  }

  async function handleApplyPlayers(): Promise<void> {
    if (isStaticWorkspace) {
      setError("Cloudflare版の個別確定処理は準備中です。");
      return;
    }
    if (!unsyncedPlayerIds.length) {
      setStatus("Firestoreへ反映する選手変更はありません。");
      return;
    }
    assertCanApplyPlayerChanges(access, data.players, committedPlayers, unsyncedPlayerIds);
    await runBusy(async () => {
      const updatedPlayers = await applyPlayersToFirebase(
        data.players,
        committedPlayers,
        unsyncedPlayerIds,
        pendingCredentials,
        protectedPlayerIds,
      );

      // Firebaseの更新結果からレートを計算し終えてから下書きへ反映します。
      const updatedData = await recalculateWorkspaceInWorker({
        ...data,
        players: updatedPlayers,
      });
      setCommittedPlayers(updatedPlayers);
      setPendingCredentials((current) => {
        const syncedIds = new Set(unsyncedPlayerIds);
        return current.filter((credential) => !syncedIds.has(credential["player-id"]));
      });
      setData(updatedData);
    }, `${unsyncedPlayerIds.length}件の選手変更をFirestoreへ反映しました。`);
  }

  return { handleSavePlayerDraft, handleDeletePlayerDraft, handleApplyPlayers };
}
