import type {
  NoticeEntry,
  PublicStatisticsData,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type { DerivedRankingEntry } from "@public/lib/publicData";
import type { PageKey } from "@public/features/navigation/types";

export interface HomeViewProps {
  animationKey: number;
  notices: NoticeEntry[];
  ranking: DerivedRankingEntry[];
  tournaments: PublicTournamentIndexEntry[];
  statistics: PublicStatisticsData;
  playerNames: Map<string, string>;
  onOpenNews: () => void;
  onNavigate: (page: PageKey) => void;
}
