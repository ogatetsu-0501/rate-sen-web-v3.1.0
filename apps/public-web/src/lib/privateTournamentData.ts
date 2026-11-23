import { decryptJson } from "@shared/crypto";
import type {
  MonthlyTournamentData,
  MonthlyTournamentPrivateData,
  MonthlyTournamentPrivateEntry,
  PrivateDataKeyDocument,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { loadMonthlyTournamentData, loadTournamentAssetV2 } from "./publicData";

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

/**
 * v2では大会単位の暗号文を復号します。
 * 鍵を取得できる有効なログインユーザー以外には呼び出されません。
 */
async function decryptTournamentAsset(
  index: PublicTournamentIndexEntry,
  keyDocument: PrivateDataKeyDocument,
): Promise<DecryptedTournamentData> {
  const asset = await loadTournamentAssetV2(index);
  const encrypted = asset["private-data"];
  const key = keyDocument.keys[encrypted["key-id"]];
  if (!key) {
    throw new Error(`大会 ${index["tournament-id"]} の復号鍵が見つかりません。`);
  }

  const privateData = await decryptJson<MonthlyTournamentPrivateEntry>(encrypted, key);
  const hasResults = !!privateData?.results && typeof privateData.results === "object";
  const hasBeyEntries = !!privateData?.["bey-entries"] && typeof privateData["bey-entries"] === "object";
  if (!hasResults || !hasBeyEntries) {
    throw new Error(`大会 ${index["tournament-id"]} の詳細データが不正です。`);
  }
  return { index, publicData: asset["public-data"], privateData };
}

/**
 * v1（月別暗号文）とv2（大会別暗号文）が混在しても同じ順序で返します。
 * 旧形式を読まなくなったあとも、既存公開済み大会を失わないようにします。
 */
export async function loadDecryptedTournamentData(
  tournaments: PublicTournamentIndexEntry[],
  keyDocument: PrivateDataKeyDocument,
): Promise<DecryptedTournamentData[]> {
  const legacy = tournaments.filter((index) => !index["asset-path"]);
  const months = [...new Set(legacy.map((index) => index.month))];
  const monthlyFiles = await Promise.all(
    months.map((month) => loadMonthlyTournamentData(month)),
  );
  const monthlyByMonth = new Map(monthlyFiles.map((data) => [data.month, data]));
  const privateFiles = await Promise.all(monthlyFiles.map(async (monthlyData) => [
    monthlyData.month,
    await decryptMonthlyData(monthlyData, keyDocument),
  ] as const));
  const privateByMonth = new Map(privateFiles);

  return Promise.all(tournaments.map(async (index) => {
    if (index["asset-path"]) {
      return decryptTournamentAsset(index, keyDocument);
    }
    const monthly = monthlyByMonth.get(index.month);
    const privateMonth = privateByMonth.get(index.month);
    const publicData = monthly?.tournaments[index["tournament-id"]];
    const privateData = privateMonth?.tournaments[index["tournament-id"]];
    if (!publicData || !privateData) {
      throw new Error(`大会 ${index["tournament-id"]} の詳細データがありません。`);
    }
    return { index, publicData, privateData };
  }));
}
