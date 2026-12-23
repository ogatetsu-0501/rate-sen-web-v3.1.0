import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import ts from "typescript";

const workspaceStorageFixture = "/__test__/workspace-storage";
const workspaceStorageModule = workspaceStorageFixture + ".js";
const entry = "/fixture-workspace";
const syntheticPlayer = "CI合成選手X1";
const noticeTitles = Array.from({ length: 6 }, (_, index) => `CI合成お知らせ${6 - index}`);
const monthlyStatisticsLabel = "CI合成月別統計";
const cumulativeStatisticsLabel = "CI合成累計統計";
function scatterGroup(type, label, key) {
  const entries = key ? [{
    key, name: "CI合成" + key, parts: ["CI合成ブレード", key],
    "adoption-count": 2, "adoption-denominator": 4, "adoption-rate": 50,
    wins: 1, losses: 1, "match-count": 2, "win-rate": 50, "adoption-delta": 0, "win-rate-delta": 0,
  }] : [];
  return {
    type, label, "top-limit": 10, "average-adoption-rate": key ? 50 : 0,
    "overall-win-rate": key ? 50 : null, ranking: entries, scatter: entries,
  };
}

const cumulativeStatistics = {
  "scope-type": "cumulative", "scope-key": "fixture-total", label: cumulativeStatisticsLabel,
  "participant-entry-count": 4, "registered-entry-count": 4, "registered-bey-count": 12,
  "coverage-rate": 100, "match-count": 2,
  customs: [
    scatterGroup("blade-bit", "ブレード × ビット", "A"),
    scatterGroup("blade-ratchet", "ブレード × ラチェット", "B"),
    scatterGroup("blade-ratchet-bit", "ブレード × ラチェット × ビット", null),
  ],
  parts: [{
    key: "blade", label: "ブレード", "sort-order": 1, "denominator-label": "全登録枠",
    rows: [{ key: "fixture-blade", name: "CI合成ブレード",
      "adoption-count": 2, "adoption-denominator": 4, "adoption-rate": 50,
      wins: 1, losses: 1, "match-count": 2, "win-rate": 50 }],
  }],
};
const fixtures = {
  "/data/players.json": { version: 1, "generated-at": "", players: [
    { "player-id": "fixture-player", "public-name": syntheticPlayer, "is-active": true },
    { "player-id": "fixture-player2", "public-name": "CI合成選手X2", "is-active": true },
  ] },
  "/data/rating-state.json": {
    version: 1, "last-tournament-id": "", "updated-at": "",
    players: { "fixture-player": { rating: 1500, deviation: 350, volatility: 0.06 } },
  },
  "/data/parts.json": { version: 1, "updated-at": "", categories: [], parts: [] },
  "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [] },
  "/data/statistics.json": {
    version: 1, "generated-at": "2026-01-01T00:00:00Z", settings: { tournament: 10, month: 10, cumulative: 10 },
    tournaments: [],
    months: [{ ...cumulativeStatistics, "scope-type": "month", "scope-key": "2026-01", label: monthlyStatisticsLabel }],
    cumulative: cumulativeStatistics,
  },
  "/data/notices.json": {
    version: 1, "generated-at": "", notices: [...noticeTitles].reverse().map((title, index) => ({
      "notice-id": `fixture-notice-${index + 1}`, "published-on": `2026-01-0${index + 1}`,
      title, url: "", "created-at": "", "updated-at": "",
    })),
  },
};
const rankingDetailPath = "/data/tournaments/2026-01/fixture-ranking-detail.json";
const rankingDetailIndex = {
  "tournament-id": "fixture-ranking-detail", "tournament-name": "CI合成大会",
  "held-on": "2026-01-03", month: "2026-01", "participant-ids": ["fixture-player"],
  "top-four": [], "asset-path": rankingDetailPath,
};
const rankingOutageFixtures = {
  ...fixtures,
  "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [rankingDetailIndex] },
  [rankingDetailPath]: {
    version: 2, revision: 1, "tournament-id": rankingDetailIndex["tournament-id"],
    "tournament-name": rankingDetailIndex["tournament-name"], "held-on": rankingDetailIndex["held-on"],
    "public-data": {
      "tournament-name": rankingDetailIndex["tournament-name"], "held-on": rankingDetailIndex["held-on"],
      "participant-ids": ["fixture-player"], matches: [],
      "preliminary-league-count": 1, "confirmed-preliminary-rankings": {},
      ratings: [{ "player-id": "fixture-player", rating: 1500, "rating-change": 20 }],
    },
    "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
  },
};
const tournamentCardTitles = [
  "CIファン主催BEYRate",
  "CI S1イベント-BEYRate",
  "CI長い大会名の折り返し確認" + "LONGTOURNAMENTNAME".repeat(4),
];
const tournamentCardFixtures = {
  ...fixtures,
  "/data/tournaments/index.json": {
    version: 1, "generated-at": "", tournaments: tournamentCardTitles.map((name, index) => ({
      ...rankingDetailIndex, "tournament-id": "fixture-card-" + index, "tournament-name": name,
      "held-on": "2026-01-0" + (3 - index), "top-four": ["fixture-player"],
    })),
  },
};
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
};
const csp = "default-src 'self' data:; connect-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:;";

async function startSite(app, { rankingDetailOutage = false, tournamentCards = false } = {}) {
  const storageModule = app === "workspace"
    ? ts.transpileModule(await readFile("apps/workspace-web/src/lib/workspaceStore.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText
    : null;
  let documents = tournamentCards ? tournamentCardFixtures : rankingDetailOutage ? rankingOutageFixtures : fixtures;
  const root = resolve("dist", app);
  const jsonRequests = new Map();
  let isStatisticsFailurePending = false;
  let isPlayersFailurePending = false;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (request.method !== "GET") { response.writeHead(405).end(); return; }
    if (storageModule && (path === workspaceStorageFixture || path === workspaceStorageModule)) {
      const isModule = path === workspaceStorageModule;
      response.writeHead(200, {
        "content-type": isModule ? mime[".js"] : mime[".html"],
        "content-security-policy": csp,
      }).end(isModule ? storageModule : '<!doctype html><title>Local draft storage fixture</title>');
      return;
    }
    if (app === "public" && path.startsWith("/data/") && path.endsWith(".json")) {
      jsonRequests.set(path, (jsonRequests.get(path) ?? 0) + 1);
    }
    if (app === "public" && Object.hasOwn(documents, path)) {
      if (rankingDetailOutage && path === rankingDetailPath && jsonRequests.get(path) === 1) {
        response.writeHead(503).end();
        return;
      }
      if (path === "/data/players.json" && isPlayersFailurePending) {
        isPlayersFailurePending = false;
        response.writeHead(503).end();
        return;
      }
      if (path === "/data/statistics.json" && isStatisticsFailurePending) {
        isStatisticsFailurePending = false;
        response.writeHead(503).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(documents[path]));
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
  return { server, jsonRequests, origin: `http://127.0.0.1:${server.address().port}`,
    failStatisticsOnce: () => { isStatisticsFailurePending = true; },
    failPlayersOnce: () => { isPlayersFailurePending = true; },
    setPublicPlayerName: name => {
      const path = "/data/players.json";
      const players = documents[path];
      documents = { ...documents, [path]: { ...players, players: players.players.map(player =>
        player["player-id"] === "fixture-player" ? { ...player, "public-name": name } : player,
      ) } };
    } };
}

async function until(check, timeoutMs) {
  const untilMs = Date.now() + timeoutMs;
  do {
    try {
      const result = await check();
      if (result) return result;
    } catch { /* Chrome may still be starting. */ }
    await delay(100);
  } while (Date.now() < untilMs);
  return undefined;
}

async function verifyWorkspaceStorage({ evaluate, send }, origin) {
  const storeModule = JSON.stringify(workspaceStorageModule);
  const initial = await evaluate(`(async () => {
    const { saveWorkspaceDraft, loadWorkspaceDraft } = await import(${storeModule});
    const empty = { players: [], tournaments: [], notices: [], "rating-state": null };
    const draft = {
      ...empty, tournaments: [{ "tournament-name": "CI storage fixture A" }],
      "cloudflare-preview-revision": 4,
    };
    await saveWorkspaceDraft("fixture-storage-a", draft);
    const absentBeforeSave = await loadWorkspaceDraft("fixture-storage-b");
    await saveWorkspaceDraft("fixture-storage-b", {
      ...empty, tournaments: [{ "tournament-name": "CI storage fixture B" }],
      "cloudflare-preview-revision": 9,
    });
    return { absentBeforeSave };
  })()`, true);
  assert.deepEqual(initial, { absentBeforeSave: null }, "A fresh account must start without a device draft.");
  const reopenUrl = origin + workspaceStorageFixture + "?reopened=1";
  await send("Page.navigate", { url: reopenUrl });
  assert.ok(await until(() => evaluate(
    'location.search === "?reopened=1" && document.title === "Local draft storage fixture"',
  ), 5000), "The fixture page must reload before reading device data.");
  const actual = await evaluate(`(async () => {
    const { loadWorkspaceDraft } = await import(${storeModule});
    const read = async (uid) => {
      const saved = await loadWorkspaceDraft(uid);
      return [saved.tournaments[0]["tournament-name"], saved["cloudflare-preview-revision"]];
    };
    return [await read("fixture-storage-a"), await read("fixture-storage-b")];
  })()`, true);
  assert.deepEqual(actual, [["CI storage fixture A", 4], ["CI storage fixture B", 9]],
    "After page reload the two device drafts must retain their own data and revisions.");
}

/** Inspect only our isolated browser's localhost test page. Wait in real time for IndexedDB/Auth startup. */
async function readBrowserDom(url, expectedMarker, { viewport, reducedMotion, verify } = {}) {
  const profile = await mkdtemp(join(tmpdir(), "beyrate-browser-fixture-"));
  const child = spawn(process.env.CHROME_BIN || "google-chrome", [
    "--headless", "--no-first-run", "--disable-background-networking",
    "--disable-gpu", "--no-proxy-server", "--disable-dev-shm-usage",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  // Keep only the launch failure details. Chrome logs can be noisy and the fixture data is not needed here.
  let exitReason = "";
  let launchStderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => { launchStderr = (launchStderr + chunk).slice(-2048); });
  const exited = once(child, "exit").then(([code, signal]) => {
    exitReason = signal ? `signal ${signal}` : `exit code ${code}`;
  }).catch((error) => {
    exitReason = `spawn error ${error.code ?? error.name}`;
  });
  let socket;
  try {
    const launch = await until(async () => {
      if (exitReason) return { exitReason };
      const [port] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
      return /^\d+$/.test(port) && { port };
    }, 12000);
    assert.ok(launch?.port, `Chrome did not open a local debugging port. ${launch?.exitReason ?? "startup timed out"}. ${launchStderr.trim()}`);
    const { port } = launch;
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
    const target = tabs.find(tab => tab.type === "page");
    assert.ok(target?.webSocketDebuggerUrl, "Chrome did not expose the fixture tab.");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, "open", { signal: AbortSignal.timeout(4000) });
    let nextId = 0;
    const inflight = new Map(), errors = [];
    socket.addEventListener("message", event => {
      const packet = JSON.parse(event.data);
      if (packet.method === "Runtime.exceptionThrown" && errors.length < 4) {
        const detail = packet.params.exceptionDetails;
        errors.push(detail.exception?.description?.split("\n")[0] ?? detail.text);
      }
      const pending = inflight.get(packet.id);
      if (pending) {
        inflight.delete(packet.id);
        clearTimeout(pending.timer);
        if (packet.error) pending.reject(new Error(packet.error.message));
        else pending.resolve(packet.result);
      }
    });
    function send(method, params) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          inflight.delete(id);
          reject(new Error(`Chrome did not respond to ${method}.`));
        }, 4000);
        inflight.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    await send("Runtime.enable");
    if (viewport) {
      await send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: true });
    }
    if (reducedMotion) {
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    }
    function evaluate(expression, awaitPromise = false) {
      return send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise }).then(({ result, exceptionDetails }) => {
        assert.ok(!exceptionDetails, "Failed to read browser fixture state.");
        return result.value;
      });
    }
    await send("Page.navigate", { url });
    const documentHtml = await until(async () => {
      const html = await evaluate("document.documentElement?.outerHTML");
      return html?.includes(expectedMarker) && html;
    }, 15000);
    assert.ok(documentHtml, `Fixture did not render ${expectedMarker}. Browser exceptions: ${errors.join(" | ") || "none"}`);
    await verify?.({ evaluate, send });
    return documentHtml;
  } finally {
    socket?.close();
    child.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

const mobileViewport = { width: 390, height: 844 };
async function verifyMobileViewport({ evaluate }, expectedWidth = mobileViewport.width) {
  const { viewportWidth, pageWidth } = await evaluate(`({
    viewportWidth: document.documentElement.clientWidth,
    pageWidth: document.documentElement.scrollWidth,
  })`);
  assert.equal(viewportWidth, expectedWidth, "The browser must use the intended mobile layout width.");
  assert.ok(pageWidth <= viewportWidth + 1, `Mobile document overflow: ${pageWidth}px in ${viewportWidth}px.`);
}
async function verifyLeagueGuideSelection({ evaluate }, width) {
  const selectRow = index => evaluate(`(() => {
    const select = document.querySelector(".league-guide-selector select");
    if (!select) return null;
    select.selectedIndex = ${index};
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return select.value;
  })()`);
  const selection = `document.querySelector(".league-guide-table__current > th:nth-child(2)")?.textContent`;
  const panel = "rgb(16, 16, 16)", raised = "rgb(21, 21, 21)", tint = "rgba(255, 157, 0, 0.1)";
  try {
    for (const index of [1, 2]) {
      const count = await selectRow(index);
      assert.ok(count && await until(() => evaluate(`${selection} === "${count}人"`), 3000),
        `The league guide must highlight the selected participant count at ${width}px.`);
      const cells = await evaluate(`(() => {
        const rows = document.querySelector(".league-guide-table tbody").rows;
        const group = getComputedStyle(rows[0].cells[0]);
        const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return {
          backgrounds: Array.from(rows).slice(0, 3).map(row =>
            Array.from(row.cells, cell => getComputedStyle(cell).backgroundColor)),
          minWidth: group.minWidth,
          fontMatches: Math.abs(parseFloat(group.fontSize) - 0.92 * rootSize) < 0.02,
        };
      })()`);
      const stripe = colors => colors.map(color => Array(5).fill(color));
      assert.deepEqual(cells, {
        backgrounds: stripe(index === 1 ? [tint, raised, panel] : [panel, tint, panel]),
        minWidth: "98px",
        fontMatches: true,
      }, `Selected rows, normal stripes and group heading styles must be preserved at ${width}px.`);
    }
  } finally {
    await selectRow(0);
  }
}

async function verifyLeagueGuideTableScroll({ evaluate }, width, mustScroll = false) {
  const layout = await evaluate(`(() => {
    const scroller = document.querySelector(".league-guide-table-panel > .table-scroll");
    const table = scroller?.querySelector(":scope > table.league-guide-table");
    const lastHeading = table?.querySelector("thead th:last-child");
    if (!table?.tBodies[0]?.rows.length || !lastHeading) return null;
    const tableStyle = getComputedStyle(table);
    const right = scroller.getBoundingClientRect().right;
    scroller.scrollLeft = 0;
    const shouldScroll = lastHeading.getBoundingClientRect().right > right + 1;
    scroller.scrollLeft = scroller.scrollWidth;
    const scrolled = scroller.scrollLeft;
    const lastColumnRevealed = lastHeading.getBoundingClientRect().right <= right + 1;
    scroller.scrollLeft = 0;
    return {
      scrolled, shouldScroll, lastColumnRevealed,
      overflowX: getComputedStyle(scroller).overflowX,
      tableLayout: tableStyle.tableLayout,
      minWidth: tableStyle.minWidth, maxWidth: tableStyle.maxWidth,
      cellWordBreak: getComputedStyle(lastHeading).wordBreak,
    };
  })()`);
  assert.ok(layout, `The league table must use the common scroll wrapper at ${width}px.`);
  assert.deepEqual([layout.overflowX, layout.tableLayout, layout.minWidth, layout.maxWidth, layout.cellWordBreak],
    ["auto", "auto", "100%", "none", "normal"], `Intrinsic table styles must stay the same at ${width}px.`);
  if (mustScroll) assert.ok(layout.shouldScroll, "A narrow phone must show only part of the wide table at first.");
  if (layout.shouldScroll) assert.ok(layout.scrolled > 0, `The wide table must scroll at ${width}px.`);
  assert.ok(layout.lastColumnRevealed, `The last column must be reachable at ${width}px.`);
}

async function verifyLeagueDrawGrid({ evaluate, send }) {
  const widths = [390, 819, 820, 821, 1099, 1100, 1101, 1280];
  const seenColumnCounts = new Set();
  for (const width of widths) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 });
    assert.ok(await until(() => evaluate(`window.innerWidth === ${width}`), 4000),
      `The league draw grid must resize to ${width}px.`);
    const layout = await evaluate(`(() => {
      const grid = document.querySelector(".league-guide-lottery__steps");
      const cards = Array.from(grid.querySelectorAll(":scope > article"));
      const boxes = cards.map(card => card.getBoundingClientRect());
      const first = boxes[0], bounds = grid.getBoundingClientRect();
      return {
        columns: boxes.filter(box => Math.abs(box.top - first.top) < 1).length,
        capacity: Math.min(cards.length, Math.max(1, Math.floor(bounds.width / 300))),
        sameRow: boxes.map(box => Math.abs(box.top - first.top) < 1),
        leftToRight: boxes.every((box, index) =>
          index === 0 || box.top > boxes[index - 1].top + 1 || box.left >= boxes[index - 1].right - 1),
        inside: boxes.every(box => box.left >= bounds.left - 1 && box.right <= bounds.right + 1),
        columnStarts: cards.map(card => getComputedStyle(card).gridColumnStart),
        labels: cards.map(card => card.querySelector("b")?.textContent),
      };
    })()`);
    seenColumnCounts.add(layout.columns);
    assert.equal(layout.columns, layout.capacity, `Grid columns must follow the available card width at ${width}px.`);
    assert.deepEqual(layout.sameRow, [true, layout.capacity >= 2, layout.capacity === 3],
      `Cards must wrap in their existing order at ${width}px.`);
    assert.deepEqual(layout.columnStarts, ["auto", "auto", "auto"]);
    assert.deepEqual(layout.labels, ["01", "02", "03"]);
    assert.ok(layout.leftToRight && layout.inside, `League draw cards must stay within the grid in reading order at ${width}px.`);
  }
  assert.deepEqual([...seenColumnCounts].sort(), [1, 2, 3], "Exercise all three draw-grid layouts.");
}

async function verifyLeagueGuideLayout({ evaluate, send }) {
  await verifyMobileViewport({ evaluate });
  await verifyLeagueGuideTableScroll({ evaluate }, mobileViewport.width, true);
  await verifyLeagueGuideTableKeyboard({ evaluate, send });
  assert.ok(await evaluate('!!document.querySelector(".league-guide-scroll-hint")?.getClientRects().length'),
    "The phone layout must show the scroll hint.");
  await verifyMobileViewport({ evaluate });

  await verifyLeagueGuideSelection({ evaluate }, mobileViewport.width);

  // The compact site header and the league guide hint use the same phone breakpoint.
  const compactWidth = 680;
  for (const width of [compactWidth - 1, compactWidth, compactWidth + 1]) {
    await send("Emulation.setDeviceMetricsOverride", { ...mobileViewport, width, deviceScaleFactor: 1, mobile: true });
    assert.ok(await until(() => evaluate(`document.documentElement.clientWidth === ${width}`), 4000),
      `The league guide must resize to ${width}px.`);
    await verifyMobileViewport({ evaluate }, width);
    const layout = await evaluate(`(() => {
      const visible = selector => !!document.querySelector(selector)?.getClientRects().length;
      return {
        headerPage: visible(".site-header__page"),
        swipeHint: visible(".league-guide-scroll-hint"),
        table: visible(".league-guide-table tbody tr"),
        menu: visible(".menu-trigger"),
      };
    })()`);
    const isCompact = width <= compactWidth;
    assert.deepEqual(layout, { headerPage: !isCompact, swipeHint: isCompact, table: true, menu: true },
      `Header and league guide must agree on the compact layout at ${width}px.`);
    await verifyLeagueGuideTableScroll({ evaluate }, width);
    await verifyLeagueGuideSelection({ evaluate }, width);
  }

  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.ok(await until(() => evaluate("window.innerWidth === 1280"), 4000), "The league guide must be resized to the desktop width.");
  const desktop = await evaluate(`({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    hasLeagueTable: !!document.querySelector(".league-guide-table tbody tr")?.getClientRects().length,
    tableLayout: getComputedStyle(document.querySelector(".league-guide-table")).tableLayout,
    podiumGold: getComputedStyle(document.documentElement).getPropertyValue("--podium-gold").trim(),
    lightning: getComputedStyle(document.documentElement).getPropertyValue("--lightning-accent-image").trim(),
    hasPhoneHint: !!document.querySelector(".league-guide-scroll-hint")?.getClientRects().length,
  })`);
  assert.ok(desktop.hasLeagueTable && !desktop.hasPhoneHint, "The desktop guide must still show the table without the phone swipe hint.");
  assert.ok(desktop.scrollWidth <= desktop.width + 1, "The desktop league guide must not overflow the document horizontally.");
  assert.equal(desktop.tableLayout, "auto");
  assert.equal(desktop.podiumGold, "#d8b34b");
  assert.match(desktop.lightning, /lightning-accent\.png/);
  await verifyLeagueGuideTableScroll({ evaluate }, 1280);
  await verifyLeagueGuideSelection({ evaluate }, 1280);
  await verifyLeagueDrawGrid({ evaluate, send });
}

async function verifyMobilePublicRefresh({ evaluate, send }, { jsonRequests, failPlayersOnce }) {
  await verifyMobileViewport({ evaluate }, 320);
  const hasVisibleButton = await evaluate(`(() => {
    const button = document.querySelector("button.refresh-button");
    if (!button || button.getAttribute("aria-label") !== "公開データを更新") return false;
    const { width, height, left, right } = button.getBoundingClientRect();
    const brand = document.querySelector(".site-brand").getBoundingClientRect();
    const menu = document.querySelector(".menu-trigger").getBoundingClientRect();
    if (width < 44 || height < 44 || brand.right > left || right > menu.left) return false;
    button.focus();
    return document.activeElement === button;
  })()`);
  assert.ok(hasVisibleButton, "Manual refresh must be labeled, visible and focusable without header overlap.");
  const previous = new Map(jsonRequests);
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
  await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  assert.ok(await until(() => Object.keys(fixtures).every((path) => jsonRequests.get(path) > previous.get(path)), 4000),
    "Enter must request the latest public JSON.");
  assert.ok(await until(() => evaluate('!document.querySelector(".refresh-button")?.disabled'), 4000),
    "Manual refresh must be enabled again when the requests finish.");
  for (const path of Object.keys(fixtures)) {
    assert.equal(jsonRequests.get(path), previous.get(path) + 1, `Expected one refresh request for ${path}.`);
  }

  const alertText = 'document.querySelector(".global-error[role=alert]")?.innerText ?? ""';
  const keepsRanking = `document.querySelector("#ranking-title") && document.body.innerText.includes(${JSON.stringify(syntheticPlayer)})`;
  const retryFromKeyboard = async () => {
    assert.ok(await evaluate(`(() => {
      const button = document.querySelector(".refresh-button");
      if (!button || button.disabled) return false;
      button.focus();
      return document.activeElement === button;
    })()`), "The mobile refresh control must be available for the next attempt.");
    await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
    await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  };
  failPlayersOnce();
  await retryFromKeyboard();
  assert.ok(await until(() => evaluate(`(${alertText}).includes("503")`), 4000),
    "A failed required request must expose the error in the ranking page.");
  assert.equal(await evaluate(keepsRanking), true, "The previous ranking must remain visible during the error.");
  assert.ok(await until(() => Object.keys(fixtures).every((path) => jsonRequests.get(path) >= previous.get(path) + 2), 4000),
    "The failed refresh must still start every public JSON request.");
  for (const path of Object.keys(fixtures)) {
    assert.equal(jsonRequests.get(path), previous.get(path) + 2, `Expected one request before retry for ${path}.`);
  }
  await retryFromKeyboard();
  assert.ok(await until(() => evaluate(`!(${alertText}) && !document.querySelector(".refresh-button")?.disabled`), 4000),
    "A successful retry must remove the alert and leave refresh available.");
  assert.equal(await evaluate(keepsRanking), true, "The ranking must remain visible after recovery.");
  for (const path of Object.keys(fixtures)) {
    const requests = jsonRequests.get(path) - previous.get(path);
    // An in-flight notices read can be shared across the failed refresh and its retry.
    if (path === "/data/notices.json") {
      assert.ok(requests === 2 || requests === 3, "Retry must share or start exactly one notices read.");
    } else {
      assert.equal(requests, 3, `Expected one request per refresh attempt for ${path}.`);
    }
  }

}

async function verifyWorkspaceCanvas({ evaluate }, selector) {
  const backgrounds = await evaluate(`["html", "body", ${JSON.stringify(selector)}].map(target => {
    const element = document.querySelector(target);
    return element ? getComputedStyle(element).backgroundColor : null;
  })`);
  assert.deepEqual(backgrounds, Array(3).fill("rgb(12, 14, 18)"), "The workspace canvas, body and signed-out shell must retain their dark background.");
}

async function verifyLoginKeyboard({ evaluate, send }) {
  const login = await evaluate(`(() => {
    const username = document.querySelector('input[name="username"]');
    const password = username?.form?.querySelector('input[type="password"]');
    const hasLabel = field => !!(field?.getAttribute("aria-label")?.trim() ||
      field?.getAttribute("aria-labelledby")?.trim().split(/\\s+/).some(id => document.getElementById(id)?.textContent?.trim()) ||
      Array.from(field?.labels ?? []).some(label => label.textContent?.trim()));
    username?.focus();
    return { focused: document.activeElement === username, usernameLabel: hasLabel(username), passwordLabel: hasLabel(password) };
  })()`);
  assert.deepEqual(login, { focused: true, usernameLabel: true, passwordLabel: true }, "Login inputs must be labeled and the username keyboard-focusable.");
  const key = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
  await send("Input.dispatchKeyEvent", { ...key, type: "keyDown" });
  await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  assert.equal(await evaluate("document.activeElement?.type"), "password", "Tab from username must reach the password field.");
}

async function verifyLeagueGuideTableKeyboard({ evaluate, send }) {
  const selector = ".league-guide-table-panel > .table-scroll";
  assert.ok(await evaluate(`(() => {
    const scroller = document.querySelector("${selector}");
    const title = document.getElementById(scroller?.getAttribute("aria-labelledby") ?? "");
    scroller?.focus();
    return document.activeElement === scroller && scroller.tabIndex === 0 &&
      scroller.getAttribute("role") === "region" && title?.textContent === "参加人数別の大会形式";
  })()`), "The mobile league table must expose a named, keyboard-focusable region.");

  const key = { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 };
  try {
    await send("Input.dispatchKeyEvent", { ...key, type: "rawKeyDown" });
    await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
    assert.ok(await until(() => evaluate(`document.querySelector("${selector}").scrollLeft > 0`), 3000),
      "ArrowRight must scroll the focused league table on a narrow viewport.");
  } finally {
    await evaluate(`(() => {
      const scroller = document.querySelector("${selector}");
      scroller.scrollLeft = 0;
      scroller.blur();
    })()`);
  }
}

async function verifyLeagueGuideBracketKeyboard({ evaluate, send }) {
  assert.equal(await evaluate(`(() => {
    const tab = document.querySelector(".league-guide-bracket-tabs [aria-selected='true']");
    tab?.focus();
    return document.activeElement === tab;
  })()`), true, "The current bracket tab must be focusable.");
  async function press(key, windowsVirtualKeyCode) {
    const parameters = { key, code: key, windowsVirtualKeyCode };
    await send("Input.dispatchKeyEvent", { ...parameters, type: "rawKeyDown" });
    await send("Input.dispatchKeyEvent", { ...parameters, type: "keyUp" });
  }
  const focusedSelection = (label) => evaluate(`(() => {
    const tab = document.activeElement;
    const panel = document.getElementById(tab?.getAttribute("aria-controls") ?? "");
    return tab?.textContent.trim() === ${JSON.stringify(label)} && tab.getAttribute("aria-selected") === "true" &&
      panel?.getClientRects().length > 0 && panel.getAttribute("aria-labelledby") === tab.id;
  })()`);
  for (const [key, code, label] of [
    ["ArrowLeft", 37, "12人トーナメント表"], ["ArrowRight", 39, "4人トーナメント表"], ["ArrowRight", 39, "8人トーナメント表"],
  ]) {
    await press(key, code);
    assert.ok(await until(() => focusedSelection(label), 3000), `The bracket keyboard must activate and focus ${label}.`);
  }
  await press("Tab", 9);
  assert.equal(await evaluate('document.activeElement?.getAttribute("role")'), "tabpanel",
    "Tab should reach the open bracket, not the other bracket tabs.");
}

async function verifyMenuKeyboard({ evaluate, send }) {
  const trigger = ".menu-trigger";
  const menu = "#public-site-navigation";
  const isReady = await evaluate(`(() => {
    const button = document.querySelector('${trigger}');
    button?.focus();
    return button === document.activeElement && button?.getAttribute("aria-controls") === "public-site-navigation";
  })()`);
  assert.equal(isReady, true, "Menu trigger must be focusable and identify its overlay.");
  async function press(key, windowsVirtualKeyCode) {
    const parameters = { key, code: key, windowsVirtualKeyCode };
    // Enter's carriage return lets Chrome run the native button activation.
    const text = key === "Enter" ? "\r" : "";
    await send("Input.dispatchKeyEvent", {
      ...parameters, type: text ? "keyDown" : "rawKeyDown", text, unmodifiedText: text,
    });
    await send("Input.dispatchKeyEvent", { ...parameters, type: "keyUp" });
  }
  await press("Enter", 13);
  assert.ok(await until(() => evaluate(`document.querySelector('${trigger}')?.getAttribute("aria-expanded") === "true"`), 3000), "Enter did not open menu.");
  await press("Tab", 9);
  assert.equal(await evaluate(`document.activeElement?.closest('${menu}')?.id`), "public-site-navigation", "Tab must reach a menu item.");
  assert.ok(await evaluate(`(() => {
    const focusedItem = document.activeElement;
    const footerLink = document.querySelector(".site-footer__links a");
    if (!footerLink) return false;
    footerLink.focus();
    return document.activeElement === focusedItem;
  })()`), "Background footer must not take focus while the menu is open.");
  await press("Escape", 27);
  assert.ok(await until(() => evaluate(`(() => {
    const button = document.querySelector('${trigger}');
    return document.activeElement === button && button?.getAttribute("aria-expanded") === "false" &&
      document.querySelector('${menu}')?.getAttribute("aria-hidden") === "true";
  })()`), 3000), "Escape must close the menu and return focus to its trigger.");
}

async function verifySignedValueStyles({ evaluate }) {
  const styles = await evaluate(`(() => {
    const fixture = document.createElement("div");
    const samples = Array.from(["personal-rating-history-table", "personal-analytics-table"], name => {
      const table = document.createElement("table");
      table.className = name;
      const row = table.insertRow();
      const values = ["personal-value--up", "personal-value--down", ""].map(name => {
        const cell = row.insertCell();
        cell.className = name;
        return cell;
      });
      fixture.append(table);
      return values;
    });
    const contribution = document.createElement("div");
    contribution.className = "personal-match-rating-change";
    contribution.innerHTML = '<span class="personal-value--up">+1</span><span class="personal-value--down">-1</span><span>0</span>';
    samples.push([...contribution.children]);
    const range = document.createElement("div");
    range.className = "statistics-rating-range-control";
    range.innerHTML = '<small>Fixture</small><small class="statistics-rating-range-error">Fixture error</small>';
    fixture.append(contribution, range);
    document.body.append(fixture);
    try {
      return [
        samples.map(values => values.map(value => getComputedStyle(value).color)),
        getComputedStyle(range.lastElementChild).color,
        getComputedStyle(range.firstElementChild).color,
      ];
    } finally {
      fixture.remove();
    }
  })()`);
  const positive = "rgb(139, 230, 163)";
  const negative = "rgb(255, 119, 104)";
  for (const [up, down, zero] of styles[0]) {
    assert.equal(up, positive);
    assert.equal(down, negative);
    assert.ok(zero !== positive && zero !== negative, "A neutral rating change must not acquire a sign color.");
  }
  assert.equal(styles[1], "rgb(255, 143, 143)");
  assert.notEqual(styles[2], styles[1], "The valid comparison range must keep its neutral hint.");
}

async function verifyScatterKeyboard({ evaluate, send }) {
  const tabs = 'document.querySelectorAll(".statistics-custom-tabs button")';
  const point = 'document.querySelector(".statistics-scatter__point")';
  const select = 'document.querySelector(".statistics-scatter__controls select")';
  const press = async (key, code, windowsVirtualKeyCode) => {
    const event = { key, code, windowsVirtualKeyCode };
    await send("Input.dispatchKeyEvent", { ...event, type: "keyDown" });
    await send("Input.dispatchKeyEvent", { ...event, type: "keyUp" });
  };
  const enterPlot = async () => {
    await evaluate(`${tabs}[2].focus()`);
    await press("Tab", "Tab", 9);
    assert.ok(await evaluate(`document.activeElement === ${point} && ${point}?.getAttribute("role") === "button"`),
      "Tab must reach the SVG scatter point from the last custom group button.");
  };
  await enterPlot();
  await press(" ", "Space", 32);
  assert.ok(await until(() => evaluate(`${point}?.getAttribute("aria-pressed") === "true" && ${select}?.value === "A"
    && document.querySelector(".statistics-scatter__selection strong")?.textContent === "CI合成A"`), 3000),
  "Space must select the point and synchronize the selector and live detail.");

  // Programmatic tab activation changes the dataset without first moving focus away from the SVG.
  await evaluate(`${tabs}[1].click()`);
  assert.ok(await until(() => evaluate(`document.activeElement === ${select} && ${select}?.value === ""
    && ${point}?.getAttribute("aria-label") === "CI合成Bを選択" && !document.querySelector(".statistics-scatter__selection")`), 3000),
  "When the focused point disappears, the replacement selector must receive focus without stale details.");
  await enterPlot();
  await press("Enter", "Enter", 13);
  assert.ok(await until(() => evaluate(`${select}?.value === "B"`), 3000), "Enter must select the replacement point.");
  await evaluate(`${tabs}[2].click()`);
  assert.ok(await until(() => evaluate(`document.activeElement.matches(".statistics-scatter-card .statistics-empty")`), 3000),
    "When no points remain, focus must move to the empty message.");
  await evaluate(`${tabs}[0].click()`);
  await enterPlot();
  await evaluate(`${tabs}[1].focus(); ${tabs}[1].click()`);
  assert.ok(await until(() => evaluate(`${point}?.getAttribute("aria-label") === "CI合成Bを選択"
    && document.activeElement === ${tabs}[1]`), 3000), "A user who left the plot must retain focus on the group button.");
}

async function verifyPublicStatistics({ evaluate, send }) {
  await verifyMobileViewport({ evaluate });
  const chartSelector = '.statistics-page canvas[role="img"][aria-label="採用率上位パーツ"]';
  // 要素の有無だけでなく、遅延読込後に採用率のオレンジ色の棒が実際に描かれたことを確認。
  const chartDrawn = () => evaluate(`(() => {
    const canvas = document.querySelector(${JSON.stringify(chartSelector)});
    if (!canvas?.width || !canvas.height) return false;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) return false;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 255 && pixels[i + 1] === 157 && pixels[i + 2] === 0 && pixels[i + 3] === 255) return true;
    }
    return false;
  })()`);
  assert.ok(await until(chartDrawn, 6000), "The named monthly adoption chart must paint its bar.");
  assert.ok(await evaluate(`(() => {
    const tabs = Array.from(document.querySelectorAll(".statistics-scope-tabs button"));
    const monthly = tabs.find(button => button.textContent.trim() === "月別");
    const cumulative = tabs.find(button => button.textContent.trim() === "累計");
    cumulative?.focus();
    return monthly?.getAttribute("aria-pressed") === "true" && !!cumulative && document.activeElement === cumulative;
  })()`), "Monthly must be selected and the cumulative scope must accept keyboard focus.");
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
  await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  assert.ok(await until(() => evaluate(`document.querySelector(".statistics-summary-grid")
    ?.textContent?.includes(${JSON.stringify(cumulativeStatisticsLabel)})`), 4000),
  "Enter must update the displayed statistics scope.");
  assert.ok(await until(chartDrawn, 6000), "The cumulative adoption chart must paint its bar.");
  await verifyScatterKeyboard({ evaluate, send });
  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(() => evaluate(`document.querySelector("#ranking-title")
    && document.body.textContent.includes(${JSON.stringify(syntheticPlayer)}) && !document.querySelector(".statistics-page")`), 5000),
  "Navigating away must remove the statistics page and display the synthetic ranking.");
}

async function verifyRankingDetailRecovery({ evaluate, send }, { jsonRequests, failPlayersOnce }) {
  const readRanking = () => evaluate(`(() => {
    const row = document.querySelector(".ranking-table tbody tr");
    const cells = row && Array.from(row.cells, cell => cell.textContent.trim());
    return { cells, hasUnavailable: !!document.querySelector("#ranking-title")
      ?.closest("section")?.querySelector('[role="status"]')?.textContent.includes("前回比を取得できませんでした") };
  })()`);
  assert.deepEqual(await readRanking(), { cells: ["1", syntheticPlayer, "1500", "未取得"], hasUnavailable: true },
    "A failed tournament detail must not hide the known rank or rating.");
  assert.equal(jsonRequests.get(rankingDetailPath), 1, "The first tournament detail request must fail only once.");
  const refreshFromKeyboard = async () => {
    assert.ok(await evaluate(`(() => {
      const button = document.querySelector('button[aria-label="公開データを更新"]');
      button?.focus();
      return !!button && !button.disabled && document.activeElement === button;
    })()`), "Refreshing after an unavailable change must be keyboard-accessible.");
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
    await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  };
  await refreshFromKeyboard();
  assert.ok(await until(async () => {
    const ranking = await readRanking();
    return ranking.cells?.[3] === "↑ +20" && !ranking.hasUnavailable;
  }, 5000), "The next refresh must restore the published rating change and remove the unavailable message.");
  assert.deepEqual((await readRanking()).cells, ["1", syntheticPlayer, "1500", "↑ +20"],
    "Refreshing the rating change must preserve the rank and exact rating.");
  assert.equal(jsonRequests.get(rankingDetailPath), 2, "The next refresh must make one detail request.");

  // The history card must reuse the same recovered detail, even after the view has remounted.
  const afterRecovery = new Map(jsonRequests);
  const timeOrigin = await evaluate("performance.timeOrigin");
  const openHistoryDetail = async (expectedRequests) => {
    await evaluate('location.hash = "#tournament-history"');
    assert.ok(await until(() => evaluate('!!document.querySelector(".tournament-card summary") && location.hash === "#tournament-history"'), 5000),
      "Tournament history must render the fixture card.");
    assert.ok(await evaluate(`(() => {
      const summary = document.querySelector(".tournament-card summary");
      if (!summary || summary.parentElement.open) return false;
      summary.click();
      return true;
    })()`), "The history card must open from its summary.");
    assert.ok(await until(() => evaluate(`(() => {
      const cells = document.querySelector(".rating-change-details[open] .rating-change-table tbody tr")?.cells;
      return cells?.[0].textContent.trim() === ${JSON.stringify(syntheticPlayer)}
        && cells?.[1].textContent.trim() === "1500" && cells?.[2].textContent.trim() === "+20";
    })()`), 5000), "The history must show the recovered detail, not just the tournament list.");
    await waitForBrowserPaint(evaluate);
    assert.deepEqual(jsonRequests, expectedRequests, "Opening history must not re-fetch the recovered ranking detail.");
  };

  await openHistoryDetail(afterRecovery);
  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(() => rankingHasPlayer(evaluate, syntheticPlayer), 5000), "The ranking must reappear.");
  failPlayersOnce();
  await refreshFromKeyboard();
  assert.ok(await until(() => evaluate('document.querySelector(".global-error[role=alert]")?.textContent.includes("503")'), 4000),
    "Failure of a required public JSON must be shown without removing the current ranking.");
  assert.deepEqual((await readRanking()).cells, ["1", syntheticPlayer, "1500", "↑ +20"]);
  const afterFailure = new Map(afterRecovery);
  for (const path of Object.keys(fixtures)) afterFailure.set(path, (afterFailure.get(path) ?? 0) + 1);
  assert.ok(await until(() => Object.keys(fixtures).every(path => jsonRequests.get(path) === afterFailure.get(path)), 4000),
    "The unsuccessful refresh must complete the ordinary public JSON requests.");
  await openHistoryDetail(afterFailure);
  assert.equal(await evaluate("performance.timeOrigin"), timeOrigin, "The view switch must not reload the document.");
}

// 未ログインのまま WorkspaceShell の見出しだけを合成し、配信CSSで通常・端末復元ありの両方を測る。
async function verifyWorkspaceHeaderLayouts({ evaluate, send }) {
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  for (const width of [mobileViewport.width, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { ...mobileViewport, width, deviceScaleFactor: 1, mobile: true });
    assert.ok(await until(() => evaluate(`document.documentElement.clientWidth === ${width}`), 4000),
      `Workspace header fixture must resize to ${width}px.`);
    const layouts = await evaluate(`(() => {
      const shell = document.createElement("div");
      shell.className = "workspace-shell";
      shell.innerHTML = '<header class="workspace-header"><div><span class="workspace-mark">W</span><strong></strong></div>' +
        '<div class="header-actions"><button type="button">クラウドから端末復元</button>' +
        '<button type="button">再読み込み</button><button type="button">ログアウト</button></div></header>';
      shell.querySelector("strong").textContent = ${JSON.stringify("BEYRate Workspace " + version)};
      document.body.prepend(shell);
      try {
        const header = shell.querySelector("header");
        const [restore, reload, logout] = header.querySelectorAll("button");
        return [true, false].map(withRestore => {
          if (!withRestore) restore.remove();
          const controls = [header.firstElementChild, ...header.querySelectorAll("button")];
          const boxes = controls.map(control => control.getBoundingClientRect());
          const visible = boxes.every(box => box.width > 0 && box.height > 0 && box.left >= -1 &&
            box.right <= document.documentElement.clientWidth + 1 && box.top >= -1 && box.bottom <= window.innerHeight + 1);
          const separated = boxes.every((box, i) => boxes.slice(i + 1).every(other =>
            box.right <= other.left + 1 || other.right <= box.left + 1 ||
            box.bottom <= other.top + 1 || other.bottom <= box.top + 1));
          logout.focus({ preventScroll: true });
          const canFocusLogout = document.activeElement === logout && logout.textContent === "ログアウト";
          reload.focus({ preventScroll: true });
          return { withRestore, visible, separated, overflow: header.scrollWidth - header.clientWidth,
            focusable: canFocusLogout && document.activeElement === reload && reload.textContent === "再読み込み" };
        });
      } finally {
        shell.remove();
      }
    })()`);
    for (const layout of layouts) {
      const context = `Workspace header at ${width}px (restore=${layout.withRestore})`;
      assert.ok(layout.visible && layout.separated && layout.focusable && layout.overflow <= 1,
        `${context}: 再読み込み and ログアウト must be focusable and controls must fit without overlap: ${JSON.stringify(layout)}`);
    }
  }
}

async function verifyWorkspaceFormLabelLayouts({ evaluate }) {
  const layouts = await evaluate(`(() => {
    const makeLabel = (className, type) => {
      const label = document.createElement("label");
      label.className = className;
      const field = document.createElement("input");
      field.type = type;
      label.append(field, " Fixture");
      return label;
    };
    const editor = document.createElement("section");
    editor.className = "editor-card";
    const labels = [
      makeLabel("", "text"),
      makeLabel("check-field", "checkbox"),
      makeLabel("participant-option", "checkbox"),
      makeLabel("tournament-setting-option", "checkbox"),
      makeLabel("inline-check", "checkbox"),
    ];
    const table = document.createElement("table");
    table.className = "parts-table";
    table.insertRow().insertCell().append(labels[4]);
    editor.append(...labels.slice(0, 4), table);
    document.body.append(editor);
    try {
      return labels.map(label => [getComputedStyle(label).display,
        label.firstElementChild.type === "checkbox" ? getComputedStyle(label.firstElementChild).width : null]);
    } finally {
      editor.remove();
    }
  })()`);
  assert.deepEqual(layouts, [
    ["grid", null],
    ["flex", "18px"],
    ["flex", "18px"],
    ["flex", "18px"],
    ["inline-flex", "18px"],
  ], "Ordinary editor labels must stay stacked, and checkbox labels must stay horizontal.");
}

async function verifyWorkspaceBeyCardStyles({ evaluate }) {
  const styles = await evaluate(`(() => {
    const sample = document.createElement("div");
    sample.className = "bey-layout";
    sample.innerHTML = '<div class="bey-card-grid"><article class="bey-card">' +
      '<div class="bey-parts"><button type="button" class="part-chip">Fixture</button></div>' +
      '<div class="part-picker"><input type="text"></div></article></div>';
    document.body.append(sample);
    try {
      const grid = getComputedStyle(sample.querySelector(".bey-card-grid"));
      const card = getComputedStyle(sample.querySelector(".bey-card"));
      const parts = getComputedStyle(sample.querySelector(".bey-parts"));
      const chip = getComputedStyle(sample.querySelector(".part-chip"));
      const input = getComputedStyle(sample.querySelector(".part-picker input"));
      return [
        getComputedStyle(sample).gap, grid.gap,
        card.gap, card.padding, card.borderRadius, card.backgroundColor,
        parts.minHeight, chip.padding, chip.borderRadius, chip.backgroundColor, input.backgroundColor,
      ];
    } finally {
      sample.remove();
    }
  })()`);
  assert.deepEqual(styles, [
    "22px", "14px", "14px", "16px", "14px", "rgb(15, 19, 25)",
    "112px", "7px 10px 7px 12px", "10px", "rgb(23, 29, 37)", "rgb(12, 16, 21)",
  ], "Bey card styles must preserve their final theme at desktop and mobile widths.");
}

async function verifyWorkspaceRosterPadding({ evaluate, send }) {
  await evaluate(`(() => {
    const sample = document.createElement("table");
    sample.id = "ci-roster-padding";
    sample.className = "participant-roster-table";
    const row = sample.insertRow();
    row.insertCell().textContent = "Fixture";
    row.insertCell().className = "participant-roster-table__blader-id";
    document.body.append(sample);
  })()`);
  const readPadding = () => evaluate(`Array.from(document.querySelectorAll("#ci-roster-padding td"), cell => {
    const style = getComputedStyle(cell);
    return [parseFloat(style.paddingTop), parseFloat(style.paddingLeft)];
  })`);
  try {
    assert.deepEqual(await readPadding(), [[4, 5], [3, 3]], "The blader ID cell keeps its compact screen padding.");
    await send("Emulation.setEmulatedMedia", { media: "print" });
    await evaluate('document.body.classList.add("print-participant-roster")');
    const [normal, compact] = await readPadding();
    const millimetresAt96Dpi = 96 / 25.4;
    for (const [actual, declared] of [[normal[0], 0.8], [normal[1], 1], [compact[0], 0.7], [compact[1], 0.7]]) {
      assert.ok(Math.abs(actual - declared * millimetresAt96Dpi) < 0.02, "The print roster must keep its original cell padding.");
    }
  } finally {
    await send("Emulation.setEmulatedMedia", { media: "" });
    await evaluate(`(() => {
      document.body.classList.remove("print-participant-roster");
      document.querySelector("#ci-roster-padding")?.remove();
    })()`);
  }
}

async function verifyWorkspaceLeaguePadding({ evaluate, send }) {
  await evaluate(`(() => {
    const table = document.createElement("table");
    table.id = "ci-league-padding";
    table.className = "league-sheet__table";
    const row = table.insertRow();
    row.insertCell().className = "league-sheet__match-cell";
    row.insertCell().className = "league-sheet__match-cell league-sheet__match-cell--disabled";
    row.insertCell().textContent = "Fixture";
    document.body.append(table);
  })()`);
  const readPadding = () => evaluate(`Array.from(document.querySelectorAll("#ci-league-padding td"), cell => {
    const style = getComputedStyle(cell);
    return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
  })`);
  const zero = [0, 0, 0, 0];
  try {
    assert.deepEqual(await readPadding(), [zero, zero, [4, 4, 4, 4]], "Only match cells use zero padding on screen.");
    await send("Emulation.setEmulatedMedia", { media: "print" });
    await evaluate('document.body.classList.add("print-blank-league-template")');
    const [match, disabled, normal] = await readPadding();
    assert.deepEqual([match, disabled], [zero, zero], "Both match cell variants keep zero print padding.");
    assert.ok(normal.every(value => Math.abs(value - 0.7 * 96 / 25.4) < 0.02), "Ordinary cells retain their 0.7 mm print padding.");
  } finally {
    await send("Emulation.setEmulatedMedia", { media: "" });
    await evaluate(`(() => {
      document.body.classList.remove("print-blank-league-template");
      document.querySelector("#ci-league-padding")?.remove();
    })()`);
  }
}

async function verifyReducedMotionOverrides({ evaluate, send }) {
  await evaluate(`(() => {
    const probe = document.createElement("span");
    probe.id = "ci-motion-probe";
    const motion = "scroll-behavior: smooth; transition-duration: 0.5s; animation-duration: 3s; animation-iteration-count: 6;";
    probe.style.cssText = motion;
    const style = document.createElement("style");
    style.id = "ci-motion-style";
    style.textContent = '#ci-motion-probe::before, #ci-motion-probe::after { content: ""; ' + motion + '}';
    document.head.append(style);
    document.body.append(probe);
  })()`);
  const read = () => evaluate(`[null, "::before", "::after"].map(pseudo => {
    const style = getComputedStyle(document.getElementById("ci-motion-probe"), pseudo);
    return [style.scrollBehavior, parseFloat(style.transitionDuration), parseFloat(style.animationDuration),
      Number(style.animationIterationCount)];
  })`);
  const motion = value => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
  try {
    await motion("no-preference");
    assert.deepEqual(await read(), Array.from({ length: 3 }, () => ["smooth", 0.5, 3, 6]));
    await motion("reduce");
    assert.deepEqual(await read(), Array.from({ length: 3 }, () => ["auto", 0.000001, 0.000001, 1]),
      "Reduced motion must override inline and component styles, including pseudo-elements.");
  } finally {
    await motion("reduce");
    await evaluate(`document.getElementById("ci-motion-probe")?.remove();
      document.getElementById("ci-motion-style")?.remove();`);
  }
}

async function verifyHomePreviewColors({ evaluate }) {
  const colors = await evaluate(`(() => {
    const disabled = document.querySelector(".home-round-robin-preview td.home-round-robin-preview__disabled");
    const normal = document.querySelector(".home-round-robin-preview td:not(.home-round-robin-preview__disabled)");
    return [
      disabled ? getComputedStyle(disabled).backgroundColor : null,
      normal ? getComputedStyle(normal).backgroundColor : null,
    ];
  })()`);
  assert.deepEqual(colors, ["rgb(23, 23, 23)", "rgb(11, 11, 11)"], "Round-robin sample must distinguish disabled and normal cells.");
  const surfaces = await evaluate(`[".home-feature-card--ranking", ".home-feature-statistics-grid > section"].map(selector => {
    const surface = document.querySelector(selector);
    return surface ? getComputedStyle(surface).backgroundColor : null;
  })`);
  assert.deepEqual(surfaces, ["rgb(16, 16, 16)", "rgb(10, 10, 10)"], "Home preview cards and statistics tiles must retain their original backgrounds.");
}

async function verifyHomeNewsHistory({ evaluate, send }, jsonRequests) {
  assert.equal(await evaluate("document.documentElement.clientWidth"), mobileViewport.width);
  for (const path of Object.keys(fixtures)) {
    assert.equal(jsonRequests.get(path), 1, `Home must read ${path} once on first load.`);
  }
  const initialRequests = new Map(jsonRequests);
  const timeOrigin = await evaluate("performance.timeOrigin");
  const readNotices = () => evaluate(`({
    hash: location.hash,
    heading: document.querySelector("main h1")?.id,
    titles: Array.from(document.querySelectorAll("main .news-item strong"), node => node.textContent.trim()),
  })`);
  const home = { hash: "", heading: "home-title", titles: noticeTitles.slice(0, 5) };
  const news = { hash: "#news", heading: "news-page-title", titles: noticeTitles };
  const waitForPage = async (expected, message) => {
    assert.ok(await until(async () => {
      const actual = await readNotices();
      return actual.hash === expected.hash && actual.heading === expected.heading;
    }, 5000), message);
    assert.deepEqual(await readNotices(), expected);
    assert.equal(await evaluate("performance.timeOrigin"), timeOrigin, "Page moves must not reload the document.");
    assert.deepEqual(jsonRequests, initialRequests, "Changing the news view must not request extra public JSON.");
  };
  await waitForPage(home, "Home must render the five latest notices.");
  const canIdentifyHistoryEntry = await evaluate('typeof window.navigation?.currentEntry?.key === "string"');

  assert.ok(await evaluate(`(() => {
    const button = document.querySelector(".home-more-button");
    button?.focus();
    return !!button && button === document.activeElement;
  })()`), "The more news button must be keyboard-focusable.");
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
  await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  await waitForPage(news, "Enter must show all six notices.");

  await evaluate("history.back()");
  await waitForPage(home, "Browser Back must restore the home preview.");
  if (canIdentifyHistoryEntry) {
    assert.ok(await until(() => evaluate('document.activeElement === document.querySelector(".home-more-button")'), 3000),
      "Browser Back must restore focus to the home button that opened the news list.");
  }
  await evaluate("history.forward()");
  await waitForPage(news, "Browser Forward must restore the news list.");
}

const deferredPublicRoutes = [
  ["league-guide", "league-guide-title", null],
  ["terms", "legal-page-title", "利用規約"],
  ["privacy", "legal-page-title", "プライバシーポリシー"],
  ["about", "legal-page-title", "このサイトについて"],
  ["contact", "legal-page-title", "お問い合わせ"],
];

function waitForBrowserPaint(evaluate) {
  return evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))", true);
}

function rankingHasPlayer(evaluate, playerName) {
  return evaluate(`location.hash === "#ranking" &&
    document.querySelector(".ranking-table tbody")?.textContent.includes(${JSON.stringify(playerName)})`);
}

async function verifyDirectNewsRequests({ evaluate }, jsonRequests) {
  const noticePath = "/data/notices.json";
  const isNews = () => evaluate(`location.hash === "#news" &&
    document.querySelector(".news-list--all")?.textContent.includes(${JSON.stringify(noticeTitles[0])}) &&
    document.querySelector(".news-list--all")?.textContent.includes(${JSON.stringify(noticeTitles.at(-1))})`);

  assert.ok(await isNews(), "A direct news navigation must show all six fixture notices.");
  await waitForBrowserPaint(evaluate);
  assert.deepEqual(jsonRequests, new Map([[noticePath, 1]]), "The initial news page must read notices only.");
  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(() => rankingHasPlayer(evaluate, syntheticPlayer), 6000), "Ranking must load after the news list.");
  await waitForBrowserPaint(evaluate);
  const expected = new Map(Object.keys(fixtures).map(path => [path, path === noticePath ? 2 : 1]));
  assert.deepEqual(jsonRequests, expected, "A completed notices-only read must not replace the full ranking snapshot.");
  await evaluate("history.back()");
  assert.ok(await until(isNews, 5000), "Back must restore the news list.");
  await waitForBrowserPaint(evaluate);
  assert.deepEqual(jsonRequests, expected, "Back to news must not start another read.");
}

async function verifyToolsRosterRequests({ evaluate }, jsonRequests) {
  const rosterPath = "/data/players.json";
  const timeOrigin = await evaluate("performance.timeOrigin");
  await waitForBrowserPaint(evaluate);
  assert.ok(await evaluate('!!document.querySelector("#team-builder-title") && !!document.querySelector("#round-robin-tool-title")'),
    "Both public tools must render with a loaded roster.");
  assert.deepEqual(jsonRequests, new Map([[rosterPath, 1]]), "A cold tools navigation must request the roster only.");
  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(() => rankingHasPlayer(evaluate, syntheticPlayer), 6000), "Ranking must load after the public tools.");
  await waitForBrowserPaint(evaluate);
  const expected = new Map(Object.keys(fixtures).map(path => [path, path === rosterPath ? 2 : 1]));
  assert.deepEqual(jsonRequests, expected, "A completed roster-only read must not replace the complete ranking snapshot.");
  await evaluate("history.back()");
  assert.ok(await until(() => evaluate('location.hash === "#tools" && !!document.querySelector("#team-builder-title")'), 5000),
    "Back must restore the public tools.");
  await waitForBrowserPaint(evaluate);
  assert.equal(await evaluate("performance.timeOrigin"), timeOrigin, "Back must not reload the app.");
  assert.deepEqual(jsonRequests, expected, "Back to the tools must not fetch the roster again.");
}

async function verifyDeferredPublicData({ evaluate }, jsonRequests, { route, headingId, headingText }) {
  const before = new Map(jsonRequests);
  const isStaticPage = () => evaluate(`(() => {
    const heading = document.getElementById(${JSON.stringify(headingId)});
    const title = ${JSON.stringify(headingText)};
    return location.hash === ${JSON.stringify("#" + route)} && !!heading &&
      (title === null || heading.textContent.trim() === title);
  })()`);
  const hasRanking = () => rankingHasPlayer(evaluate, syntheticPlayer);
  const timeOrigin = await evaluate("performance.timeOrigin");

  await waitForBrowserPaint(evaluate);
  assert.ok(await isStaticPage(), `Expected the static page #${route}.`);
  assert.deepEqual(before, new Map(), `#${route} must not start a public JSON request before render.`);
  assert.deepEqual(jsonRequests, before, `#${route} must not load public JSON after render.`);

  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(hasRanking, 6000), `The ranking must load after #${route}.`);
  const expected = new Map(Object.keys(fixtures).map(path => [path, 1]));
  assert.deepEqual(jsonRequests, expected, `Moving from #${route} to the ranking must request each public JSON once.`);

  await evaluate("history.back()");
  assert.ok(await until(isStaticPage, 5000), `Back must restore #${route}.`);
  await waitForBrowserPaint(evaluate);
  assert.deepEqual(jsonRequests, expected, `Back to #${route} must not request public JSON.`);

  await evaluate("history.forward()");
  assert.ok(await until(hasRanking, 5000), `Forward must restore the ranking after #${route}.`);
  await waitForBrowserPaint(evaluate);
  assert.equal(await evaluate("performance.timeOrigin"), timeOrigin, "History must not reload the document.");
  assert.deepEqual(jsonRequests, expected, `Forward after #${route} must reuse the loaded public JSON.`);
}

async function verifyGuestPersonalResults(browser, jsonRequests) {
  const { evaluate } = browser;
  await verifyMobileViewport(browser);
  for (const [buttonText, fieldId, heading] of [
    ["パスワード未設定の方はこちら", "initial-login-id", "初回パスワード設定"],
    ["通常ログインへ戻る", "login-id", "ログイン"],
  ]) {
    assert.ok(await evaluate(`(() => {
      const button = [...document.querySelectorAll('main form button[type="button"]')]
        .find(item => item.textContent.trim() === ${JSON.stringify(buttonText)});
      if (!button || button.disabled) return false;
      button.click();
      return true;
    })()`), `Missing guest form switch: ${buttonText}`);
    assert.ok(await until(() => evaluate(`!!document.getElementById(${JSON.stringify(fieldId)}) &&
      document.getElementById("personal-title")?.textContent.trim() === ${JSON.stringify(heading)}`), 5000),
    `The guest form must switch to ${heading}.`);
    await waitForBrowserPaint(evaluate);
    assert.equal(jsonRequests.size, 0, "Switching guest login forms must not read public JSON.");
  }
  await verifyDeferredPublicData(browser, jsonRequests,
    { route: "personal-results", headingId: "personal-title", headingText: "ログイン" });
}

async function verifyCachedPublicData({ evaluate, send }, site) {
  const heading = 'location.hash === "#contact" && document.getElementById("legal-page-title")?.textContent.trim() === "お問い合わせ"';
  const openFreshDocument = async label => {
    const previousDocument = await evaluate("performance.timeOrigin");
    await send("Page.navigate", { url: `${site.origin}/?cache-check=${label}#contact` });
    assert.ok(await until(() => evaluate(`performance.timeOrigin !== ${previousDocument} && (${heading})`), 6000),
      `The ${label} test must mount a new document on the static contact page.`);
    await waitForBrowserPaint(evaluate);
  };
  const firstRequests = new Map(Object.keys(fixtures).map(path => [path, 1]));
  assert.deepEqual(site.jsonRequests, firstRequests, "The first ranking must populate the fixture cache once.");
  const newPlayerName = "CI合成選手キャッシュ更新";
  site.setPublicPlayerName(newPlayerName);

  await openFreshDocument("fresh");
  assert.deepEqual(site.jsonRequests, firstRequests, "Opening a static page must not read public JSON with a fresh cache.");
  await evaluate('location.hash = "#ranking"');
  assert.ok(await until(() => rankingHasPlayer(evaluate, syntheticPlayer), 5000),
    "A new document must display the persisted ranking while its cache is fresh.");
  await waitForBrowserPaint(evaluate);
  assert.deepEqual(site.jsonRequests, firstRequests, "A fresh persisted cache must not require additional public JSON.");

  await openFreshDocument("idle");
  try {
    await evaluate(`(() => {
      const realNow = Date.now;
      window.restoreFixtureClock = () => { Date.now = realNow; delete window.restoreFixtureClock; };
      // Advance beyond the default 10-minute TTL after the static page has mounted.
      Date.now = () => realNow() + 11 * 60 * 1000;
      return true;
    })()`);
    await waitForBrowserPaint(evaluate);
    assert.deepEqual(site.jsonRequests, firstRequests, "Expiry alone on the static page must not fetch public JSON.");
    await evaluate('location.hash = "#ranking"');
    assert.ok(await until(() => rankingHasPlayer(evaluate, newPlayerName), 6000),
      "Opening the ranking after expiry on a static page must display the refreshed data.");
    await waitForBrowserPaint(evaluate);
    const refreshedRequests = new Map(Object.keys(fixtures).map(path => [path, 2]));
    assert.deepEqual(site.jsonRequests, refreshedRequests, "The expired cache must cause one new request per public JSON.");
  } finally {
    await evaluate("window.restoreFixtureClock?.()");
  }
}

async function verifyTeamBuilderKeyboard({ evaluate, send }) {
  await verifyMobileViewport({ evaluate });
  async function activateTeamButton(label) {
    const focused = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll(".team-builder button")];
      const button = buttons.find(element => element.textContent.trim() === ${JSON.stringify(label)});
      button?.focus();
      return document.activeElement === button && !button?.disabled;
    })()`);
    assert.equal(focused, true, `Team builder button must be keyboard-focusable: ${label}`);
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
    await send("Input.dispatchKeyEvent", { ...key, type: "keyDown", text: "\r", unmodifiedText: "\r" });
    await send("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  }

  assert.ok(await until(() => evaluate('document.querySelectorAll(".team-builder__players input[type=checkbox]").length === 2'), 3000),
    "Team builder must render two synthetic players.");
  await activateTeamButton("表示中を全選択");
  assert.ok(await until(() => evaluate('document.querySelectorAll(".team-builder__players input:checked").length === 2'), 3000),
    "Enter must select both players.");
  await activateTeamButton("ランダムにチーム分け");
  assert.ok(await until(() => evaluate('document.querySelector(".team-builder [role=status]")?.textContent.includes("第1回を記録しました")'), 3000),
    "Team generation must announce its result.");
  const readTeams = () => evaluate(`[...document.querySelectorAll(".team-builder__team")].map(
    team => [...team.querySelectorAll("li")].map(player => player.textContent.trim())
  )`);
  const originalTeams = await readTeams();
  assert.deepEqual(originalTeams.map(team => team.length), [1, 1],
    "The first result must place one synthetic player on each team.");

  async function reopen(label) {
    const before = await evaluate("performance.timeOrigin");
    const url = new URL(await evaluate("location.href"));
    url.searchParams.set("team-history", label);
    await waitForBrowserPaint(evaluate);
    await send("Page.navigate", { url: url.href });
    assert.ok(await until(() => evaluate(
      `performance.timeOrigin !== ${before} && location.href === ${JSON.stringify(url.href)}
        && !!document.querySelector("#team-builder-title")`,
    ), 6000), "The team history check must use a fresh document on the same test origin.");
  }

  await reopen("saved");
  assert.ok(await until(() => evaluate('document.querySelector(".team-builder__result-header h3")?.textContent.includes("第1回")'), 3000),
    "The first result must be restored after reopening the page.");
  assert.deepEqual(await readTeams(), originalTeams, "Reopening must restore the same team assignments.");
  await activateTeamButton("本日のチーム分け履歴（1回）");
  assert.ok(await until(() => evaluate('document.querySelectorAll(".team-builder__history-panel li").length === 1'), 3000),
    "The restored history must contain exactly one round.");
  await activateTeamButton("直前の結果を取り消す");
  assert.ok(await until(() => evaluate('document.querySelector(".team-builder [role=status]")?.textContent.includes("取り消しました")'), 3000),
    "Undo must announce its result.");
  await reopen("undone");
  assert.ok(await until(() => evaluate('document.querySelectorAll(".team-builder__players input[type=checkbox]").length === 2'), 3000),
    "The synthetic roster must load after reopening the page.");
  assert.equal(await evaluate('!!document.querySelector(".team-builder__output, .team-builder__history")'), false,
    "An undone team assignment must not reappear after reopening.");
  await activateTeamButton("表示中を全選択");
  await activateTeamButton("ランダムにチーム分け");
  assert.ok(await until(() => evaluate('document.querySelector(".team-builder [role=status]")?.textContent.includes("第1回を記録しました")'), 3000),
    "Generating after undo and reopening must start again at the first round.");
}

async function verifyGuestLeaguePadding({ evaluate, send }) {
  const readPadding = () => evaluate(`(() => {
    const match = ".guest-league-sheet__match-cell";
    const disabled = ".guest-league-sheet__match-cell--disabled";
    return [match + ":not(" + disabled + ")", disabled, ".guest-league-sheet__summary-cell"].map(selector => {
      const cell = document.querySelector(selector);
      if (!cell) return null;
      const style = getComputedStyle(cell);
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat);
    });
  })()`);
  const zero = [0, 0, 0, 0];
  for (const count of [4, 11, 12]) {
    assert.ok(await evaluate(`(() => {
      const field = document.querySelector('.guest-tool-form select:has(option[value="12"])');
      if (!field) return false;
      field.value = "${count}";
      field.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`), "The public blank league tool must expose its participant selector.");
    assert.ok(await until(() => evaluate(`document.querySelector(".guest-league-sheet")?.dataset.playerCount === "${count}"`), 3000),
      `The public preview must render ${count} participants.`);
    assert.deepEqual(await readPadding(), [zero, zero, [4, 4, 4, 4]], `${count}-player screen cell padding changed.`);
    try {
      assert.deepEqual(await evaluate(`(() => {
        const print = window.print;
        let invoked = false;
        window.print = () => { invoked = true; };
        try {
          document.querySelector(".guest-tool-actions button")?.click();
          return [invoked, document.body.classList.contains("print-guest-league-tool")];
        } finally {
          window.print = print;
        }
      })()`), [true, true], "The public print button must activate its own print layout.");
      await send("Emulation.setEmulatedMedia", { media: "print" });
      const [match, disabled, normal] = await readPadding();
      assert.deepEqual([match, disabled], [zero, zero], `${count}-player match cells must keep zero print padding.`);
      assert.ok(normal.every(value => Math.abs(value - 0.7 * 96 / 25.4) < 0.02), "Public summary cells must keep 0.7 mm of print padding.");
      const summaryFontSizes = await evaluate(`[...document.querySelectorAll(".guest-league-sheet__summary-heading")]
        .map(heading => parseFloat(getComputedStyle(heading).fontSize))`);
      assert.ok(summaryFontSizes.length > 0 && summaryFontSizes.every(size => Math.abs(size - 6.3 * 96 / 72) < 0.02),
        `${count}-player printed summary labels must keep the 6.3pt font size.`);
    } finally {
      await send("Emulation.setEmulatedMedia", { media: "" });
      await evaluate('window.dispatchEvent(new Event("afterprint"))');
    }
    assert.equal(await evaluate('document.body.classList.contains("print-guest-league-tool")'), false, "The public tool must leave print mode after printing.");
  }
}

async function verifyTournamentCardLayout({ evaluate, send }) {
  for (const width of [1251, 768, 390, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    const cards = await evaluate(`[...document.querySelectorAll(".tournament-card__header")].map(header => {
      const title = header.querySelector("h2");
      const date = header.querySelector(".tournament-date").getBoundingClientRect();
      const badge = header.querySelector(".tournament-mark").getBoundingClientRect();
      const box = title.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(title);
      const lines = [...range.getClientRects()];
      const style = getComputedStyle(header);
      const inner = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return {
        name: title.textContent, availableWidth: inner, titleWidth: box.width,
        titleBelowMeta: box.top >= Math.max(date.bottom, badge.bottom) - 1,
        contained: lines.every(line => line.left >= box.left - 1 && line.right <= box.right + 1),
        lineCount: new Set(lines.map(line => line.top)).size,
      };
    })`);
    assert.equal(cards.length, tournamentCardTitles.length);
    for (const card of cards) {
      assert.ok(Math.abs(card.availableWidth - card.titleWidth) <= 1, `Title must use full card width at ${width}px: ${card.name}`);
      assert.ok(card.titleBelowMeta && card.contained, `Title must not overlap meta or overflow at ${width}px: ${card.name}`);
      if (card.name === tournamentCardTitles[2]) {
        assert.ok(card.lineCount > 1, "Long titles must wrap instead of clipping.");
      } else if (width === 1251 || width === 390) {
        assert.equal(card.lineCount, 1, `Short titles should stay on one line at ${width}px: ${card.name}`);
      }
    }
  }
}

const sites = [];
try {
  const tournamentCardSite = await startSite("public", { tournamentCards: true });
  sites.push(tournamentCardSite.server);
  await readBrowserDom(tournamentCardSite.origin + "/#tournament-history", tournamentCardTitles[0], {
    verify: verifyTournamentCardLayout,
  });
  console.log("Tournament cards: full-width titles, four viewport sizes, short and long titles.");
  const publicSite = await startSite("public");
  sites.push(publicSite.server);
  await readBrowserDom(publicSite.origin + "/", noticeTitles[0], {
    viewport: mobileViewport,
    reducedMotion: true,
    verify: async (browser) => {
      await verifyHomePreviewColors(browser);
      await verifyReducedMotionOverrides(browser);
      await verifyHomeNewsHistory(browser, publicSite.jsonRequests);
    },
  });
  for (const [route, headingId, headingText] of deferredPublicRoutes) {
    const staticSite = await startSite("public");
    sites.push(staticSite.server);
    await readBrowserDom(staticSite.origin + "/#" + route, `id="${headingId}"`, {
      viewport: mobileViewport,
      verify: (browser) => verifyDeferredPublicData(browser, staticSite.jsonRequests, { route, headingId, headingText }),
    });
  }
  console.log("Static public pages: 0 initial JSON requests across five routes; first ranking 6, Back/Forward 0 additional each.");
  const guestBattleSite = await startSite("public");
  sites.push(guestBattleSite.server);
  await readBrowserDom(guestBattleSite.origin + "/#battle-analysis", "ログインへ", {
    viewport: mobileViewport,
    verify: (browser) => verifyDeferredPublicData(browser, guestBattleSite.jsonRequests,
      { route: "battle-analysis", headingId: "guest-battle-title", headingText: "詳細対戦分析" }),
  });
  console.log("Guest battle analysis: no public JSON before use; first ranking reads 6 exactly once.");
  const guestPersonalSite = await startSite("public");
  sites.push(guestPersonalSite.server);
  await readBrowserDom(guestPersonalSite.origin + "/#personal-results", 'id="login-id"', {
    viewport: mobileViewport,
    verify: browser => verifyGuestPersonalResults(browser, guestPersonalSite.jsonRequests),
  });
  console.log("Guest personal results: login form switches 0 public JSON, first ranking 6, Back/Forward 0 additional.");
  const directNewsSite = await startSite("public");
  sites.push(directNewsSite.server);
  await readBrowserDom(directNewsSite.origin + "/#news", noticeTitles[0], {
    viewport: mobileViewport, verify: browser => verifyDirectNewsRequests(browser, directNewsSite.jsonRequests),
  });
  console.log("Direct news: 1 notices request on a cold start, 6 for the first full ranking snapshot, Back adds 0.");
  const cachedPublicSite = await startSite("public");
  sites.push(cachedPublicSite.server);
  await readBrowserDom(cachedPublicSite.origin + "/#ranking", syntheticPlayer, {
    viewport: mobileViewport,
    verify: browser => verifyCachedPublicData(browser, cachedPublicSite),
  });
  console.log("Public cache: 6 initial JSON requests, 0 while fresh, 0 at idle expiry, 6 on first use after expiry.");
  const ranking = await readBrowserDom(publicSite.origin + "/#ranking", syntheticPlayer, { verify: verifyMenuKeyboard });
  assert.ok(ranking.includes('id="ranking-title"'), "The production build must render the ranking route.");
  assert.ok(ranking.includes(syntheticPlayer), "The ranking must render a player from the local fixture.");
  await readBrowserDom(publicSite.origin + "/#ranking", syntheticPlayer, {
    viewport: mobileViewport, verify: verifyMobileViewport,
  });
  await readBrowserDom(publicSite.origin + "/#ranking", syntheticPlayer, {
    viewport: { width: 320, height: 700 },
    verify: (browser) => verifyMobilePublicRefresh(browser, publicSite),
  });
  await readBrowserDom(publicSite.origin + "/#league-guide", 'id="league-guide-title"', {
    viewport: mobileViewport, verify: async (browser) => {
      await verifyLeagueGuideLayout(browser);
      await verifyLeagueGuideBracketKeyboard(browser);
    },
  });
  await readBrowserDom(publicSite.origin + "/#tools", 'id="team-builder-title"', {
    viewport: mobileViewport, verify: async (browser) => {
      await verifyTeamBuilderKeyboard(browser);
      await verifyGuestLeaguePadding(browser);
    },
  });
  // The keyboard check reopens the tool to test saved history and intentionally starts new documents.
  // Count cold requests on a separate origin/profile without those additional loads.
  const toolsSite = await startSite("public");
  sites.push(toolsSite.server);
  await readBrowserDom(toolsSite.origin + "/#tools", 'id="team-builder-title"', {
    viewport: mobileViewport, verify: browser => verifyToolsRosterRequests(browser, toolsSite.jsonRequests),
  });
  console.log("Public tools: 1 roster request on a cold start, 6 for the first complete ranking snapshot, Back adds 0.");
  publicSite.failStatisticsOnce();
  const beforeStatisticsPage = new Map(publicSite.jsonRequests);
  await readBrowserDom(publicSite.origin + "/#statistics", "公開統計を読み込めませんでした。", {
    viewport: mobileViewport,
    verify: async (browser) => {
      const { evaluate } = browser;
      assert.ok(await evaluate(`(() => {
        const button = Array.from(document.querySelectorAll("main button"))
          .find(candidate => candidate.textContent.trim() === "統計の読み込みを再試行");
        if (!button || document.querySelector(".statistics-empty-panel")) return false;
        button.click();
        return true;
      })()`), "A temporary statistics error must show a retry, not the unpublished state.");
      assert.ok(await until(() => evaluate(`document.querySelector(".statistics-summary-grid")?.textContent
        ?.includes(${JSON.stringify(monthlyStatisticsLabel)})`), 6000), "Retry must restore the synthetic statistics.");
      for (const path of Object.keys(fixtures)) {
        const expected = (beforeStatisticsPage.get(path) ?? 0) + (path === "/data/statistics.json" ? 2 : 0);
        assert.equal(publicSite.jsonRequests.get(path) ?? 0, expected, `Unexpected request count after a statistics-only retry: ${path}.`);
      }
      await verifySignedValueStyles(browser);
      await verifyPublicStatistics(browser);
    },
  });
  const rankingDetailSite = await startSite("public", { rankingDetailOutage: true });
  sites.push(rankingDetailSite.server);
  await readBrowserDom(rankingDetailSite.origin + "/#ranking", "最新大会の前回比を取得できませんでした。", {
    viewport: mobileViewport,
    verify: (browser) => verifyRankingDetailRecovery(browser, rankingDetailSite),
  });
  const workspace = await startSite("workspace");
  sites.push(workspace.server);
  const root = await readBrowserDom(workspace.origin + '/', 'class="not-found-shell"', {
    verify: (browser) => verifyWorkspaceCanvas(browser, ".not-found-shell"),
  });
  assert.ok(root.includes('class="not-found-shell"'), "The workspace root must be hidden.");
  await readBrowserDom(workspace.origin + workspaceStorageFixture, "Local draft storage fixture", {
    verify: (browser) => verifyWorkspaceStorage(browser, workspace.origin),
  });
  const signIn = await readBrowserDom(workspace.origin + entry, 'name="username"', {
    verify: async (browser) => {
      await verifyWorkspaceCanvas(browser, ".gate-shell");
      await verifyLoginKeyboard(browser);
      await verifyWorkspaceFormLabelLayouts(browser);
      await verifyWorkspaceBeyCardStyles(browser);
      await verifyWorkspaceRosterPadding(browser);
      await verifyWorkspaceLeaguePadding(browser);
    },
  });
  assert.ok(signIn.includes('name="username"'), "The configured workspace entry must render a signed-out login.");
  assert.ok(!signIn.includes('class="workspace-shell"'), "The editing shell must not appear while signed out.");
  await readBrowserDom(workspace.origin + entry, 'name="username"', {
    viewport: mobileViewport, verify: async (browser) => {
      await verifyMobileViewport(browser);
      await verifyWorkspaceFormLabelLayouts(browser);
      await verifyWorkspaceBeyCardStyles(browser);
      await verifyWorkspaceHeaderLayouts(browser);
    },
  });
  console.log("Browser smoke passed: ranking and login at mobile width, workspace root protection, editor checkbox layouts, labeled login fields, Tab order, mobile refresh and outage recovery, league guide scroll and responsive boundary, team builder keyboard controls, and mobile statistics retry/rendering/navigation, ranking detail recovery and reuse after a failed public refresh, and news browser history without extra public data requests.");
} finally {
  await Promise.all(sites.map(server => new Promise(resolveClose => server.close(resolveClose))));
}
