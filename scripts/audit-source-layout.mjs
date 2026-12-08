import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const appSource = /^(apps\/(?:public-web|workspace-web)\/src)\/(.*)$/;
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
  for (const { path, owner, dependencies } of appModules) {
    for (const dependency of dependencies) {
      const target = normalize(dependency.resolved);
      const library = libs.get(target);
      if (library && !owner.relative.startsWith("lib/")) {
        if (owner.feature) library.features.add(owner.feature);
        else library.entrypoints.add(path);
      }
      const destination = sourceOwner(target);
      if (owner.feature && destination?.app === owner.app && destination.relative.startsWith("app/")) {
        reverseEdges.add(`${path} -> ${target}`);
      }
    }
  }
  return {
    libraries: [...libs].sort(([lhs], [rhs]) => lhs.localeCompare(rhs)).map(([path, rows]) => ({
      path, features: [...rows.features].sort(), entrypoints: [...rows.entrypoints].sort(),
    })),
    reverseEdges: [...reverseEdges].sort(),
  };
}

export function formatSourceLayout({ libraries, reverseEdges }) {
  return [
    "App lib direct production callers (review candidates; indirect callers are not included):",
    ...libraries.map(({ path, features, entrypoints }) =>
      `${path} | feature: ${features.join(", ") || "-"} | other: ${entrypoints.join(", ") || "-"}`),
    "",
    "Feature -> app composition imports:",
    ...(reverseEdges.length ? reverseEdges : ["none"]),
  ].join("\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const graph = JSON.parse(readFileSync(0, "utf8"));
  console.log(formatSourceLayout(collectSourceLayout(graph)));
}
