import { decryptJson } from "@shared/crypto";
import type {
  MonthlyTournamentData,
  MonthlyTournamentPrivateData,
  PrivateDataKeyDocument,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { loadMonthlyTournamentData } from "./publicData";

const privateMonthCache = new Map<string, Promise<MonthlyTournamentPrivateData>>();

export interface DecryptedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentData["tournaments"][string];
  privateData: MonthlyTournamentPrivateData["tournaments"][string];
}

function decryptMonthlyData(
  monthlyData: MonthlyTournamentData,
  keyDocument: PrivateDataKeyDocument,
): Promise<MonthlyTournamentPrivateData> {
  const keyId = monthlyData["private-data"]["key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    return Promise.reject(new Error(`${monthlyData.month} の復号鍵 ${keyId} が見つかりません。`));
  }

  const cacheKey = `${monthlyData.month}:${keyId}`;
  const cached = privateMonthCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const request = decryptJson<MonthlyTournamentPrivateData>(monthlyData["private-data"], key)
    .catch((error: unknown) => {
      privateMonthCache.delete(cacheKey);
      throw error;
    });
  privateMonthCache.set(cacheKey, request);
  return request;
}

export async function loadDecryptedTournamentData(
  tournaments: PublicTournamentIndexEntry[],
  keyDocument: PrivateDataKeyDocument,
): Promise<DecryptedTournamentData[]> {
  const months = [...new Set(tournaments.map((tournament) => tournament.month))];
  const monthlyFiles = await Promise.all(months.map((month) => loadMonthlyTournamentData(month)));
  const monthlyByMonth = new Map(monthlyFiles.map((data) => [data.month, data]));
  const privateFiles = await Promise.all(monthlyFiles.map(async (monthlyData) => [
    monthlyData.month,
    await decryptMonthlyData(monthlyData, keyDocument),
  ] as const));
  const privateByMonth = new Map(privateFiles);

  return tournaments.flatMap((index) => {
    const monthly = monthlyByMonth.get(index.month);
    const privateMonth = privateByMonth.get(index.month);
    const publicTournament = monthly?.tournaments[index["tournament-id"]];
    const privateTournament = privateMonth?.tournaments[index["tournament-id"]];
    return publicTournament && privateTournament
      ? [{ index, publicData: publicTournament, privateData: privateTournament }]
      : [];
  });
}
