import type { DerivedRankingEntry } from "@public/lib/publicData";

export interface RankingViewProps {
  ranking: DerivedRankingEntry[];
  playerNames: Map<string, string>;
}
