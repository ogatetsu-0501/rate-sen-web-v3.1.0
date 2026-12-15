import { useEffect } from "react";
import { ALL_PAGE_KEYS, PAGE_LABELS } from "../../constants";
import type { PageKey } from "../navigation/types";
import {
  trackPageView,
  trackStatisticsScope,
} from "./analytics";
import type { StatisticsAnalyticsScope } from "./types";

const STATISTICS_SCOPE_BY_LABEL: Record<string, StatisticsAnalyticsScope> = {
  大会別: "tournament",
  月別: "month",
  累計: "cumulative",
};

function currentPage(): PageKey {
  const hashValue = window.location.hash.replace("#", "");
  return ALL_PAGE_KEYS.find((page) => page === hashValue) ?? "home";
}

function statisticsScopeFromTarget(target: EventTarget | null): StatisticsAnalyticsScope | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const button = target.closest<HTMLButtonElement>(".statistics-scope-tabs button");
  if (!button) {
    return null;
  }
  const label = button.textContent?.trim() ?? "";
  return STATISTICS_SCOPE_BY_LABEL[label] ?? null;
}

/** 公開サイトのページ遷移と統計スコープ切替だけをGoogle Analyticsへ送ります。 */
export function AnalyticsTracker() {
  useEffect(() => {
    function trackCurrentPage() {
      const page = currentPage();
      void trackPageView(page, PAGE_LABELS[page]);
    }

    function handleClick(event: MouseEvent) {
      const scope = statisticsScopeFromTarget(event.target);
      if (scope) {
        void trackStatisticsScope(scope);
      }
    }

    trackCurrentPage();
    window.addEventListener("hashchange", trackCurrentPage);
    document.addEventListener("click", handleClick);
    return () => {
      window.removeEventListener("hashchange", trackCurrentPage);
      document.removeEventListener("click", handleClick);
    };
  }, []);

  return null;
}
