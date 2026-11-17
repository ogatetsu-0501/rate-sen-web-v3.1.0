import type {
  EncryptedPayload,
  MonthlyTournamentEntry,
} from "@shared/types";

/** シーズンJSONでは大会の公開部分と非公開部分を別々に保持します。 */
interface SeasonArchive {
  version: 2;
  "season-id": string;
  tournaments: Record<string, {
    "public-data": MonthlyTournamentEntry;
    "private-data": EncryptedPayload;
  }>;
}

/** 旧月別表示・個人分析から同じシーズンデータを利用するための読み取り形式です。 */
export interface ParsedSeasonArchive {
  publicTournaments: Record<string, MonthlyTournamentEntry>;
  privatePayloads: Record<string, EncryptedPayload>;
}

/** 公開部分と大会ごとの暗号化部分を検査し、両方を取り出します。 */
export function parseSeasonArchive(value: unknown, seasonId: string): ParsedSeasonArchive {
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

  const entries = archive?.tournaments;
  if (!entries) {
    throw new Error("シーズン大会JSONに大会一覧がありません。");
  }

  const publicTournaments: Record<string, MonthlyTournamentEntry> = {};
  const privatePayloads: Record<string, EncryptedPayload> = {};

  for (const [tournamentId, entry] of Object.entries(entries)) {
    const item = entry?.["public-data"];
    const payload = entry?.["private-data"];
    const isValidTournament = !!tournamentId
      && !!item
      && typeof item["held-on"] === "string"
      && !!item["held-on"]
      && typeof item["tournament-name"] === "string"
      && Array.isArray(item["participant-ids"])
      && Array.isArray(item.matches)
      && Array.isArray(item.ratings);
    const isValidPayload = !!payload
      && typeof payload["key-id"] === "string"
      && !!payload["key-id"]
      && typeof payload.iv === "string"
      && !!payload.iv
      && typeof payload.ciphertext === "string"
      && !!payload.ciphertext;

    if (!isValidTournament || !isValidPayload) {
      throw new Error("シーズン大会JSONに破損した大会データがあります。");
    }

    publicTournaments[tournamentId] = item;
    privatePayloads[tournamentId] = payload;
  }

  return { publicTournaments, privatePayloads };
}
