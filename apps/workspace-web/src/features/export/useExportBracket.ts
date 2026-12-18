import { useState } from "react";
import { buildTournamentBracketTemplateForSpec, normalizeSeededBracketParticipantCount } from "./tournamentBracket";
import type { TournamentBracketSpec, TournamentBracketTemplate } from "./types";

const DEFAULT_BRACKET_SPEC: TournamentBracketSpec = "three-league-standard";

const DEFAULT_SEEDED_PARTICIPANT_COUNT = 16;

export function useExportBracket() {
  const [bracketSpec, setBracketSpec] = useState<TournamentBracketSpec>(DEFAULT_BRACKET_SPEC);
  const [seededParticipantCount, setSeededParticipantCount] = useState(DEFAULT_SEEDED_PARTICIPANT_COUNT);
  const [generatedBracket, setGeneratedBracket] = useState<TournamentBracketTemplate | null>(null);
  function changeBracketSpec(nextSpec: TournamentBracketSpec) {
    setBracketSpec(nextSpec);
    setGeneratedBracket(null);
  }

  function changeSeededParticipantCount(participantCount: number) {
    const normalizedParticipantCount = normalizeSeededBracketParticipantCount(participantCount);
    setSeededParticipantCount(normalizedParticipantCount);
    setGeneratedBracket(null);
  }

  function createTournamentBracket() {
    setGeneratedBracket(buildTournamentBracketTemplateForSpec(bracketSpec, seededParticipantCount));
  }

  return {
    bracketSpec, seededParticipantCount, generatedBracket,
    changeBracketSpec, changeSeededParticipantCount, createTournamentBracket,
  };
}
