import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const entry = "/fixture-workspace";
const syntheticPlayer = "CI合成選手X1";
const fixtures = {
  "/data/players.json": { version: 1, "generated-at": "", players: [
    { "player-id": "fixture-player", "public-name": syntheticPlayer, "is-active": true },
  ] },
  "/data/rating-state.json": {
    version: 1, "last-tournament-id": "", "updated-at": "",
    players: { "fixture-player": { rating: 1500, deviation: 350, volatility: 0.06 } },
  },
  "/data/parts.json": { version: 1, "updated-at": "", categories: [], parts: [] },
  "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [] },
  "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
};
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
};
const csp = "default-src 'self' data:; connect-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:;";

async function startSite(app) {
  const root = resolve("dist", app);
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (request.method !== "GET") { response.writeHead(405).end(); return; }
    if (app === "public" && Object.hasOwn(fixtures, path)) {
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(fixtures[path]));
      return;
    }
    const file = resolve(root, "." + (path === "/" || (app === "workspace" && path === entry) ? "/index.html" : path));
    if (!file.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    try {
      const bytes = await readFile(file);
      response.writeHead(200, {
        "content-type": mime[extname(file)] ?? "application/octet-stream",
        "content-security-policy": csp,
      });
      response.end(bytes);
    } catch {
      if (!response.headersSent) response.writeHead(404);
      response.end();
    }
  });
  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", ready);
  });
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function readBrowserDom(url) {
  const profile = await mkdtemp(join(tmpdir(), "beyrate-browser-fixture-"));
  try {
    const { stdout } = await exec(process.env.CHROME_BIN || "google-chrome", [
      "--headless", "--no-first-run", "--disable-background-networking",
      "--disable-gpu", "--no-proxy-server", "--disable-dev-shm-usage",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--virtual-time-budget=10000", "--dump-dom", `--user-data-dir=${profile}`, url,
    ], { timeout: 35000, maxBuffer: 2 * 1024 * 1024 });
    return stdout;
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

const sites = [];
try {
  const publicSite = await startSite("public");
  sites.push(publicSite.server);
  const ranking = await readBrowserDom(publicSite.origin + "/#ranking");
  assert.ok(ranking.includes('id="ranking-title"'), "The production build must render the ranking route.");
  assert.ok(ranking.includes(syntheticPlayer), "The ranking must render a player from the local fixture.");
  const workspace = await startSite("workspace");
  sites.push(workspace.server);
  const root = await readBrowserDom(workspace.origin + "/");
  assert.ok(root.includes('class="not-found-shell"'), "The workspace root must be hidden.");
  const signIn = await readBrowserDom(workspace.origin + entry);
  assert.ok(signIn.includes('name="username"'), "The configured workspace entry must render a signed-out login.");
  assert.ok(!signIn.includes('class="workspace-shell"'), "The editing shell must not appear while signed out.");
  console.log("Browser smoke passed: public ranking fixture, workspace root protection, signed-out workspace entry.");
} finally {
  await Promise.all(sites.map(server => new Promise(resolveClose => server.close(resolveClose))));
}
