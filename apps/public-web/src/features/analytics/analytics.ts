import {
  initializeAnalytics,
  isSupported,
  logEvent,
  type Analytics,
} from "firebase/analytics";
import { getPublicFirebaseCore } from "@public/lib/firebase/coreClients";

export type StatisticsAnalyticsScope = "tournament" | "month" | "cumulative";

let analyticsPromise: Promise<Analytics | null> | undefined;

async function initializePublicAnalytics(): Promise<Analytics | null> {
  if (!import.meta.env.PROD || !import.meta.env.VITE_FIREBASE_MEASUREMENT_ID) {
    return null;
  }
  if (typeof window === "undefined" || !(await isSupported())) {
    return null;
  }
  return initializeAnalytics(getPublicFirebaseCore().app, {
    config: {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    },
  });
}

async function publicAnalytics(): Promise<Analytics | null> {
  analyticsPromise ??= initializePublicAnalytics().catch(() => null);
  return analyticsPromise;
}

function pagePath(pageKey: string): string {
  return pageKey === "home" ? "/" : `/#${pageKey}`;
}

/**
 * SPAのハッシュ遷移を標準page_viewとして記録します。
 * URLのクエリ文字列やログイン情報は送らず、公開ページ識別子だけを利用します。
 */
export async function trackPageView(pageKey: string, pageTitle: string): Promise<void> {
  const analytics = await publicAnalytics();
  if (!analytics || typeof window === "undefined") {
    return;
  }
  const path = pagePath(pageKey);
  logEvent(analytics, "page_view", {
    page_title: pageTitle,
    page_path: path,
    page_location: `${window.location.origin}${path}`,
  });
}

/** 統計画面の大会別・月別・累計の切替だけを匿名イベントとして記録します。 */
export async function trackStatisticsScope(scope: StatisticsAnalyticsScope): Promise<void> {
  const analytics = await publicAnalytics();
  if (!analytics) {
    return;
  }
  logEvent(analytics, "statistics_scope_change", {
    statistics_scope: scope,
  });
}
