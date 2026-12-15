import { STATIC_DATA_PATHS } from "@shared/constants";
import { withReadDeadline } from "@shared/readDeadline";
import type { StaticDataFiles } from "@shared/types";

const TOURNAMENT_DATA_PREFIX = "/data/tournaments/";

const PRESERVED_STATIC_PATHS = [
  STATIC_DATA_PATHS.players,
  STATIC_DATA_PATHS.parts,
  STATIC_DATA_PATHS.ratingState,
  STATIC_DATA_PATHS.notices,
  STATIC_DATA_PATHS.statistics,
] as const;

function dataSiteBaseUrl(): string {
  const baseUrl = import.meta.env.VITE_DATA_SITE_BASE_URL?.trim().replace(/\/+$/, "") ?? "";
  if (!baseUrl) {
    throw new Error("VITE_DATA_SITE_BASE_URL を設定してください。");
  }
  return baseUrl;
}

async function loadPublishedStaticFile(path: string): Promise<string> {
  return withReadDeadline("公開済みデータ", async signal => {
    const response = await fetch(
      `${dataSiteBaseUrl()}${path}?republish=${Date.now()}`,
      { cache: "no-store", signal },
    );
    if (!response.ok) {
      throw new Error(`現在公開中の ${path} を取得できませんでした (${response.status})。`);
    }
    return response.text();
  });
}

/**
 * Firebase HostingのVersionは全ファイルの集合なので、
 * 「大会だけ再公開」でも大会以外の現行公開JSONを同じVersionへ含める必要があります。
 * 現行公開JSONをそのまま保持し、大会一覧・月別大会JSONだけを新生成内容へ差し替えます。
 */
export async function prepareTournamentStaticRepublishFiles(
  generatedFiles: StaticDataFiles,
  loadPublishedFile: (path: string) => Promise<string> = loadPublishedStaticFile,
): Promise<StaticDataFiles> {
  const tournamentFiles = Object.fromEntries(
    Object.entries(generatedFiles).filter(([path]) => {
      return path === STATIC_DATA_PATHS.tournamentIndex
        || path.startsWith(TOURNAMENT_DATA_PREFIX);
    }),
  );

  if (!tournamentFiles[STATIC_DATA_PATHS.tournamentIndex]) {
    throw new Error("再生成した大会一覧JSONが見つかりません。");
  }

  const preservedEntries = await Promise.all(
    PRESERVED_STATIC_PATHS.map(async (path) => {
      return [path, await loadPublishedFile(path)] as const;
    }),
  );

  return {
    ...Object.fromEntries(preservedEntries),
    ...tournamentFiles,
  };
}
