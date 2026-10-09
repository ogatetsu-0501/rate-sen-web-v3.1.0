import type { PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
import { loadDecryptedTournamentData } from "@public/lib/privateTournamentData";
import type { LoadedPersonalData } from "./types";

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
  const loadedTournaments = await loadDecryptedTournamentData(
    participatingTournaments(tournaments, playerId),
    keyDocument,
  );
  return { playerId, tournaments: loadedTournaments };
}
