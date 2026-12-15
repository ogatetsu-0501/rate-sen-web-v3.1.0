import type {
  MatchRecord,
  MatchRatingBasis,
  PrivateDataKeyDocument,
  PublicTournamentAssetV2,
  StaticPublicTournamentAssetV2,
  StaticPublicTournamentIndexEntry,
  TournamentRecord,
} from "./types";

/** 公開大会JSONを作るために必要な項目だけを受け取ります。 */
export interface TournamentAssetInput {
  tournament: TournamentRecord;
  matches: MatchRecord[];
  "match-rating-basis"?: Record<string, MatchRatingBasis>;
  "rating-changes-by-match"?: Record<string, Record<string, number>>;
}
export interface TournamentAssetResult {
  path: string;
  data: PublicTournamentAssetV2;
}
export function buildTournamentAsset(snapshot: TournamentAssetInput, keyDocument: PrivateDataKeyDocument): Promise<TournamentAssetResult>;
export function buildStaticTournamentAsset(snapshot: TournamentAssetInput, keyDocument: PrivateDataKeyDocument):
  Promise<{ path: string; data: StaticPublicTournamentAssetV2 }>;
export function buildTournamentIndexEntry(tournament: TournamentRecord, path: string): StaticPublicTournamentIndexEntry;
