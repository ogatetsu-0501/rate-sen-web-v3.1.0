import { PublicationReflectionPending } from "@workspace/features/publish/publicationReflection";
import { withReadDeadline } from "@shared/readDeadline";
import { isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import { isConfirmedPublicationRevision } from "@workspace/features/publish/cloudflarePublicationProtocol";
import { isPublishedNotices } from "@shared/publishedNoticesValidation";
import { isPublicTournamentIndexEntry } from "@shared/publishedTournamentIndexValidation";
import { hasPublicTournamentAsset, hasTournamentDetailContainers, parseMonthlyTournamentData } from "@shared/publishedTournamentAssetValidation";
import { fetchPublishedDataResponse, fetchRequiredPublishedJson, readPublishedJson } from "@shared/publishedDataFetch";
import { decryptJson } from "@shared/crypto";
import { parsePublishedRatingState } from "@workspace/features/rating/parsePublishedRatingState";
import { loadStaticEditableTournaments, loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import type {
  MatchRecord,
  MonthlyTournamentData,
  NoticesData,
  PrivateDataKeyDocument,
  PublicTournamentIndexData,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { readPrivateTournamentEntry, readPrivateTournamentMonth } from "@shared/privateTournamentValidation";
import { assertPublishedTournamentMetadata } from "./publishedTournamentMetadata";

/** 公開データが明示的に存在しない場合だけ、初回利用として扱います。 */
export type InitialPublishedWorkspaceResult =
  | { state: "empty" }
  | {
    state: "ready";
    data: Pick<WorkspaceData, "tournaments" | "notices" | "rating-state" | "cloudflare-preview-revision" | "player-id-floor">;
  };

function fetchJson(path: string): Promise<unknown> {
  return withReadDeadline("公開済みデータ", signal =>
    fetchRequiredPublishedJson(import.meta.env.VITE_DATA_SITE_BASE_URL, path, "公開済みデータ", signal));
}


async function fetchOptionalJson(path: string): Promise<unknown> {
  return withReadDeadline("公開済みデータ", async signal => {
    const response = await fetchPublishedDataResponse(import.meta.env.VITE_DATA_SITE_BASE_URL, path, signal);
    if (response.status === 404) {
      return null;
    }
    const parsed = await readPublishedJson(response, status => `公開済みデータを取得できませんでした (${status})。`);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`公開データ ${path} の形式が不正です。`);
    }
    return parsed;
  });
}

/** 選手画面の確認用に、公開中のrating-state.jsonだけをキャッシュ無しで取得します。 */
export async function loadPublishedRatingState(): Promise<RatingStateDocument> {
  return parsePublishedRatingState(await fetchJson("/data/rating-state.json"));
}

function reconstructBundle(
  tournamentId: string,
  monthlyData: MonthlyTournamentData,
  privateValue: unknown,
): TournamentBundle {
  const publicEntry = monthlyData.tournaments[tournamentId];
  if (!publicEntry || privateValue === undefined) {
    // 公開インデックスに存在する大会が欠けている場合は復元を止めます。
    throw new Error(`大会 ${tournamentId} の公開・非公開データが揃っていません。`);
  }
  const privateEntry = readPrivateTournamentEntry(privateValue, tournamentId);
  const tournament: TournamentRecord = {
    "tournament-id": tournamentId,
    "tournament-name": publicEntry["tournament-name"],
    "created-by-uid": publicEntry["created-by-uid"] ?? privateEntry["created-by-uid"],
    "owner-uid": publicEntry["owner-uid"] ?? privateEntry["owner-uid"],
    "manager-uids": publicEntry["manager-uids"] ?? privateEntry["manager-uids"],
    "held-on": publicEntry["held-on"],
    "participant-ids": [...publicEntry["participant-ids"]],
    "tournament-format": publicEntry["tournament-format"] ?? "league-and-tournament",
    "tournament-seed-player-ids": [...(publicEntry["tournament-seed-player-ids"] ?? [])],
    ...(publicEntry["tournament-seed-slots"] ? { "tournament-seed-slots": [...publicEntry["tournament-seed-slots"]] } : {}),
    "preliminary-league-count": publicEntry["preliminary-league-count"],
    "preliminary-match-count": publicEntry["preliminary-match-count"],
    "preliminary-match-counts-by-league-size": structuredClone(
      publicEntry["preliminary-match-counts-by-league-size"] ?? {},
    ),
    "grants-next-placement-rating-protection": !!privateEntry["grants-next-placement-rating-protection"],
    "finals-advance-mode": publicEntry["finals-advance-mode"],
    "finals-advance-counts": publicEntry["finals-advance-counts"]
      ? structuredClone(publicEntry["finals-advance-counts"])
      : undefined,
    "finals-third-place-match": publicEntry["finals-third-place-match"] !== false,
    "collect-bey-data": publicEntry["collect-bey-data"] !== false,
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
    if (!Array.isArray(score) || score.length !== 2) {
      throw new Error(`大会 ${tournamentId} の試合 ${match["match-id"]} の結果が見つかりません。`);
    }
    if (!score.every(value => value === null || Number.isFinite(value))) {
      throw new Error(`大会 ${tournamentId} の試合 ${match["match-id"]} のスコア形式が不正です。`);
    }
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
  // 再計算対象外の大会でも、確定済みの試合別レート変動を維持します。
  return {
    tournament, matches,
    "rating-changes-by-match": privateEntry["rating-changes-by-match"],
    "match-rating-basis": privateEntry["match-rating-basis"],
  };
}

/**
 * インデックスとレートの両方が404の場合だけ、初回セットアップと判定します。
 * 一方だけが欠落する状態やJSON形式の不正は、空データではなく障害です。
 */
type WorkspacePublishedTournamentIndex = Pick<PublicTournamentIndexData, "version" | "tournaments" | "publish-revision" | "player-id-floor">;

function isWorkspacePublishedTournamentIndex(value: unknown): value is WorkspacePublishedTournamentIndex {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const index = value as Record<string, unknown>;
  // 管理の復元は生成時刻を使わないため、省略されている確定一覧も受け付けます。
  return (index.version === 1 || index.version === 2)
    && (index["publish-revision"] === undefined || Number.isSafeInteger(index["publish-revision"]))
    && (index["player-id-floor"] === undefined || (typeof index["player-id-floor"] === "number" && Number.isSafeInteger(index["player-id-floor"]) && index["player-id-floor"] >= 0))
    && Array.isArray(index.tournaments) && index.tournaments.every(isPublicTournamentIndexEntry);
}

// 一覧とレートは一緒に確定します。片方だけ欠けた状態は返しません。
type PublishedHeaders =
  | { index: null; ratingState: null; notices: null }
  | { index: WorkspacePublishedTournamentIndex; ratingState: RatingStateDocument; notices: NoticesData | null };

async function readPublishedHeaders(): Promise<PublishedHeaders> {
  const [index, ratingState, notices] = await Promise.all([
    fetchOptionalJson("/data/tournaments/index.json"),
    fetchOptionalJson("/data/rating-state.json"),
    fetchOptionalJson("/data/notices.json"),
  ]);

  if (!index && !ratingState) {
    if (notices) {
      throw new Error("お知らせのみ公開されています。大会・レートの公開データを確認してください。");
    }
    return { index: null, ratingState: null, notices: null };
  }
  if (!index || !ratingState) {
    throw new Error("大会一覧とレートデータが片方だけ存在します。公開データを確認してください。");
  }
  if (!isWorkspacePublishedTournamentIndex(index)) {
    throw new Error("公開済みの大会一覧の形式が不正です。");
  }
  const parsedRatings = parsePublishedRatingState(ratingState);
  if (notices !== null && !isPublishedNotices(notices)) {
    throw new Error("お知らせデータの形式が不正です。");
  }
  return { index, ratingState: parsedRatings, notices };
}

type PublishedTournamentRows = WorkspacePublishedTournamentIndex["tournaments"];
type LoadPrivateDataKeys = () => Promise<PrivateDataKeyDocument>;

async function loadPerTournamentBundles(entries: PublishedTournamentRows, loadKeys: LoadPrivateDataKeys) {
  const keyDocument = entries.length ? await loadKeys() : null;
  return Promise.all(entries.map(async (index) => {
    const tournamentId = index["tournament-id"];
    const expectedPath = `/data/tournaments/${index.month}/${tournamentId}.json`;
    const hasSafePath = /^\/data\/tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128}\.json$/.test(expectedPath);
    if (!hasSafePath || index["asset-path"] !== expectedPath) {
      throw new Error(`大会 ${tournamentId} の公開パスが不正です。`);
    }

    const asset = await fetchJson(expectedPath);
    if (!hasPublicTournamentAsset(asset, index)) {
      throw new Error(`大会 ${tournamentId} の公開データに不整合があります。`);
    }
    assertPublishedTournamentMetadata(asset["public-data"], tournamentId);
    const keyId = asset["private-data"]["key-id"];
    const key = keyDocument?.keys[keyId];
    if (!key) {
      throw new Error(`大会 ${tournamentId} の復号鍵がありません。`);
    }
    const privateEntry = await decryptJson<unknown>(asset["private-data"], key);
    // v1復元処理と同じ構造に正規化し、復元ロジックを重複させません。
    const publicMonth = {
      version: 2,
      month: index.month,
      "generated-at": "",
      tournaments: { [tournamentId]: asset["public-data"] },
      "private-data": asset["private-data"],
    } satisfies MonthlyTournamentData;
    return reconstructBundle(tournamentId, publicMonth, privateEntry);
  }));
}

async function loadMonthlyBundles(entries: PublishedTournamentRows, loadKeys: LoadPrivateDataKeys) {
  const months = [...new Set(entries.map((tournament) => tournament.month))];
  const monthlyFiles = await Promise.all(
    months.map(async (month) => parseMonthlyTournamentData(await fetchJson(`/data/tournaments/${month}.json`), month)),
  );
  const monthlyByMonth = new Map(monthlyFiles.map((data) => [data.month, data]));
  const privateByMonth = new Map<string, Record<string, unknown>>();

  for (const entry of entries) {
    const publicEntry = monthlyByMonth.get(entry.month)?.tournaments[entry["tournament-id"]];
    if (!publicEntry) {
      throw new Error(`大会 ${entry["tournament-id"]} の公開・非公開データが揃っていません。`);
    }
    if (!hasTournamentDetailContainers(publicEntry, entry["held-on"])) {
      throw new Error(`大会 ${entry["tournament-id"]} の公開データに不整合があります。`);
    }
    assertPublishedTournamentMetadata(publicEntry, entry["tournament-id"]);
  }

  // 大会がまだない場合は共通鍵を取得しません。
  if (monthlyFiles.length) {
    const keyDocument = await loadKeys();
    for (const monthlyData of monthlyFiles) {
      const keyId = monthlyData["private-data"]["key-id"];
      const key = keyDocument.keys[keyId];
      if (!key) {
        throw new Error(`${monthlyData.month} の復号鍵 ${keyId} が見つかりません。`);
      }
      const decrypted = await decryptJson<unknown>(monthlyData["private-data"], key);
      privateByMonth.set(monthlyData.month, readPrivateTournamentMonth(decrypted, monthlyData.month));
    }
  }

  const tournaments: TournamentBundle[] = [];
  for (const indexEntry of entries) {
    const monthlyData = monthlyByMonth.get(indexEntry.month);
    const privateData = privateByMonth.get(indexEntry.month);
    if (!monthlyData || !privateData) {
      throw new Error(`大会 ${indexEntry["tournament-id"]} の月別データがありません。`);
    }
    tournaments.push(reconstructBundle(indexEntry["tournament-id"], monthlyData, privateData[indexEntry["tournament-id"]]));
  }
  return tournaments;
}

/** 必要な大会をすべて読み込んでから復元します。欠落があれば途中で止めます。 */
async function reconstructPublishedData(
  indexData: WorkspacePublishedTournamentIndex,
  ratingState: RatingStateDocument,
  noticesData: NoticesData | null,
  loadKeys: LoadPrivateDataKeys,
): Promise<Pick<WorkspaceData, "tournaments" | "notices" | "rating-state" | "cloudflare-preview-revision" | "player-id-floor">> {
  // 旧月別形式と新しい大会別形式で、パス照合と復号順序を独立して保ちます。
  const tournaments = indexData.version === 2
    ? await loadPerTournamentBundles(indexData.tournaments, loadKeys)
    : await loadMonthlyBundles(indexData.tournaments, loadKeys);
  tournaments.sort((left, right) => {
    return right.tournament["held-on"].localeCompare(left.tournament["held-on"])
      || right.tournament["created-at"].localeCompare(left.tournament["created-at"]);
  });
  const revision = indexData["publish-revision"];
  const hasRevision = indexData.version === 2
    && isPublishedRevisionNumber(revision);
  return {
    ...(hasRevision ? { "cloudflare-preview-revision": revision } : {}),
    tournaments,
    notices: noticesData?.notices ?? [],
    "rating-state": ratingState,
  };
}

/**
 * 端末下書きがないときの初回読込です。
 * 公開データが何もない初回セットアップと、復元失敗を明確に区別します。
 */
export async function loadInitialPublishedWorkspaceData(
  loadKeys: () => Promise<PrivateDataKeyDocument>,
): Promise<InitialPublishedWorkspaceResult> {
  const headers = await readPublishedHeaders();
  if (!headers.index) {
    return { state: "empty" };
  }
  return {
    state: "ready",
    data: await reconstructPublishedData(
      headers.index,
      headers.ratingState,
      headers.notices,
      loadKeys,
    ),
  };
}

/** 端末の明示的な復元操作では公開データが揃っていない場合に失敗させます。 */
export async function loadPublishedWorkspaceData(
  keyDocument: PrivateDataKeyDocument,
): Promise<Pick<WorkspaceData, "tournaments" | "notices" | "rating-state" | "cloudflare-preview-revision" | "player-id-floor">> {
  const headers = await readPublishedHeaders();
  if (!headers.index) {
    throw new Error("復元できる公開大会データがありません。");
  }
  return reconstructPublishedData(
    headers.index,
    headers.ratingState,
    headers.notices,
    async () => keyDocument,
  );
}

type ConfirmedStaticWorkspaceResult = {
  state: "ready";
  data: Pick<WorkspaceData, "tournaments" | "notices"> & {
    "rating-state": RatingStateDocument;
    "cloudflare-preview-revision": number;
    "player-id-floor"?: number;
  };
};

/** Cloudflare確定版の大会を取得し、認可済み原本と公開リビジョンを照合します。 */
export async function loadConfirmedStaticWorkspace(
  baseUrl: string,
  token: string,
  loadKeys: () => Promise<PrivateDataKeyDocument>,
): Promise<ConfirmedStaticWorkspaceResult> {
  const before = await loadStaticPublicationStatus(baseUrl, token);
  if (!isConfirmedPublicationRevision(before, before.revision)) {
    if (before.status === "publishing") throw new PublicationReflectionPending();
    throw new Error("公開状態を照合してください。");
  }
  const headers = await readPublishedHeaders();
  // 一覧の版が違う場合は大会別JSON・復号鍵を読む前に止めます。
  if (!headers.index || headers.index.version !== 2 || before.revision < 1
    || !isPublishedRevisionNumber(headers.index["publish-revision"])) {
    throw new Error("確定公開版が一致しません。");
  }
  if (headers.index["publish-revision"] !== before.revision) {
    throw new PublicationReflectionPending("確定公開版が一致しません。");
  }
  const data = await reconstructPublishedData(headers.index, headers.ratingState, headers.notices, loadKeys);
  const tournaments = await loadStaticEditableTournaments(baseUrl, token, before.revision, data.tournaments);
  const after = await loadStaticPublicationStatus(baseUrl, token);
  if (after.status === "publishing" || (after.status === "published" && after.revision !== before.revision)) {
    throw new PublicationReflectionPending();
  }
  if (!isConfirmedPublicationRevision(after, before.revision)) throw new Error("公開状態を照合してください。");
  return {
    state: "ready",
    data: { ...data, tournaments, "rating-state": headers.ratingState, "cloudflare-preview-revision": before.revision, ...(headers.index["player-id-floor"] === undefined ? {} : { "player-id-floor": headers.index["player-id-floor"] }) },
  };
}
