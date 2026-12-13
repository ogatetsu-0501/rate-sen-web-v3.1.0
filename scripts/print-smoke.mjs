import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { createServer } from "vite";

const run = promisify(execFile);
const [baseArg, artifactsArg] = process.argv.slice(2);
assert.ok(baseArg && artifactsArg, "Usage: node scripts/print-smoke.mjs <baseline workspace dist> <artifact directory>");
const candidateRoot = resolve(".");
const baselineRoot = resolve(baseArg, "../..");
const roots = { baseline: resolve(baseArg), candidate: join(candidateRoot, "dist/workspace") };
const output = resolve(artifactsArg);
const temp = await mkdtemp(join(tmpdir(), "beyrate-print-fixture-"));
const scenarios = [
  { slug: "4-players", participants: 4, leagues: 1, games: 3, pairs: 6 },
  { slug: "21-players", participants: 21, leagues: 3, games: 6, pairs: 21 },
];

async function styleLinks(root) {
  const html = await readFile(join(root, "index.html"), "utf8");
  const css = Array.from(html.matchAll(/<link[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+\.css)"[^>]*>/g), match => match[1]);
  assert.ok(css.length, "No compiled workspace CSS links");
  return css.map(path => {
    assert.match(path, /^\/?assets\/[a-zA-Z0-9_.-]+\.css$/);
    return '<link rel="stylesheet" href="' + pathToFileURL(join(root, path.replace(/^\//, ""))).href + '">';
  }).join("");
}

async function buildFixtureMarkup(sourceRoot, variant) {
  const require = createRequire(join(sourceRoot, "package.json"));
  const { createElement } = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const vite = await createServer({
    configFile: join(sourceRoot, "vite.workspace.config.ts"),
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  try {
    let renderPanel;
    if (variant === "baseline") {
      // The pinned baseline renders its printable section inside TournamentsView,
      // before BlankLeagueTemplatePanel was extracted. Keep those two wrappers
      // and use the baseline's actual LeagueSheet, not today's markup with old CSS.
      const { LeagueSheet } = await vite.ssrLoadModule("/src/features/export/LeagueSheet.tsx");
      renderPanel = sheets => createElement("section", { className: "blank-league-template" },
        createElement("div", { className: "league-sheets blank-league-template__sheets" },
          sheets.map(({ groupName, playerIds, matches }) =>
            createElement(LeagueSheet, { key: groupName, groupName, playerIds, matches }))));
    } else {
      const { BlankLeagueTemplatePanel } = await vite.ssrLoadModule("/src/features/tournaments/BlankLeagueTemplatePanel.tsx");
      renderPanel = sheets => createElement(BlankLeagueTemplatePanel, {
        blankLeagueTemplates: sheets, hasValidMatchCounts: true,
        createBlankLeagueSheets() {}, printBlankLeagueSheets() {},
      });
    }
    const { buildBlankLeagueTemplates } = await vite.ssrLoadModule("/src/features/tournaments/blankTournamentTemplate.ts");
    return scenarios.map(scenario => {
      const sheets = buildBlankLeagueTemplates(
        scenario.participants, scenario.leagues, scenario.games,
        { [scenario.participants / scenario.leagues]: scenario.games }, "standard",
      );
      assert.equal(sheets.length, scenario.leagues);
      for (const sheet of sheets) {
        assert.equal(sheet.playerIds.length, scenario.participants / scenario.leagues);
        const groupMatches = sheet.matches.filter(match => match["group-name"] === sheet.groupName);
        assert.equal(groupMatches.length, scenario.pairs);
        const uniquePairs = new Set(groupMatches.map(match => [
          match["player-1-management-id"], match["player-2-management-id"],
        ].sort().join(":")));
        assert.equal(uniquePairs.size, scenario.pairs);
      }
      const panel = renderToStaticMarkup(renderPanel(sheets));
      assert.equal([...panel.matchAll(/data-disabled-diagonal="true"/g)].length, scenario.participants);
      if (variant === "candidate") {
        assert.match(panel, /総当たり表を作成/);
        assert.match(panel, /A4横で空欄表を印刷/);
      }
      const pairMarker = /class="league-sheet__schedule-order"/g;
      let pairs = 0;
      // A global regex advances on each match; count without keeping the matched strings.
      while (pairMarker.test(panel)) pairs++;
      assert.equal(pairs, scenario.leagues * scenario.pairs);
      return { ...scenario, panel };
    });
  } finally {
    await vite.close();
  }
}

async function printOne(variant, links, scenario) {
  const stem = join(temp, variant + "-" + scenario.slug);
  const webPage = stem + ".html";
  const pdf = stem + ".pdf";
  const csp = "default-src 'none'; style-src file: 'unsafe-inline'; img-src file: data:; font-src file: data:;";
  const html = '<!doctype html><html lang="ja"><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">' + links +
    '<body class="print-blank-league-template"><div class="workspace-shell"><main class="workspace-main">' +
    '<section class="workspace-section"><p>CIWORKSPACECONTROL</p>' + scenario.panel +
    '</section></main></div></body></html>';
  await writeFile(webPage, html);
  await run(process.env.CHROME_BIN || "google-chrome", [
    "--headless", "--no-first-run", "--disable-background-networking", "--no-proxy-server",
    "--disable-gpu", "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND",
    "--user-data-dir=" + stem + "-profile", "--no-pdf-header-footer",
    "--print-to-pdf=" + pdf, pathToFileURL(webPage).href,
  ], { timeout: 35000 });
  const { stdout: info } = await run("pdfinfo", [pdf], { env: { ...process.env, LC_ALL: "C" } });
  assert.match(info, new RegExp("^Pages:\\s+" + scenario.leagues + "\\s*$", "m"), variant + " " + scenario.slug);
  assert.match(info, /^Page size:\s+84\d(?:\.\d+)? x 59\d(?:\.\d+)? pts \(A4\)/m, variant + " must be landscape A4");
  const { stdout: extracted } = await run("pdftotext", [pdf, "-"]);
  assert.ok(extracted.trim().length > 0, "Blank PDF produced");
  assert.doesNotMatch(extracted, /CIWORKSPACECONTROL|総当たり表を作成|A4横で空欄表を印刷/);
  await copyFile(pdf, join(output, variant + "-" + scenario.slug + ".pdf"));
  const pages = [];
  for (let i = 1; i <= scenario.leagues; i++) {
    const image = stem + "-page-" + i;
    await run("pdftoppm", ["-gray", "-r", "90", "-f", String(i), "-l", String(i), "-singlefile", pdf, image]);
    pages.push(await readFile(image + ".pgm"));
  }
  return pages;
}

try {
  await mkdir(output, { recursive: true });
  const baselineMarkup = await buildFixtureMarkup(baselineRoot, "baseline");
  const candidateMarkup = await buildFixtureMarkup(candidateRoot, "candidate");
  const [baselineCss, candidateCss] = await Promise.all([styleLinks(roots.baseline), styleLinks(roots.candidate)]);
  for (const [index, scenario] of candidateMarkup.entries()) {
    const baselineScenario = baselineMarkup[index];
    assert.equal(baselineScenario.slug, scenario.slug);
    const base = await printOne("baseline", baselineCss, baselineScenario);
    const next = await printOne("candidate", candidateCss, scenario);
    for (let i = 0; i < base.length; i++) {
      assert.ok(base[i].equals(next[i]), scenario.slug + " page " + (i + 1) + ": changed print pixels");
    }
    console.log(scenario.slug + ": " + scenario.leagues + " A4 landscape page(s), " +
      scenario.pairs + " match rows per league; baseline and candidate pixels match.");
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
