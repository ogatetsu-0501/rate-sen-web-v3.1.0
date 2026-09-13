import { decryptJson } from "@shared/crypto";
import type {
  MatchRecord,
  MonthlyTournamentData,
  MonthlyTournamentPrivateData,
  NoticesData,
  PrivateDataKeyDocument,
  PublicTournamentIndexData,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

function dataSiteBaseUrl(): string {
  return (import.meta.env.VITE_DATA_SITE_BASE_URL ?? "").replace(/\/$/, "");
}

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${dataSiteBaseUrl()}${path}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`公開済みデータを取得できませんでした (${response.status})。`);
  }
  return response.json() as Promise<T>;
}


async function fetchOptionalJson<T>(path: string): Promise<T | null> {
  const response = await fetch(`${dataSiteBaseUrl()}${path}`, { cache: "no-store" });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`公開済みデータを取得できませんでした (${response.status})。`);
  }
  return response.json() as Promise<T>;
}

/** 選手画面の確認用に、公開中のrating-state.jsonだけをキャッシュ無しで取得します。 */
export async function loadPublishedRatingState(): Promise<RatingStateDocument> {
  return fetchJson<RatingStateDocument>("/data/rating-state.json");
}

function reconstructBundle(
  tournamentId: string,
  monthlyData: MonthlyTournamentData,
  privateData: MonthlyTournamentPrivateData,
): TournamentBundle | null {
  const publicEntry = monthlyData.tournaments[tournamentId];
  const privateEntry = privateData.tournaments[tournamentId];
  if (!publicEntry || !privateEntry) {
    return null;
  }
  const tournament: TournamentRecord = {
    "tournament-id": tournamentId,
    "tournament-name": publicEntry["tournament-name"],
    "held-on": publicEntry["held-on"],
    "participant-ids": [...publicEntry["participant-ids"]],
    "tournament-format": publicEntry["tournament-format"] ?? "league-and-tournament",
    "tournament-seed-player-ids": [...(publicEntry["tournament-seed-player-ids"] ?? [])],
    "preliminary-league-count": publicEntry["preliminary-league-count"],
    "preliminary-match-count": publicEntry["preliminary-match-count"],
    "preliminary-match-counts-by-league-size": structuredClone(
      publicEntry["preliminary-match-counts-by-league-size"] ?? {},
    ),
    "grants-next-placement-rating-protection": !!privateEntry["grants-next-placement-rating-protection"],
    "finals-advance-mode": publicEntry["finals-advance-mode"],
    "preliminary-groups": structuredClone(publicEntry["preliminary-groups"]),
    "group-janken-orders": structuredClone(publicEntry["group-janken-orders"]),
    "confirmed-preliminary-rankings": structuredClone(publicEntry["confirmed-preliminary-rankings"]),
    "preliminary-finalized-at": publicEntry["preliminary-finalized-at"],
    "placement-player-ids": [...publicEntry["placement-player-ids"]],
    "bey-entries": structuredClone(privateEntry["bey-entries"]),
    "public-ratings": [...publicEntry.ratings],
    "finalized-at": publicEntry["finalized-at"],
    "created-at": publicEntry["created-at"],
    "updated-at": publicEntry["updated-at"],
    revision: publicEntry.revision,
  };
  const matches: MatchRecord[] = publicEntry.matches.map((match) => {
    const score = privateEntry.results[match["match-id"]];
    return {
      "match-id": match["match-id"],
      "player-1-management-id": match["player-1-id"],
      "player-2-management-id": match["player-2-id"],
      "player-1-score": score?.[0] ?? null,
      "player-2-score": score?.[1] ?? null,
      "round-name": match.round,
      "group-name": match.group,
      "is-forfeit": match["is-forfeit"],
      "match-order": match["match-order"],
      status: "completed",
      "created-at": publicEntry["created-at"],
      "updated-at": publicEntry["updated-at"],
    };
  });
  return { tournament, matches };
}

/** IndexedDBが空の端末では、公開済み月別JSONを復号して確定済み大会を復元できます。 */
export async function loadPublishedWorkspaceData(
  keyDocument: PrivateDataKeyDocument,
): Promise<Pick<WorkspaceData, "tournaments" | "notices" | "rating-state">> {
  const [indexData, ratingState, noticesData] = await Promise.all([
    fetchJson<PublicTournamentIndexData>("/data/tournaments/index.json"),
    fetchJson<RatingStateDocument>("/data/rating-state.json"),
    fetchOptionalJson<NoticesData>("/data/notices.json"),
  ]);
  const months = [...new Set(indexData.tournaments.map((tournament) => tournament.month))];
  const monthlyFiles = await Promise.all(
    months.map((month) => fetchJson<MonthlyTournamentData>(`/data/tournaments/${month}.json`)),
  );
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

  const tournaments: TournamentBundle[] = [];
  for (const indexEntry of indexData.tournaments) {
    const monthlyData = monthlyByMonth.get(indexEntry.month);
    const privateData = privateByMonth.get(indexEntry.month);
    if (!monthlyData || !privateData) {
      continue;
    }
    const bundle = reconstructBundle(indexEntry["tournament-id"], monthlyData, privateData);
    if (bundle) {
      tournaments.push(bundle);
    }
  }
  tournaments.sort((left, right) => {
    return right.tournament["held-on"].localeCompare(left.tournament["held-on"])
      || right.tournament["created-at"].localeCompare(left.tournament["created-at"]);
  });
  return {
    tournaments,
    notices: noticesData?.notices ?? [],
    "rating-state": ratingState,
  };
}
