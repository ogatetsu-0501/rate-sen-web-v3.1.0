import { getFunctions, httpsCallable } from "firebase/functions";
import type { ManagedTournamentPublication } from "@core/types/publicationType";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { getWorkspaceFirebaseClients } from "./clients";

const FUNCTIONS_REGION = "asia-northeast1";

/** サーバー側の大会保存結果です。 */
export interface TournamentSaveResponse {
  "tournament-id": string;
  "saved-revision": number;
}

/** 公開サーバーによる全大会集計・Hosting切替の結果です。 */
export interface TournamentPublicationResponse extends TournamentSaveResponse {
  "hosting-version": string;
  "published-tournament-count": number;
}

/**
 * Cloud FunctionsはFirebase認証済みユーザーだけが呼び出せます。
 * ブラウザからFirestoreの公開スナップショットやHostingを直接書き換えません。
 */
function tournamentCallable<TInput, TOutput>(name: string) {
  const { app } = getWorkspaceFirebaseClients();
  const functions = getFunctions(app, FUNCTIONS_REGION);
  return httpsCallable<TInput, TOutput>(functions, name);
}

/** 自分が担当する管理用大会データを取得します。 */
export async function listManagedTournamentDrafts(): Promise<ManagedTournamentPublication[]> {
  const callable = tournamentCallable<void, { records: ManagedTournamentPublication[] }>(
    "listManagedTournamentDrafts",
  );
  const response = await callable();
  return response.data.records;
}

/** 大会の編集中原稿だけを保存します。一般公開データは変更しません。 */
export async function saveTournamentDraftToCloud(
  bundle: TournamentBundle,
  expectedRevision: number,
): Promise<TournamentSaveResponse> {
  const callable = tournamentCallable<
    { bundle: TournamentBundle; expectedRevision: number },
    TournamentSaveResponse
  >("saveTournamentDraft");
  const response = await callable({ bundle, expectedRevision });
  return response.data;
}

/**
 * 画面の現在の原稿を先に保存し、確定済みなら全体レート・統計を再生成して公開します。
 * 保存ボタンを事前に押さなくてもよいようにします。
 */
export async function publishTournamentToCloud(
  bundle: TournamentBundle,
  expectedRevision: number,
): Promise<TournamentPublicationResponse> {
  const callable = tournamentCallable<
    { bundle: TournamentBundle; expectedRevision: number },
    TournamentPublicationResponse
  >("publishTournament");
  const response = await callable({ bundle, expectedRevision });
  return response.data;
}

/** 公開状態が不明な操作を、スーパー管理者がHostingの現行Versionと照合して復旧します。 */
export async function recoverTournamentPublicationFromCloud(
  operationId: string,
): Promise<{ recovered: boolean; "hosting-version": string }> {
  const callable = tournamentCallable<
    { "operation-id": string },
    { recovered: boolean; "hosting-version": string }
  >("recoverTournamentPublication");
  const response = await callable({ "operation-id": operationId });
  return response.data;
}

/** 旧データの全件照合に使う件数・試合数・採用ベイ数・得点合計です。 */
export interface LegacyMigrationTotals {
  "tournament-count": number;
  "participant-entry-count": number;
  "completed-match-count": number;
  "bey-entry-count": number;
  "score-total": number;
}

/** 月別集計を含めた、Firestoreを変更しない移行プレビューです。 */
export interface LegacyMigrationPreview {
  "tournament-count": number;
  "existing-record-count": number;
  "legacy-index-hash": string;
  months: string[];
  totals: LegacyMigrationTotals;
  "month-summaries": Array<LegacyMigrationTotals & { month: string }>;
}

/** 現行Hostingの旧公開大会を復元し、移行対象を読み取り専用で確認します。 */
export async function previewLegacyTournamentMigrationFromCloud(): Promise<LegacyMigrationPreview> {
  const callable = tournamentCallable<void, LegacyMigrationPreview>("previewLegacyTournamentMigration");
  const response = await callable();
  return response.data;
}

/** 直前のプレビューを再検証し、差分がなければ旧公開大会をFirestoreへ移行します。 */
export async function applyLegacyTournamentMigrationFromCloud(
  preview: LegacyMigrationPreview,
): Promise<{ "migration-complete": boolean; "tournament-count": number }> {
  const callable = tournamentCallable<
    { "legacy-index-hash": string; "tournament-count": number; confirm: string },
    { "migration-complete": boolean; "tournament-count": number }
  >("applyLegacyTournamentMigration");
  const response = await callable({
    "legacy-index-hash": preview["legacy-index-hash"],
    "tournament-count": preview["tournament-count"],
    confirm: "IMPORT-VERIFIED-TOURNAMENTS",
  });
  return response.data;
}
