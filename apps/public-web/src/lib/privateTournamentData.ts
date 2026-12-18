import { decryptJson } from "@shared/crypto";
import { readPrivateTournamentEntry } from "@shared/privateTournamentValidation";
import type {
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateEntry,
  PrivateDataKeyDocument,
  PublicTournamentIndexEntry,
} from "@shared/types";
import { loadTournamentAssetV2 } from "./publicData";

export interface DecryptedTournamentData {
  index: PublicTournamentIndexEntry;
  publicData: MonthlyTournamentEntry;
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

/** 一覧と同じ順序で大会別の暗号文を復号します。 */
export function loadDecryptedTournamentData(
  tournaments: PublicTournamentIndexEntry[],
  keyDocument: PrivateDataKeyDocument,
): Promise<DecryptedTournamentData[]> {
  return Promise.all(tournaments.map(index => decryptTournamentAsset(index, keyDocument)));
}
