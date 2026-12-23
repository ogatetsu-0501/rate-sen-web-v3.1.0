import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => {
  const app = { name: "[DEFAULT]" };
  const auth = { currentUser: null };
  return {
    app,
    auth,
    database: {},
    getApps: vi.fn(() => [app]),
    initializeApp: vi.fn(() => app),
    getAuth: vi.fn(() => auth),
    getFirestore: vi.fn(),
    initializeAppCheck: vi.fn(() => ({ kind: "app-check-fixture" })),
    subscribe: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
  };
});

vi.mock("firebase/app", () => ({ getApps: fixture.getApps, initializeApp: fixture.initializeApp }));
vi.mock("firebase/auth", () => ({
  getAuth: fixture.getAuth,
  onAuthStateChanged: fixture.subscribe,
  signInWithEmailAndPassword: fixture.signIn,
  signOut: fixture.signOut,
}));
vi.mock("firebase/firestore", () => ({ getFirestore: fixture.getFirestore }));
vi.mock("firebase/app-check", () => ({
  initializeAppCheck: fixture.initializeAppCheck,
  ReCaptchaV3Provider: class MockProvider {
    constructor(public key: string) {}
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  fixture.getFirestore.mockReturnValue(fixture.database);
  vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "synthetic-site-key");
});
afterEach(() => vi.unstubAllEnvs());

it("ログイン監視ではDBを初期化せず、必要になった機能だけ同じApp・認証・App Checkで初期化する", async () => {
  const { observePublicUser, signInWithLoginId, signOutCurrentUser } = await import("../firebase/auth");
  const { getFirebaseClients } = await import("../firebase/clients");
  const callback = vi.fn();
  const unsubscribe = vi.fn();
  fixture.subscribe.mockReturnValue(unsubscribe);

  expect(observePublicUser(callback)).toBe(unsubscribe);
  expect(fixture.subscribe).toHaveBeenCalledWith(fixture.auth, callback);
  await signInWithLoginId("fixture-01", "synthetic-password");
  expect(fixture.signIn).toHaveBeenCalledWith(fixture.auth, expect.any(String), "synthetic-password");
  await signOutCurrentUser();
  expect(fixture.signOut).toHaveBeenCalledWith(fixture.auth);
  expect(fixture.initializeAppCheck).toHaveBeenCalledOnce();
  expect(fixture.initializeAppCheck).toHaveBeenCalledWith(fixture.app, {
    provider: { key: "synthetic-site-key" },
    isTokenAutoRefreshEnabled: true,
  });
  expect(fixture.getFirestore).not.toHaveBeenCalled();

  const clients = getFirebaseClients();
  expect(clients).toMatchObject({ app: fixture.app, auth: fixture.auth, database: fixture.database });
  expect(getFirebaseClients()).toBe(clients);
  expect(fixture.getFirestore).toHaveBeenCalledExactlyOnceWith(fixture.app);
  expect(fixture.getAuth).toHaveBeenCalledExactlyOnceWith(fixture.app);
  expect(fixture.initializeAppCheck).toHaveBeenCalledOnce();
  expect(fixture.initializeAppCheck.mock.invocationCallOrder[0])
    .toBeLessThan(fixture.getFirestore.mock.invocationCallOrder[0]);
  expect(fixture.initializeApp).not.toHaveBeenCalled();
});

it("App Check未設定の場合も同じ既定Appを使い、DBとApp Checkは起動時に呼ばない", async () => {
  vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "");
  const { observePublicUser } = await import("../firebase/auth");
  const { getFirebaseClients } = await import("../firebase/clients");
  observePublicUser(vi.fn());
  expect(fixture.getFirestore).not.toHaveBeenCalled();
  expect(fixture.initializeAppCheck).not.toHaveBeenCalled();
  expect(getFirebaseClients().database).toBe(fixture.database);
  expect(fixture.initializeAppCheck).not.toHaveBeenCalled();
});

it("認証監視の初期化に失敗したら内部理由を表示せず再登録しない", async () => {
  const { observePublicUser } = await import("../firebase/auth");
  fixture.subscribe.mockImplementationOnce(() => { throw new Error("synthetic SDK error"); });
  const listener = vi.fn();
  expect(() => observePublicUser(listener)).toThrow("ログイン機能を初期化できませんでした。");
  expect(fixture.subscribe).toHaveBeenCalledTimes(1);
  expect(listener).not.toHaveBeenCalled();
});
