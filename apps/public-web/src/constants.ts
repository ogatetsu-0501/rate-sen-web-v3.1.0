import type { PageKey } from "@public/features/navigation/types";
import { APP_NAME, PSEUDO_EMAIL_DOMAIN } from "@shared/constants";

export { APP_NAME, PSEUDO_EMAIL_DOMAIN };

export const PAGE_LABELS: Record<PageKey, string> = {
  ranking: "ランキング",
  "tournament-history": "大会履歴",
  "personal-results": "マイページ",
};

/** 未ログインでも常時見せるメニューはランキングと大会履歴の2つだけです。 */
export const PAGE_KEYS: PageKey[] = ["ranking", "tournament-history"];
