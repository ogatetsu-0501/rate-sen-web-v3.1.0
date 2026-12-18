import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const appSource = /^(apps\/(?:public-web|workspace-web)\/src)\/(.*)$/;
const projectModule = /^(?:apps|packages|cloudflare-data|scripts)\//;
const internalSpecifier = /^(?:\.{1,2}\/|@(?:public|workspace|shared|core)\/)/;
const productionScript = /\.[cm]?[jt]sx?$/;
const testPath = /(?:^|\/)(?:test|__tests__)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/;

function normalize(path) {
  return path?.replaceAll("\\", "/").replace(/^\.\//, "") ?? "";
}

function sourceOwner(path) {
  const match = appSource.exec(path);
  if (!match || !productionScript.test(match[2]) || testPath.test(match[2])) return undefined;
  const [, app, relative] = match;
  const feature = /^features\/([^/]+)\//.exec(relative)?.[1];
  return { app, relative, feature };
}

/** 依存グラフの解決済みパスを使い、相対import/別名importを同じ参照先として集約します。 */
export function collectSourceLayout(graph) {
  if (!Array.isArray(graph?.modules)) throw new TypeError("Expected a dependency-cruiser JSON module graph.");
  const appModules = graph.modules.flatMap(module => {
    const path = normalize(module.source);
    const owner = sourceOwner(path);
    return owner ? [{ path, owner, dependencies: module.dependencies ?? [] }] : [];
  });
  const libs = new Map(appModules
    .filter(({ owner }) => owner.relative.startsWith("lib/"))
    .map(({ path }) => [path, { features: new Set(), entrypoints: new Set() }]));
  const reverseEdges = new Set();
  const featureEdges = new Map();
  const testRoots = { apps: 0, packages: 0, "cloudflare-data": 0, scripts: 0, tests: 0 };
  const testPlacementExceptions = new Set();
  const unresolvedProjectImports = new Set();
  for (const { source, dependencies = [] } of graph.modules) {
    const path = normalize(source);
    if (projectModule.test(path) && productionScript.test(path) && !testPath.test(path)) {
      for (const dependency of dependencies) {
        const specifier = dependency.module?.replaceAll("\\", "/") ?? "";
        if (dependency.couldNotResolve === true && internalSpecifier.test(specifier)) {
          unresolvedProjectImports.add(path + " -> " + specifier);
        }
      }
    }
    if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path)) continue;
    const root = path.split("/")[0];
    if (!Object.hasOwn(testRoots, root)) continue;
    testRoots[root] += 1;
    if (root !== "tests" && !/(^|\/)test\//.test(path)) testPlacementExceptions.add(path);
  }
  for (const { path, owner, dependencies } of appModules) {
    for (const dependency of dependencies) {
      const target = normalize(dependency.resolved);
      const library = libs.get(target);
      if (library && !owner.relative.startsWith("lib/")) {
        if (owner.feature) library.features.add(owner.feature);
        else library.entrypoints.add(path);
      }
      const destination = sourceOwner(target);
      if (owner.feature && destination?.app === owner.app && destination.feature && destination.feature !== owner.feature) {
        const key = [owner.app, owner.feature, destination.feature].join("/");
        let edge = featureEdges.get(key);
        if (!edge) {
          edge = { app: owner.app, from: owner.feature, to: destination.feature, callers: new Set(), imports: new Set() };
          featureEdges.set(key, edge);
        }
        edge.callers.add(path);
        edge.imports.add(`${path} -> ${target}`);
      }
      if (owner.feature && destination?.app === owner.app && destination.relative.startsWith("app/")) {
        reverseEdges.add(`${path} -> ${target}`);
      }
    }
  }
  return {
    libraries: [...libs].sort(([lhs], [rhs]) => lhs.localeCompare(rhs)).map(([path, rows]) => ({
      path, features: [...rows.features].sort(), entrypoints: [...rows.entrypoints].sort(),
    })),
    featureEdges: [...featureEdges].sort(([lhs], [rhs]) => lhs.localeCompare(rhs)).map(([, edge]) => ({
      ...edge, callers: [...edge.callers].sort(), imports: [...edge.imports].sort(),
    })),
    reverseEdges: [...reverseEdges].sort(),
    unresolvedProjectImports: [...unresolvedProjectImports].sort(),
    testRoots,
    testPlacementExceptions: [...testPlacementExceptions].sort(),
  };
}

export function formatSourceLayout({ libraries, featureEdges, reverseEdges, unresolvedProjectImports, testRoots, testPlacementExceptions }) {
  return [
    "App lib direct production callers (review candidates; indirect callers are not included):",
    ...libraries.map(({ path, features, entrypoints }) =>
      `${path} | feature: ${features.join(", ") || "-"} | other: ${entrypoints.join(", ") || "-"}`),
    "",
    "Direct sibling feature imports:",
    ...(featureEdges.length ? featureEdges.flatMap(({ app, from, to, callers, imports }) => [
      `${app} | ${from} -> ${to} | ${callers.join(", ")}`,
      ...imports.map((dependency) => `  ${dependency}`),
    ]) : ["none"]),
    "",
    "Feature -> app composition imports:",
    ...(reverseEdges.length ? reverseEdges : ["none"]),
    "",
    "Unresolved local or workspace-alias imports:",
    ...(unresolvedProjectImports.length ? unresolvedProjectImports : ["none"]),
    "",
    "Test modules by root:",
    ...Object.entries(testRoots).map(([root, count]) => `${root}: ${count}`),
    "Test modules outside test/ (shared tests/ allowed):",
    ...(testPlacementExceptions.length ? testPlacementExceptions : ["none"]),
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const graph = JSON.parse(readFileSync(0, "utf8"));
  console.log(formatSourceLayout(collectSourceLayout(graph)));
}
