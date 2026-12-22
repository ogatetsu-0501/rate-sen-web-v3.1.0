import type {
  FinalsAdvanceMode,
  PreliminaryLeagueCount,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import { customFinalsSeedLabels, hasCustomFinalsAdvanceCounts } from "@core/finalsSettings";
import type {
  TournamentBracketLayoutKind,
  TournamentBracketMatchTemplate,
  TournamentBracketRoundTemplate,
  TournamentBracketSpec,
  TournamentBracketTemplate,
} from "./types";

// 独立した帳票ツールの人数範囲。ラウンド名や大会の登録上限とは別に扱います。
export const MIN_SEEDED_BRACKET_PARTICIPANTS = 2;
export const MAX_SEEDED_BRACKET_PARTICIPANTS = 32;

export function normalizeSeededBracketParticipantCount(participantCount: number): number {
  return Math.min(MAX_SEEDED_BRACKET_PARTICIPANTS, Math.max(MIN_SEEDED_BRACKET_PARTICIPANTS, Math.floor(participantCount)));
}

export const TOURNAMENT_BRACKET_SPEC_LABELS: Record<TournamentBracketSpec, string> = {
  "one-league-standard": "1リーグ・上位4人（8人用紙）",
  "two-league-standard": "2リーグ・通常（8人用紙）",
  "two-league-balanced": "2リーグ・均等",
  "three-league-standard": "3リーグ・通常",
  "three-league-balanced": "3リーグ・均等",
  "thirty-two-player-manual": "32人トーナメント（32人用紙）",
  seeded: "シード式（S1〜）",
};

function nextPowerOfTwo(value: number): number {
  let size = 2;
  while (size < value) {
    size *= 2;
  }
  return size;
}

function standardSeedSlotOrder(bracketSize: number): number[] {
  let seedOrder = [1, 2];
  for (let size = 4; size <= bracketSize; size *= 2) {
    seedOrder = seedOrder.flatMap((seed) => [seed, size + 1 - seed]);
  }
  return seedOrder;
}

function pairLabels(labels: string[], roundLabel: string): TournamentBracketRoundTemplate {
  const matches: TournamentBracketMatchTemplate[] = [];
  for (let index = 0; index < labels.length; index += 2) {
    matches.push({
      "match-label": `${roundLabel}${matches.length + 1}`,
      slots: [labels[index] ?? "", labels[index + 1] ?? ""],
    });
  }
  return { "round-label": roundLabel, matches };
}

function seededRoundLabel(slotCount: number, earlyRoundNumber: number): string {
  if (slotCount === 2) {
    return "決勝";
  }
  if (slotCount === 4) {
    return "準決勝";
  }
  if (slotCount === 8) {
    return "準々決勝";
  }
  if (slotCount === 16) {
    return "ベスト16";
  }
  if (slotCount === 32) {
    return "ベスト32";
  }
  return `${earlyRoundNumber}回戦`;
}

function winnerLabels(round: TournamentBracketRoundTemplate): string[] {
  return round.matches.map((_, index) => `${round["round-label"]}${index + 1}勝者`);
}

function tournamentTemplateFromSlots(firstLabels: string[], participantCount: number): TournamentBracketTemplate {
  const rounds: TournamentBracketRoundTemplate[] = [];
  let labels = firstLabels;
  let earlyRoundNumber = 1;

  while (labels.length >= 2) {
    const roundLabel = seededRoundLabel(labels.length, earlyRoundNumber);
    const round = pairLabels(labels, roundLabel);
    rounds.push(round);
    if (labels.length === 2) {
      break;
    }
    labels = winnerLabels(round);
    if (labels.length > 8) {
      earlyRoundNumber += 1;
    }
  }

  return {
    rounds,
    "third-place-slots": participantCount >= 4 ? ["準決勝1敗者", "準決勝2敗者"] : null,
    ...(firstLabels.length === 32 ? { "layout-kind": "thirty-two-player" as const } : {}),
  };
}

function seededTournamentTemplate(participantCount: number, qualifierLabels?: string[]): TournamentBracketTemplate {
  const bracketSize = nextPowerOfTwo(participantCount);
  const seedOrder = standardSeedSlotOrder(bracketSize);
  return tournamentTemplateFromSlots(seedOrder.map((seed) => (
    seed <= participantCount ? qualifierLabels?.[seed - 1] ?? `S${seed}` : "BYE"
  )), participantCount);
}

/**
 * 1リーグ5〜8人は予選上位4人だけを決勝へ進めます。
 * 8人用紙の四隅へA1/A4/A3/A2を置き、内側4枠はBYEとして準決勝から実対戦になります。
 */
function singleLeagueFirstRound(): TournamentBracketRoundTemplate[] {
  return [pairLabels([
    "A1", "BYE",
    "A4", "BYE",
    "A3", "BYE",
    "A2", "BYE",
  ], "準々決勝")];
}

/** 2リーグ通常はA上位5人+B上位3人の8人トーナメントです。 */
function twoLeagueStandardFirstRound(): TournamentBracketRoundTemplate[] {
  return [pairLabels([
    "A1", "B3",
    "A4", "A5",
    "A3", "B1",
    "A2", "B2",
  ], "準々決勝")];
}

function preliminaryFirstRounds(
  leagueCount: PreliminaryLeagueCount,
  finalsMode: FinalsAdvanceMode,
): TournamentBracketRoundTemplate[] {
  if (leagueCount === 1) {
    return singleLeagueFirstRound();
  }

  if (leagueCount === 2) {
    if (finalsMode === "standard") {
      return twoLeagueStandardFirstRound();
    }
    return [pairLabels([
      "A1", "B4",
      "A4", "B1",
      "A2", "B3",
      "A3", "B2",
    ], "準々決勝")];
  }

  if (finalsMode === "balanced") {
    return [
      pairLabels(["C3", "B3"], "予備戦"),
      pairLabels(["A1", "予備戦1勝者", "B2", "A2", "C1", "A3", "C2", "B1"], "準々決勝"),
    ];
  }

  return [
    pairLabels(["B3", "C3", "A6", "B1", "A5", "C1", "C2", "B2"], "予備戦"),
    pairLabels(["A1", "予備戦1勝者", "A4", "予備戦2勝者", "A3", "予備戦3勝者", "A2", "予備戦4勝者"], "準々決勝"),
  ];
}

function appendFinalRounds(
  rounds: TournamentBracketRoundTemplate[],
  layoutKind?: TournamentBracketLayoutKind,
): TournamentBracketTemplate {
  rounds.push(
    pairLabels(["準々決勝1勝者", "準々決勝2勝者", "準々決勝3勝者", "準々決勝4勝者"], "準決勝"),
    pairLabels(["準決勝1勝者", "準決勝2勝者"], "決勝"),
  );
  return {
    rounds,
    "third-place-slots": ["準決勝1敗者", "準決勝2敗者"],
    ...(layoutKind ? { "layout-kind": layoutKind } : {}),
  };
}

function preliminaryLayoutKind(
  leagueCount: PreliminaryLeagueCount,
  finalsMode: FinalsAdvanceMode,
): TournamentBracketLayoutKind | undefined {
  if (finalsMode !== "standard") {
    return undefined;
  }
  if (leagueCount <= 2) {
    return "eight-player-manual";
  }
  return "three-league-standard";
}

/** 印刷用の空欄トーナメント表構造を返します。 */
export function buildTournamentBracketTemplate(tournament: TournamentRecord): TournamentBracketTemplate | null {
  const format: TournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  if (format === "league-only") {
    return null;
  }
  if (format === "tournament-only") {
    const slots = tournament["tournament-seed-slots"];
    const rankedIds = tournament["tournament-seed-player-ids"] ?? [];
    const template = slots
      ? tournamentTemplateFromSlots(slots.map((id) => id === null ? "BYE" : `S${rankedIds.indexOf(id) + 1}`), tournament["participant-ids"].length)
      : seededTournamentTemplate(tournament["participant-ids"].length);
    return tournament["finals-third-place-match"] === false
      ? { ...template, "third-place-slots": null }
      : template;
  }
  if (hasCustomFinalsAdvanceCounts(tournament)) {
    const labels = customFinalsSeedLabels(tournament);
    const template = seededTournamentTemplate(labels.length, labels);
    return tournament["finals-third-place-match"] === false
      ? { ...template, "third-place-slots": null }
      : template;
  }

  const leagueCount = tournament["preliminary-league-count"];
  const finalsMode = tournament["finals-advance-mode"];
  const template = appendFinalRounds(
    preliminaryFirstRounds(leagueCount, finalsMode),
    preliminaryLayoutKind(leagueCount, finalsMode),
  );
  return tournament["finals-third-place-match"] === false
    ? { ...template, "third-place-slots": null }
    : template;
}

/** 大会データとは独立して、選択した仕様から印刷用トーナメント表を作ります。 */
export function buildTournamentBracketTemplateForSpec(
  spec: TournamentBracketSpec,
  seededParticipantCount: number,
): TournamentBracketTemplate {
  if (spec === "thirty-two-player-manual") {
    return tournamentTemplateFromSlots(Array.from({ length: 32 }, (_, index) => String(index + 1)), 32);
  }
  if (spec === "seeded") {
    const normalizedParticipantCount = normalizeSeededBracketParticipantCount(seededParticipantCount);
    return seededTournamentTemplate(normalizedParticipantCount);
  }

  if (spec === "one-league-standard") {
    return appendFinalRounds(singleLeagueFirstRound(), "eight-player-manual");
  }
  if (spec === "two-league-standard") {
    return appendFinalRounds(twoLeagueStandardFirstRound(), "eight-player-manual");
  }

  const leagueCount: PreliminaryLeagueCount = spec.startsWith("two-") ? 2 : 3;
  const finalsMode: FinalsAdvanceMode = spec.endsWith("balanced") ? "balanced" : "standard";
  return appendFinalRounds(
    preliminaryFirstRounds(leagueCount, finalsMode),
    preliminaryLayoutKind(leagueCount, finalsMode),
  );
}
