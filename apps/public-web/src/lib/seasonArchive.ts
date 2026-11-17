import type { MonthlyTournamentEntry } from "@shared/types";

/** シーズン単位の公開データ。非公開スコアは投稿単位で別途暗号化されています。 */
export interface SeasonArchive {
  version: 2;
  "season-id": string;
  tournaments: Record<string, {
    "public-data": MonthlyTournamentEntry;
    "private-data": unknown;
  }>;
}

/** 公開サイトが参照する公開部分だけを安全に取り出します。 */
export function parseSeasonPublicTournaments(
  value: unknown,
  seasonId: string,
): Record<string, MonthlyTournamentEntry> {
  const archive = value as Partial<SeasonArchive> | null;
  const isValidArchive = !!archive
    && archive.version === 2
    && archive["season-id"] === seasonId
    && !!archive.tournaments
    && typeof archive.tournaments === "object"
    && !Array.isArray(archive.tournaments);
  if (!isValidArchive) {
    throw new Error("シーズン大会JSONの形式またはシーズンIDが不正です。");
  }

  const tournaments: Record<string, MonthlyTournamentEntry> = {};
  for (const [tournamentId, entry] of Object.entries(archive.tournaments)) {
    const item = entry?.["public-data"];
    const isValidTournament = !!tournamentId
      && !!item
      && typeof item["held-on"] === "string"
      && !!item["held-on"]
      && typeof item["tournament-name"] === "string"
      && Array.isArray(item["participant-ids"])
      && Array.isArray(item.matches)
      && Array.isArray(item.ratings);
    if (!isValidTournament) {
      throw new Error("シーズン大会JSONに破損した公開データがあります。");
    }
    tournaments[tournamentId] = item;
  }
  return tournaments;
}
