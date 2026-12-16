import {
  PublicationCoordinator,
  callPublicationCoordinator,
} from "../../cloudflare-data/publication/static-publication-coordinator.mjs";
import { prepareStaticCatalog } from "../../cloudflare-data/storage/static-data-catalog.mjs";
import { buildStaticBattleChanges } from "../../cloudflare-data/battle-analysis/static-battle-analysis.mjs";
import {
  loadStaticPublicationStatus,
  releaseStaticDraftReservation,
} from "../../cloudflare-data/publication/static-publication-status.mjs";
import {
  loadStaticTournamentCalculation,
  commitStaticTournament,
} from "../../cloudflare-data/tournaments/static-tournament-publication.mjs";
import { sealAdminAsset } from "../../cloudflare-data/admin/static-admin-crypto.mjs";

const INDEX = "/data/tournaments/index.json";
const RATING = "/data/rating-state.json";
const NOTICE = "/data/notices.json";
const keys = { "active-key-id": "test", keys: { test: Buffer.alloc(32, 11).toString("base64") } };
const admin = { uid: "admin", role: "super-admin" };
function uuid(n) {
  return "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
}

function version(n) {
  return { versionId: uuid(n * 2), deploymentId: uuid(n * 2 + 1) };
}
// DOの原子的状態更新とStatic Assetsの一括切替を模擬します。実サービスは使用しません。
async function setup(extra = {}) {
  const initial = await prepareStaticCatalog(undefined, undefined, 7, {
    ...(await buildStaticBattleChanges([], keys)),
    [INDEX]: JSON.stringify({ version: 2, "publish-revision": 7, tournaments: [] }),
    [RATING]: '{"players":{}}',
    [NOTICE]: '{"notices":[]}',
    ...extra,
  });
  let files = new Map();
  let active = version(7);
  let prepared;
  let state = new Map();
  let tail = Promise.resolve();
  const storage = {
    transaction(callback) {
      const work = tail.then(async () => {
        let draft = structuredClone(state);
        const value = await callback({
          async get(key) {
            return structuredClone(draft.get(key));
          },
          async put(key, next) {
            draft.set(key, structuredClone(next));
          },
        });
        state = draft;
        return value;
      });
      tail = work.catch(() => {});
      return work;
    },
  };
  const coordinator = new PublicationCoordinator({ storage });
  const namespace = {
    idFromName: (name) => name,
    get: () => ({ fetch: (url, options) => coordinator.fetch(new Request(url, options)) }),
  };
  const call = (action, input) => callPublicationCoordinator(namespace, action, input);
  async function materialize(plan) {
    return new Map(
      await Promise.all(
        Object.entries(plan.manifest).map(async ([path, entry]) => [
          path,
          Buffer.from(await plan.get(entry.hash), "base64").toString("utf8"),
        ]),
      ),
    );
  }
  files = await materialize(initial);
  await call("initialize", { revision: 7, active, "catalog-digest": initial["catalog-digest"] });
  const env = {
    PUBLICATION_COORDINATOR: namespace,
    STATIC_ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        return files.has(path)
          ? new Response(files.get(path))
          : new Response(null, { status: 404 });
      },
    },
  };
  let creates = 0;
  const operations = {
    async active() {
      return active;
    },
    async create(_config, plan, revision) {
      creates++;
      prepared = await materialize(plan);
      return {
        versionId: version(revision).versionId,
        previousVersionId: active.versionId,
        previousDeploymentId: active.deploymentId,
      };
    },
    async activate(_config, target, _fetcher, beforeSwitch) {
      await beforeSwitch();
      files = prepared;
      active = {
        versionId: target.versionId,
        deploymentId: version((await call("status")).revision + 1).deploymentId,
      };
    },
  };
  return { env, operations, call, files: () => files, creates: () => creates };
}

import { createInterface } from "node:readline";
import {
  loadConfirmedStaticCatalog,
  readStaticRatingHistory,
  readEditableStaticTournamentIds,
  readStaticAdminTournament,
} from "../../cloudflare-data/admin/static-admin-read.mjs";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
globalThis.fetch = () => {
  throw Error("Offsite fetch prohibited");
};
const fixture = JSON.parse(
  readFileSync(new URL("../../cloudflare-data/fixtures/sample-snapshot.json", import.meta.url)),
);
const STATE = "/data/admin/publication-state.json",
  HISTORY = "/data/admin/rating-history.json";
const root = "/api/preview/static/";
let context, people, publicKeys;
async function handle({ path, body, who, revision }) {
  if (path === "init") {
    admin.uid = who;
    keys.keys.test = randomBytes(32).toString("base64");
    people = body.players;
    publicKeys = { "active-key-id": "test", keys: { test: body.key } };
    const state = {
      version: 1,
      "statistics-reuse-version": null,
      "snapshot-catalog": [],
      "calculation-players": people.map((p) => ({
        "management-id": p["management-id"],
        "is-rating-participant": true,
        "created-at": p["created-at"],
      })),
    };
    context = await setup({
      [STATE]: await sealAdminAsset(STATE, state, keys),
      [HISTORY]: await sealAdminAsset(HISTORY, body.history, keys),
      [NOTICE]: JSON.stringify({ version: 1, "generated-at": "", notices: [] }),
      [RATING]: JSON.stringify({
        version: 1,
        "last-tournament-id": "",
        "updated-at": "",
        players: {},
      }),
      "/data/players.json": JSON.stringify({
        version: 1,
        "generated-at": "2026-01-01T00:00:00Z",
        players: people.map((p) => ({
          "player-id": p["management-id"],
          "public-name": p["player-name"],
          "is-active": true,
        })),
      }),
      "/data/parts.json": JSON.stringify(body.parts),
      "/data/statistics.json": JSON.stringify({
        ...fixture.statistics,
        months: [],
        tournaments: [],
      }),
    });
    return true;
  }
  const { env, operations, creates, files } = context;
  if (path === "counts")
    return { creates: creates(), rev: (await context.call("status")).revision };
  if (path.startsWith("/data/") && !path.startsWith("/data/admin/") && files().has(path))
    return JSON.parse(files().get(path));
  if (!path.startsWith(root)) throw Error("Unknown path " + path);
  const action = path.slice(root.length);
  if (action === "status") return loadStaticPublicationStatus(env, admin);
  if (action === "release") return releaseStaticDraftReservation(env, admin, body);
  if (action === "tournament-calculation")
    return loadStaticTournamentCalculation(env, admin, body, keys, operations);
  if (action === "tournament-commit")
    return commitStaticTournament(
      env,
      admin,
      body.proposal,
      body.commit,
      keys,
      publicKeys,
      operations,
    );
  const catalog = await loadConfirmedStaticCatalog(env, Number(revision));
  if (action === "rating-history")
    return readStaticRatingHistory(env.STATIC_ASSETS, catalog, admin, keys);
  if (action === "editable-tournaments")
    return readEditableStaticTournamentIds(env, catalog, admin, keys);
  if (action.startsWith("tournaments/"))
    return readStaticAdminTournament(env.STATIC_ASSETS, catalog, admin, action.slice(12), keys);
  if (action === "players") return { revision: catalog.revision, players: people };
  throw Error("Unknown action " + action);
}
for await (const line of createInterface({ input: process.stdin })) {
  try {
    console.log(JSON.stringify({ data: await handle(JSON.parse(line)) }));
  } catch (e) {
    console.log(JSON.stringify({ failed: e.message, where: e.stack.split("\n")[1] }));
  }
}
