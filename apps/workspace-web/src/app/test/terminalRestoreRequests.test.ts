import { afterEach, expect, it, vi } from "vitest";
import { STATIC_PUBLICATION_PATHS as paths } from "@shared/static-publication-paths.mjs";
import { loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { createWorkspacePublicationReads } from "../workspacePublicationReads";
import { loadTerminalRestoreSnapshot } from "../loadTerminalRestoreSnapshot";

const getKeys = vi.hoisted(() => vi.fn());
vi.mock("@workspace/lib/firebase", () => ({
  ensurePrivateDataKeyDocument: getKeys,
  getWorkspaceFirebaseClients: () => ({
    auth: { currentUser: { uid: "fixture", getIdToken: async () => "fixture-token" } },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it.each(["ready", "parts-failure", "changed"] as const)("現行版の端末復元で各読取と版照合を区別する: %s", async outcome => {
  const base = "https://fixture.invalid";
  vi.stubEnv("VITE_DATA_SITE_BASE_URL", base);
  const revision = 7;
  const parts = "/data/parts.json";
  const fixtures: Record<string, unknown> = {
    [paths.editableTournaments]: { revision, "tournament-ids": [] },
    "/data/tournaments/index.json": { version: 2, "publish-revision": revision, tournaments: [] },
    "/data/rating-state.json": { version: 1, "last-tournament-id": "", "updated-at": "2026-11-11", players: {} },
    "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
    [paths.players]: { revision, players: [] },
    [paths.ratingHistory]: { revision, history: { version: 1, checkpoints: [], resets: [] } },
    [parts]: workspaceEmptyParts(),
  };
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), base);
    expect(options?.method ?? "GET").toBe("GET");
    calls.push(url.pathname);
    if (url.pathname === paths.status) {
      const current = outcome === "changed" && calls.filter(path => path === paths.status).length === 3 ? 8 : revision;
      return Response.json({ revision: current, "published-revision": current, status: "published", "updated-at": "", "error-code": "" });
    }
    if (url.pathname === parts && outcome === "parts-failure") return new Response(null, { status: 503 });
    return Response.json(fixtures[url.pathname]);
  }));
  const reads = createWorkspacePublicationReads({
    access: { uid: "fixture", role: "super-admin" }, apiBaseUrl: base, isStaticWorkspace: true,
    loadPublicationStatus: () => loadStaticPublicationStatus(base, "fixture-token"),
  });
  const legacy = vi.fn();
  const snapshot = loadTerminalRestoreSnapshot(true, {
    ...reads, ensurePrivateDataKeyDocument: getKeys, loadPublishedWorkspaceData: legacy, loadPublishedPartsData,
  });
  if (outcome === "ready") {
    await expect(snapshot).resolves.toMatchObject({ restoredData: { "cloudflare-preview-revision": revision } });
  } else if (outcome === "changed") {
    await expect(snapshot).rejects.toThrow("公開版が変更");
  } else {
    await expect(snapshot).rejects.toThrow("パーツ");
  }
  expect(calls[0]).toBe(paths.status);
  expect(calls).toHaveLength(outcome === "parts-failure" ? 9 : 10);
  expect(calls[5]).toBe(paths.status);
  expect(calls.slice(9)).toEqual(outcome === "parts-failure" ? [] : [paths.status]);
  expect(calls.filter(path => path !== paths.status).sort()).toEqual(Object.keys(fixtures).sort());
  expect(getKeys).not.toHaveBeenCalled();
  expect(legacy).not.toHaveBeenCalled();
});
