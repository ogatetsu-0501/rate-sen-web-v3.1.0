import type { MonthlyTournamentPrivateEntry } from "@shared/types";

type RestorablePrivateEntry = Omit<MonthlyTournamentPrivateEntry, "results"> & {
  results: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function isPrivateEntry(value: unknown): value is RestorablePrivateEntry {
  if (!isRecord(value) || !isRecord(value.results) || !isRecord(value["bey-entries"])) return false;
  const changes = value["rating-changes-by-match"];
  const basis = value["match-rating-basis"];
  return Object.values(value["bey-entries"]).every(entries => Array.isArray(entries)
    && entries.every(entry => isRecord(entry) && isStringList(entry.parts)))
    && ["created-by-uid", "owner-uid"].every(key => value[key] === undefined || typeof value[key] === "string")
    && (value["manager-uids"] === undefined || isStringList(value["manager-uids"]))
    && (value["grants-next-placement-rating-protection"] === undefined || typeof value["grants-next-placement-rating-protection"] === "boolean")
    && (changes === undefined || (isRecord(changes) && Object.values(changes).every(row => isRecord(row)
      && Object.values(row).every(Number.isFinite))))
    && (basis === undefined || (isRecord(basis) && Object.values(basis).every(row => isRecord(row)
      && ["rating-before", "deviation-before", "rating-after", "contribution-deviation"].every(key => Number.isFinite(row[key])))));
}

/** 復号後も形式は保証されないので、復元する大会だけを検証します。 */
export function readPrivateTournamentEntry(value: unknown, tournamentId: string): RestorablePrivateEntry {
  if (!isPrivateEntry(value)) throw new Error(`大会 ${tournamentId} の詳細データが不正です。`);
  return value;
}

export function readPrivateTournamentMonth(value: unknown, month: string): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value.tournaments)) {
    throw new Error(`${month} の非公開データの形式が不正です。`);
  }
  return value.tournaments;
}
