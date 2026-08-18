/** ナビゲーションで利用する画面キーです。 */

export type PageKey = "ranking" | "tournament-history" | "personal-results";

export interface NavigationProps {
  currentPage: PageKey;
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (page: PageKey) => void;
}
