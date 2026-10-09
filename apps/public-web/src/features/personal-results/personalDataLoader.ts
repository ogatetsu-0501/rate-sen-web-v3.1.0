import { decryptJson } from "@shared/crypto";
import type { MonthlyTournamentPrivateData, PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
import { loadMonthlyTournamentData } from "@public/lib/publicData";
import type { LoadedPersonalData, LoadedTournamentData } from "./types";

function participatingTournaments(
  tournaments: PublicTournamentIndexEntry[],
  playerId: string,
): PublicTournamentIndexEntry[] {
  return tournaments.filter((tournament) => tournament["participant-ids"].includes(playerId));
}

export async function loadPersonalTournamentData(
  tournaments: PublicTournamentIndexEntry[],
  playerId: string,
  keyDocument: PrivateDataKeyDocument,
): Promise<LoadedPersonalData> {
  const participantTournaments = participatingTournaments(tournaments, playerId);
  const months = [...new Set(participantTournaments.map((tournament) => tournament.month))];
  const monthlyFiles = await Promise.all(months.map((month) => loadMonthlyTournamentData(month)));
  const monthlyByMonth = new Map(monthlyFiles.map((data) => [data.month, data]));
  const privateByMonth = new Map<string, MonthlyTournamentPrivateData>();

  for (const monthlyData of monthlyFiles) {
    const keyId = monthlyData["private-data"]["key-id"];
    const key = keyDocument.keys[keyId];
    if (!key) {
      throw new Error(`${monthlyData.month} の復号鍵 ${keyId} が見つかりません。`);
    }
    privateByMonth.set(
      monthlyData.month,
      await decryptJson<MonthlyTournamentPrivateData>(monthlyData["private-data"], key),
    );
  }

  const loadedTournaments: LoadedTournamentData[] = [];
  for (const index of participantTournaments) {
    const monthly = monthlyByMonth.get(index.month);
    const privateMonth = privateByMonth.get(index.month);
    const publicTournament = monthly?.tournaments[index["tournament-id"]];
    const privateTournament = privateMonth?.tournaments[index["tournament-id"]];
    if (!publicTournament || !privateTournament) {
      continue;
    }
    loadedTournaments.push({
      index,
      publicData: publicTournament,
      privateData: privateTournament,
    });
  }

  return { playerId, tournaments: loadedTournaments };
}
