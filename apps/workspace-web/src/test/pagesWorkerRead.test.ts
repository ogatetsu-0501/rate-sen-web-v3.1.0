// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { loadStaticPersonalScope } from "@public/lib/personalScope";
import { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";

const fixture = vi.hoisted(() => ({
  role: "super-admin",
  players: [{ "management-id": "p1", "player-name": "QA" }],
  tournaments: [] as import("@shared/types").PublicTournamentIndexEntry[],
  managed: [] as string[],
}));

// 本番認証・保存層には接続せず、実際の画面クライアント→Worker→画面の読取り契約を検証する。
vi.mock("@public/lib/firebase", () => ({}));
vi.mock("../../../../cloudflare-data/routes/worker-http.mjs", async original => ({
  ...await original<object>(),
  authenticate: async () => ({ admin: { uid: "qa" }, token: "fake" }),
  authenticateUser: async () => ({ uid: "qa", token: "fake" }),
}));
vi.mock("../../../../cloudflare-data/auth/auth.mjs", () => ({
  assertWorkspaceAdmin: async () => ({ uid: "qa", role: fixture.role }),
}));
vi.mock("../../../../cloudflare-data/publication/static-publication-coordinator.mjs", () => ({
  readPublicationCoordinatorStatus: async () => ({ state: { revision: 7, "catalog-digest": "test" } }),
  callPublicationCoordinator: async () => ({ state: { revision: 7, "catalog-digest": "test" } }),
}));
vi.mock("../../../../cloudflare-data/admin/static-admin-read.mjs", () => ({
  loadConfirmedStaticCatalog: async () => ({ revision: 7 }),
  readEditableStaticTournamentIds: async () => ({ "tournament-ids": fixture.managed }),
}));
vi.mock("../../../../cloudflare-data/battle-analysis/battle-analysis-codec.mjs", () => ({ loadAnalysisKeys: async () => ({}) }));
vi.mock("../../../../cloudflare-data/admin/static-admin-crypto.mjs", () => ({ loadAdminKeyDocument: () => ({}) }));
vi.mock("../../../../cloudflare-data/players/static-player-master.mjs", () => ({
  loadStaticPlayerOriginals: async () => fixture.players,
  assertStaticPlayerMaster: () => undefined,
}));
vi.mock("../../../../cloudflare-data/publication/static-update.mjs", () => ({
  readStaticJson: async () => ({ "publish-revision": 7, tournaments: fixture.tournaments }),
}));

afterEach(() => vi.unstubAllGlobals());

test("公開・管理クライアントがWorkerの同一版を読み、異なる版の個人情報を表示しない", async () => {
  const { default: worker } = await vi.importActual<{ default: { fetch(request: Request, env: object): Promise<Response> } }>(
    "../../../../cloudflare-data/static-worker.mjs",
  );
  const base = "https://rollback.invalid";
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const request = new Request(url, init);
    expect(request.method).toBe("GET");
    expect(new URL(request.url).origin).toBe(base);
    calls.push(request.url.slice(base.length));
    return worker.fetch(request, {});
  });
  const user = { getIdToken: async () => "fake" } as Parameters<typeof loadStaticPersonalScope>[1];
  const status = await loadStaticPublicationStatus(base, "fake");
  expect(status).toMatchObject({ status: "published", revision: 7, "publication-reserved": false });
  const scope = await loadStaticPersonalScope(base, user, [], status.revision);
  expect(scope.visiblePlayers).toEqual([{ "management-id": "p1", "player-name": "QA" }]);
  await expect(loadStaticPersonalScope(base, user, [], 6)).rejects.toThrow();
  expect(calls).toEqual(["/api/preview/static/status", "/api/preview/static/personal-scope?revision=7",
    "/api/preview/static/personal-scope?revision=6"]);
});

test("管理者本人と担当選手の過去大会をWorkerから公開画面まで取得する", async () => {
  const { default: worker } = await vi.importActual<{ default: { fetch(request: Request, env: object): Promise<Response> } }>(
    "../../../../cloudflare-data/static-worker.mjs",
  );
  fixture.role = "admin";
  fixture.players = ["p1", "p2", "p3"].map(id => ({ "management-id": id, "player-name": id }));
  const entry = { "tournament-name": "QA", "held-on": "2026-11-01", month: "2026-11", "top-four": [] };
  fixture.tournaments = [
    { ...entry, "tournament-id": "managed", "participant-ids": ["p2"] },
    { ...entry, "tournament-id": "history", "participant-ids": ["p2", "p3"] },
    { ...entry, "tournament-id": "outside", "participant-ids": ["p3"] },
  ];
  const base = "https://scope.invalid";
  const root = "projects/demo/databases/(default)/documents";
  let authReads = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const request = new Request(url, init);
    if (url.startsWith("https://firestore.googleapis.com/")) {
      authReads++;
      expect(request.headers.get("authorization")).toBe("Bearer fake");
      if (url.endsWith("/accounts/qa")) return Response.json({ name: root + "/accounts/qa", fields: { enabled: { booleanValue: true } } });
      expect(url.endsWith(":runQuery")).toBe(true);
      return Response.json([{ document: { name: root + "/players/p1", fields: {
        "management-id": { stringValue: "p1" }, "firebase-uid": { stringValue: "qa" }, "is-login-enabled": { booleanValue: true },
      } } }]);
    }
    expect(new URL(request.url).origin).toBe(base);
    return worker.fetch(request, { FIREBASE_PROJECT_ID: "demo" });
  });
  const user = { getIdToken: async () => "fake" } as Parameters<typeof loadStaticPersonalScope>[1];
  const own = await loadStaticPersonalScope(base, user, fixture.tournaments, 7);
  expect(own.visiblePlayers.map(p => p["management-id"])).toEqual(["p1"]);
  expect(own.managedTournaments).toEqual([]);
  fixture.managed = ["managed"];
  const managed = await loadStaticPersonalScope(base, user, fixture.tournaments, 7);
  expect(managed.visiblePlayers.map(p => p["management-id"])).toEqual(["p1", "p2"]);
  expect(managed.managedTournaments).toEqual(fixture.tournaments.slice(0, 2));
  expect(authReads).toBe(4);
}, 15_000);
