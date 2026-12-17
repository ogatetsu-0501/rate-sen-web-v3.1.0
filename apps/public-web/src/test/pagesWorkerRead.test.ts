// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { loadStaticPersonalScope } from "@public/lib/personalScope";
import { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";

// 本番認証・保存層には接続せず、実際の画面クライアント→Worker→画面の読取り契約を検証する。
vi.mock("@public/lib/firebase", () => ({}));
vi.mock("../../../../cloudflare-data/routes/worker-http.mjs", async original => ({
  ...await original<object>(),
  authenticate: async () => ({ admin: { uid: "qa" }, token: "fake" }),
  authenticateUser: async () => ({ uid: "qa", token: "fake" }),
}));
vi.mock("../../../../cloudflare-data/auth/auth.mjs", () => ({
  assertWorkspaceAdmin: async () => ({ uid: "qa", role: "super-admin" }),
}));
vi.mock("../../../../cloudflare-data/publication/static-publication-coordinator.mjs", () => ({
  readPublicationCoordinatorStatus: async () => ({ state: { revision: 7, "catalog-digest": "test" } }),
  callPublicationCoordinator: async () => ({ state: { revision: 7, "catalog-digest": "test" } }),
}));
vi.mock("../../../../cloudflare-data/admin/static-admin-read.mjs", () => ({
  loadConfirmedStaticCatalog: async () => ({ revision: 7 }),
}));
vi.mock("../../../../cloudflare-data/battle-analysis/battle-analysis-codec.mjs", () => ({ loadAnalysisKeys: async () => ({}) }));
vi.mock("../../../../cloudflare-data/admin/static-admin-crypto.mjs", () => ({ loadAdminKeyDocument: () => ({}) }));
vi.mock("../../../../cloudflare-data/players/static-player-master.mjs", () => ({
  loadStaticPlayerOriginals: async () => [{ "management-id": "p1", "player-name": "QA" }],
  assertStaticPlayerMaster: () => undefined,
}));
vi.mock("../../../../cloudflare-data/publication/static-update.mjs", () => ({
  readStaticJson: async () => ({ "publish-revision": 7, tournaments: [] }),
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
