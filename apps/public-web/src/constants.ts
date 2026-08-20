import type { PageKey } from "@public/features/navigation/types";
import { APP_NAME, PSEUDO_EMAIL_DOMAIN } from "@shared/constants";

export { APP_NAME, PSEUDO_EMAIL_DOMAIN };

/** 公開サイト内で共通利用するブランド画像です。 */
export const BRAND_LOGO_PATH = "/brand/beyrate-brand.png";

export const PAGE_LABELS: Record<PageKey, string> = {
  home: "トップ",
  ranking: "ランキング",
  "tournament-history": "大会履歴",
  "personal-results": "マイページ",
};

export const PAGE_ENGLISH_LABELS: Record<PageKey, string> = {
  home: "TOP",
  ranking: "RANKING",
  "tournament-history": "TOURNAMENTS",
  "personal-results": "MY PAGE",
};

/** 公開サイトのメニューに表示する順番です。 */
export const PAGE_KEYS: PageKey[] = ["home", "ranking", "tournament-history", "personal-results"];
