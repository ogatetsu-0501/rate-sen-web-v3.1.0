import type { PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
import { loadDecryptedTournamentData } from "@public/lib/privateTournamentData";
import type { LoadedPersonalData } from "./types";

export async function loadPersonalTournamentData(
  participatingTournaments: PublicTournamentIndexEntry[],
  playerId: string,
  keyDocument: PrivateDataKeyDocument,
): Promise<LoadedPersonalData> {
  const loadedTournaments = await loadDecryptedTournamentData(participatingTournaments, keyDocument);
  return { playerId, tournaments: loadedTournaments };
}
