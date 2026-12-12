import { STATIC_DATA_PATHS } from "@shared/constants";
import { buildNoticesData } from "@shared/notices";
import { buildStaticDataFiles } from "@core/static-data";
import { ensurePrivateDataKeyDocument } from "@workspace/lib/firebase";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import { deployStaticDataToHosting } from "./hostingPublisher";
import { prepareTournamentStaticRepublishFiles } from "./tournamentStaticRepublish";
import type { HostingWorkspacePublicationInput, HostingWorkspacePublicationResult } from "./types";

/** 旧Hostingの全体公開・大会のみ再公開の共通工程です。現行Static Assetsには接続しません。 */
export async function publishHostingWorkspace(input: HostingWorkspacePublicationInput): Promise<HostingWorkspacePublicationResult> {
  if (readWorkspaceConnection().mode !== "legacy-hosting") {
    throw new Error("Cloudflare接続中は旧Hostingへ公開できません。");
  }
  const { data, partsData, accessToken, onProgress } = input;
  const publishData = data["rating-state"] ? data : await recalculateWorkspaceInWorker(data);
  const ratingState = publishData["rating-state"];
  if (!ratingState) {
    throw new Error("レート状態を生成できませんでした。");
  }

  // どちらの公開でも同じレート状態・鍵で公開用JSONを生成します。
  onProgress("共通復号鍵を確認しています…");
  const keyDocument = await ensurePrivateDataKeyDocument();
  onProgress(input.kind === "all" ? "月別大会JSONを生成・暗号化しています…" : "大会一覧・月別大会JSONを再生成しています…");
  const generatedFiles = await buildStaticDataFiles(publishData.players, publishData.tournaments, partsData, ratingState, keyDocument);

  // 大会のみの再公開では他の確定JSONをそのまま保持します。
  if (input.kind === "tournaments") {
    onProgress("現在公開中の大会以外のJSONを保持しています…");
    const files = await prepareTournamentStaticRepublishFiles(generatedFiles);
    onProgress("大会データだけを差し替えて再公開しています…");
    await deployStaticDataToHosting(files, accessToken, onProgress);
  } else {
    generatedFiles[STATIC_DATA_PATHS.notices] = JSON.stringify(buildNoticesData(publishData.notices));
    generatedFiles[STATIC_DATA_PATHS.statistics] = JSON.stringify(input.statistics);
    onProgress("お知らせ・統計JSONを追加しています…");
    await deployStaticDataToHosting(generatedFiles, accessToken, onProgress);
  }
  return { publishData, ratingState };
}
