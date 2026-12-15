import type { PageKey } from "@public/features/navigation/types";
import { APP_NAME } from "@shared/constants";

export { APP_NAME };

/** 公開サイト内で共通利用するブランド画像です。 */
export const BRAND_LOGO_PATH = "/brand/beyrate-brand.png";

export const PAGE_LABELS: Record<PageKey, string> = {
  home: "トップ",
  "league-guide": "リーグ分け早見表",
  news: "お知らせ",
  ranking: "ランキング",
  "tournament-history": "大会履歴",
  statistics: "統計",
  "battle-analysis": "詳細対戦分析",
  "personal-results": "マイページ",
  tools: "ツール",
  terms: "利用規約",
  privacy: "プライバシーポリシー",
  about: "このサイトについて",
  contact: "お問い合わせ",
};

export const EMPTY_RANKING_MESSAGE = "ランキングデータはまだありません。";

export const PAGE_ENGLISH_LABELS: Record<PageKey, string> = {
  home: "TOP",
  "league-guide": "LEAGUE GUIDE",
  news: "NEWS",
  ranking: "RANKING",
  "tournament-history": "TOURNAMENTS",
  statistics: "STATISTICS",
  "battle-analysis": "BATTLE ANALYSIS",
  "personal-results": "MY PAGE",
  tools: "TOOLS",
  terms: "TERMS",
  privacy: "PRIVACY",
  about: "ABOUT",
  contact: "CONTACT",
};

/** ハンバーガーメニューに表示する順番です。規約系ページはフッターから案内します。 */
export const PAGE_KEYS: PageKey[] = ["home", "league-guide", "news", "ranking", "tournament-history", "statistics", "battle-analysis", "tools", "personal-results"];

/** URLハッシュから直接開ける全ページです。 */
export const ALL_PAGE_KEYS: PageKey[] = [
  ...PAGE_KEYS,
  "terms",
  "privacy",
  "about",
  "contact",
];
