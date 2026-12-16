import { decryptJson } from "@shared/crypto";
import { readPrivateTournamentEntry, readPrivateTournamentMonth } from "@shared/privateTournamentValidation";
import type {
  MonthlyTournamentData,
  MonthlyTournamentPrivateEntry,
  PrivateDataKeyDocument,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { loadMonthlyTournamentData, loadTournamentAssetV2 } from "./publicData";

type MonthlyDecrypt = Promise<Record<string, unknown>>;
// 公開データの再読込で月別JSONが差し替わったら、復号結果も使い回さない。
const privateMonthCache = new WeakMap<MonthlyTournamentData, WeakMap<PrivateDataKeyDocument, MonthlyDecrypt>>();

export interface DecryptedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentData["tournaments"][string];
  privateData: MonthlyTournamentPrivateEntry;
}

export interface PersonalTournamentData {
  playerId: string;
  tournaments: DecryptedTournamentData[];
}

async function openPrivateTournament(encrypted: Parameters<typeof decryptJson>[0], key: string) {
  try {
    return await decryptJson<unknown>(encrypted, key);
  } catch {
    throw new Error("大会の詳細データを開けませんでした。公開情報を再読み込みしてください。");
  }
}

function decryptMonthlyData(
  monthlyData: MonthlyTournamentData,
  keyDocument: PrivateDataKeyDocument,
): Promise<Record<string, unknown>> {
  const keyId = monthlyData["private-data"]["key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    return Promise.reject(new Error(`${monthlyData.month} の復号鍵 ${keyId} が見つかりません。`));
  }

  let monthCache = privateMonthCache.get(monthlyData);
  if (!monthCache) {
    monthCache = new WeakMap();
    privateMonthCache.set(monthlyData, monthCache);
  }
  const cached = monthCache.get(keyDocument);
  if (cached) {
    return cached;
  }

  const request = openPrivateTournament(monthlyData["private-data"], key)
    .then(value => readPrivateTournamentMonth(value, monthlyData.month))
    .catch((error: unknown) => {
      if (monthCache.get(keyDocument) === request) monthCache.delete(keyDocument);
      throw error;
    });
  monthCache.set(keyDocument, request);
  return request;
}

/** 未記録のスコアは勝敗・統計に含めず、0点とは区別します。 */
function readViewerEntry(value: unknown, tournamentId: string): MonthlyTournamentPrivateEntry {
  const entry = readPrivateTournamentEntry(value, tournamentId);
  const scored: [string, [number, number]][] = [];
  for (const [matchId, score] of Object.entries(entry.results)) {
    if (!Array.isArray(score) || score.length !== 2
      || !score.every(value => value === null || Number.isFinite(value))) {
      throw new Error(`大会 ${tournamentId} のスコア形式が不正です。`);
    }
    const [left, right] = score;
    if (typeof left === "number" && typeof right === "number") scored.push([matchId, [left, right]]);
  }
  return { ...entry, results: Object.fromEntries(scored) };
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

  // Web Cryptoなどの例外は表示せず、既知の取得・鍵・データ形式の案内とは区別する。
  const value = await openPrivateTournament(encrypted, key);
  const privateData = readViewerEntry(value, index["tournament-id"]);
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
    months.map(loadMonthlyTournamentData),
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
    const privateValue = privateMonth?.[index["tournament-id"]];
    if (!publicData || privateValue === undefined) {
      throw new Error(`大会 ${index["tournament-id"]} の詳細データがありません。`);
    }
    return { index, publicData, privateData: readViewerEntry(privateValue, index["tournament-id"]) };
  }));
}
