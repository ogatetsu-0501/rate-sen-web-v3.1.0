import type { NoticeEntry } from "@shared/types";

export interface HomeViewProps {
  animationKey: number;
  notices: NoticeEntry[];
  onOpenNews: () => void;
}
