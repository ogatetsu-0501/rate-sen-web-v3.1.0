import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  moduleLoad: vi.fn(),
  isSupported: vi.fn(),
  initialize: vi.fn(),
  log: vi.fn(),
  core: vi.fn(),
  app: {},
  analytics: {},
}));

vi.mock("@public/lib/firebase/coreClients", () => ({ getPublicFirebaseCore: fixture.core }));

beforeEach(() => {
  vi.resetModules();
  vi.doMock("firebase/analytics", () => {
    fixture.moduleLoad();
    return {
      initializeAnalytics: fixture.initialize,
      isSupported: fixture.isSupported,
      logEvent: fixture.log,
    };
  });
  vi.clearAllMocks();
  fixture.core.mockReturnValue({ app: fixture.app });
  fixture.initialize.mockReturnValue(fixture.analytics);
  fixture.isSupported.mockResolvedValue(true);
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_FIREBASE_MEASUREMENT_ID", "G-SYNTHETIC");
});
afterEach(() => {
  vi.doUnmock("firebase/analytics");
  vi.unstubAllEnvs();
});

it.each([
  ["計測IDなし", true, ""],
  ["開発ビルド", false, "G-SYNTHETIC"],
] as const)("%sでは計測SDKを読まず、イベントを送らない", async (_label, isProd, measurementId) => {
  vi.stubEnv("PROD", isProd);
  vi.stubEnv("VITE_FIREBASE_MEASUREMENT_ID", measurementId);
  const { trackPageView, trackStatisticsScope } = await import("../analytics");
  await trackPageView("home", "ホーム");
  await trackStatisticsScope("month");

  expect(fixture.moduleLoad).not.toHaveBeenCalled();
  expect(fixture.core).not.toHaveBeenCalled();
  expect(fixture.log).not.toHaveBeenCalled();
});

it("対応環境では最初のイベント時だけ初期化し、公開ルート・集計区分だけを従来と同じ順に送る", async () => {
  const before = window.location.href;
  window.history.replaceState(null, "", "/?fixture-private=query#fixture-private");
  try {
    const { trackPageView, trackStatisticsScope } = await import("../analytics");
    expect(fixture.moduleLoad).not.toHaveBeenCalled();

    await Promise.all([trackPageView("home", "ホーム"), trackStatisticsScope("month"), trackPageView("ranking", "順位表")]);
    expect(fixture.moduleLoad).toHaveBeenCalledOnce();
    expect(fixture.isSupported).toHaveBeenCalledOnce();
    expect(fixture.initialize).toHaveBeenCalledExactlyOnceWith(fixture.app, {
      config: {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      },
    });
    expect(fixture.log.mock.calls).toEqual([
      [fixture.analytics, "page_view", { page_title: "ホーム", page_path: "/", page_location: `${window.location.origin}/` }],
      [fixture.analytics, "statistics_scope_change", { statistics_scope: "month" }],
      [fixture.analytics, "page_view", { page_title: "順位表", page_path: "/#ranking", page_location: `${window.location.origin}/#ranking` }],
    ]);
  } finally {
    window.history.replaceState(null, "", before);
  }
});

it.each(["未対応", "初期化エラー"] as const)("%sでは再試行の連鎖やイベント送信をしない", async (state) => {
  if (state === "未対応") fixture.isSupported.mockResolvedValueOnce(false);
  else fixture.isSupported.mockRejectedValueOnce(new Error("合成の初期化失敗"));
  const { trackPageView, trackStatisticsScope } = await import("../analytics");
  await trackPageView("home", "ホーム");
  await trackStatisticsScope("month");
  expect(fixture.isSupported).toHaveBeenCalledOnce();
  expect(fixture.initialize).not.toHaveBeenCalled();
  expect(fixture.log).not.toHaveBeenCalled();
});
