import { STATIC_DATA_PATHS } from "@shared/constants";
import { buildNoticesData } from "@shared/notices";
import type {
  PlayerRecord,
  PublicTournamentRating,
  RatingState,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";
import { calculateTournamentRatingPeriod, type TournamentWithMatches } from "./rating";
import { buildStaticDataFiles } from "./static-data";
import { buildPublicStatisticsData } from "./statistics";
import type {
  FinalPublicationInput,
  FinalPublicationOutput,
  ManagedTournamentPublication,
} from "./types/publicationType";

/**
 * 管理用データの保存と、公開中スナップショットは独立させます。
 * この関数はサーバーの認証・所有権確認が完了してから呼び出してください。
 */
export function saveManagedTournament(
  current: ManagedTournamentPublication | null,
  draft: TournamentWithMatches,
  expectedSavedRevision: number,
): ManagedTournamentPublication {
  const tournamentId = draft.tournament["tournament-id"];
  const actualSavedRevision = current?.["saved-revision"] ?? 0;
  const isSameTournament = !current || current["tournament-id"] === tournamentId;
  const isCurrentRevision = actualSavedRevision === expectedSavedRevision;

  if (!tournamentId || !isSameTournament) {
    throw new Error("大会IDが一致しません。");
  }
  if (!isCurrentRevision) {
    throw new Error("大会情報が別の管理者によって更新されています。再読み込みしてください。");
  }

  // Firestoreの記録と呼び出し元データの参照を共有せず、保存版を独立させます。
  const saved = structuredClone(draft);
  return {
    "tournament-id": tournamentId,
    saved,
    published: current?.published ?? null,
    "saved-revision": actualSavedRevision + 1,
    "published-revision": current?.["published-revision"] ?? null,
  };
}

/**
 * 大会結果確定後に限り公開スナップショットを差し替えます。
 * 「公開情報を更新」は、先にsaveManagedTournamentを行った後で実行します。
 */
export function approveTournamentPublication(
  current: ManagedTournamentPublication,
  expectedSavedRevision: number,
): ManagedTournamentPublication {
  const isLatestSave = current["saved-revision"] === expectedSavedRevision;
  const isFinalized = !!current.saved.tournament["finalized-at"];
  if (!isLatestSave) {
    throw new Error("大会保存後に別の変更が発生しました。公開を中止しました。");
  }
  if (!isFinalized) {
    throw new Error("大会結果を確定してから公開してください。");
  }

  return {
    "tournament-id": current["tournament-id"],
    saved: current.saved,
    published: structuredClone(current.saved),
    "saved-revision": current["saved-revision"],
    "published-revision": current["saved-revision"],
  };
}

/** 公開が承認された大会だけを抽出し、重複IDは全体集計前に拒否します。 */
export function publishedTournamentBundles(
  records: ManagedTournamentPublication[],
): TournamentWithMatches[] {
  const seenIds = new Set<string>();
  const published: TournamentWithMatches[] = [];
  for (const record of records) {
    if (record["tournament-id"] !== record.saved.tournament["tournament-id"]) {
      throw new Error("管理記録の大会IDが一致しません。");
    }
    const bundle = record.published;
    if (!bundle) {
      continue;
    }
    const id = bundle.tournament["tournament-id"];
    if (seenIds.has(id) || record["tournament-id"] !== id) {
      throw new Error(`公開対象の大会ID ${id} が重複または不正です。`);
    }
    if (!bundle.tournament["finalized-at"]) {
      throw new Error(`未確定大会 ${id} が公開データに含まれています。`);
    }
    seenIds.add(id);
    published.push(bundle);
  }
  return published;
}

/**
 * 大会単位の保存データは公開せず、承認済みスナップショットだけで全体を再集計します。
 * 開催日の早い順でGlicko-2を計算し、過去大会が修正されても後続大会を含めて更新します。
 */
export async function buildFinalPublication(
  input: FinalPublicationInput,
): Promise<FinalPublicationOutput> {
  const published = publishedTournamentBundles(input.records);
  const sorted = published.sort((left, right) => {
    const heldOnDifference = left.tournament["held-on"].localeCompare(right.tournament["held-on"]);
    return heldOnDifference || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
  });

  const updated: TournamentWithMatches[] = [];
  let currentStates: Record<string, RatingState> = {};
  for (const bundle of sorted) {
    const result = calculateTournamentRatingPeriod(
      input.players,
      bundle.tournament,
      bundle.matches,
      currentStates,
    );
    currentStates = result["next-states"];
    const ratings: PublicTournamentRating[] = result["public-ratings"];
    updated.push({
      tournament: {
        ...bundle.tournament,
        "public-ratings": ratings,
      },
      matches: bundle.matches,
    });
  }

  const lastTournament = updated.at(-1)?.tournament;
  const ratingState: RatingStateDocument = {
    version: 1,
    "last-tournament-id": lastTournament?.["tournament-id"] ?? "",
    "updated-at": input.generatedAt,
    players: currentStates,
  };

  // 既存公開サイト互換の最終JSONを再利用し、統計とお知らせも同時に生成します。
  const files = await buildStaticDataFiles(
    input.players,
    updated,
    input.parts,
    ratingState,
    input.keyDocument,
  );
  files[STATIC_DATA_PATHS.notices] = JSON.stringify(buildNoticesData(input.notices));
  files[STATIC_DATA_PATHS.statistics] = JSON.stringify(buildPublicStatisticsData(
    updated,
    input.parts,
    input.statisticsSettings,
    input.generatedAt,
  ));
  return {
    files,
    "rating-state": ratingState,
    "published-tournament-ids": updated.map((bundle) => bundle.tournament["tournament-id"]),
  };
}
