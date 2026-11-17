import { decryptJson } from "@shared/crypto";
import type {
  MonthlyTournamentData,
  MonthlyTournamentPrivateData,
  MonthlyTournamentPrivateEntry,
  PrivateDataKeyDocument,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { loadMonthlyTournamentData, type PublicMonthlyData } from "./publicData";

const privateMonthCache = new Map<string, Promise<MonthlyTournamentPrivateData>>();
const privateSeasonCache = new WeakMap<PublicMonthlyData, Promise<MonthlyTournamentPrivateData>>();

export interface DecryptedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentData["tournaments"][string];
  privateData: MonthlyTournamentPrivateData["tournaments"][string];
}

/**
 * v2の大会別暗号化と旧v1の月別一括暗号化を両方復号します。
 * 大会別の暗号文は大会ID単位に復号するため、他の大会データを書き換えません。
 */
function decryptMonthlyData(
  monthlyData: PublicMonthlyData,
  keyDocument: PrivateDataKeyDocument,
): Promise<MonthlyTournamentPrivateData> {
  const individual = monthlyData["private-by-tournament"];
  if (individual) {
    const cached = privateSeasonCache.get(monthlyData);
    if (cached) {
      return cached;
    }

    const request = Promise.all(Object.entries(individual).map(async ([tournamentId, payload]) => {
      const secret = keyDocument.keys[payload["key-id"]];
      if (!secret) {
        throw new Error("大会 " + tournamentId + " の復号鍵が見つかりません。");
      }
      const data = await decryptJson<MonthlyTournamentPrivateEntry>(payload, secret);
      const isValidData = !!data
        && !!data.results
        && typeof data.results === "object"
        && !!data["bey-entries"]
        && typeof data["bey-entries"] === "object";
      if (!isValidData) {
        throw new Error("大会 " + tournamentId + " の非公開データが不正です。");
      }
      return [tournamentId, data] as const;
    })).then((entries): MonthlyTournamentPrivateData => ({
      tournaments: Object.fromEntries(entries),
    })).catch((error: unknown) => {
      privateSeasonCache.delete(monthlyData);
      throw error;
    });
    privateSeasonCache.set(monthlyData, request);
    return request;
  }

  // 旧版の月別一括暗号化は従来どおり復号します。
  const payload = monthlyData["private-data"];
  if (!payload) {
    return Promise.reject(new Error(monthlyData.month + " の非公開データが存在しません。"));
  }
  const keyId = payload["key-id"];
  const secret = keyDocument.keys[keyId];
  if (!secret) {
    return Promise.reject(new Error(monthlyData.month + " の復号鍵 " + keyId + " が見つかりません。"));
  }

  const cacheKey = monthlyData.month + ":" + keyId;
  const cached = privateMonthCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const request = decryptJson<MonthlyTournamentPrivateData>(payload, secret)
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
