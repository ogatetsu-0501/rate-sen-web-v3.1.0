import assert from "node:assert/strict";
import { test } from "node:test";
import { collectSourceLayout, formatSourceLayout } from "../audit-source-layout.mjs";

const workspace = "apps/workspace-web/src";
const publicWeb = "apps/public-web/src";
const targets = (source, ...paths) => ({ source, dependencies: paths.map(resolved => ({ resolved })) });

test("groups direct production callers, deduplicates aliases and excludes tests", () => {
  const saved = `${workspace}/lib/fixture.ts`;
  const report = collectSourceLayout({ modules: [
    targets(saved),
    targets(`${workspace}/features/tournaments/first.ts`, saved, `./${saved}`),
    targets(`${workspace}/features/tournaments/second.tsx`, saved),
    targets(`${workspace}/features/players/test/useFixture.test.ts`, saved),
    targets(`${workspace}/features/auth/Fixture.spec.tsx`, saved),
    targets(`${workspace}/app/controller.ts`, saved),
  ] });
  assert.deepEqual(report.libraries, [{
    path: saved, features: ["tournaments"], entrypoints: [`${workspace}/app/controller.ts`],
  }]);
  assert.match(formatSourceLayout(report), /feature: tournaments/);
});

test("separates reverse composition imports from direct sibling features and common packages", () => {
  const feature = `${publicWeb}/features/events/View.tsx`;
  const entrypoint = `${publicWeb}/app/session.ts`;
  const report = collectSourceLayout({ modules: [
    targets(feature, entrypoint, `${publicWeb}/features/notices/Notices.tsx`,
      `./${publicWeb}/features/notices/Notices.tsx`, `${publicWeb}/features/notices/formatNotice.ts`,
      `${publicWeb}/features/events/model.ts`, "packages/shared/src/types.ts"),
    targets(`${publicWeb}/features/tools/View.test.tsx`, entrypoint),
    targets(entrypoint),
  ] });
  assert.deepEqual(report.reverseEdges, [`${feature} -> ${entrypoint}`]);
  assert.deepEqual(report.featureEdges, [{
    app: publicWeb, from: "events", to: "notices", callers: [feature],
    imports: [
      `${feature} -> ${publicWeb}/features/notices/Notices.tsx`,
      `${feature} -> ${publicWeb}/features/notices/formatNotice.ts`,
    ],
  }]);
  assert.match(formatSourceLayout(report), /events -> notices/);
  assert.match(formatSourceLayout(report), /events\/View\.tsx -> .*notices\/formatNotice\.ts/);
  assert.throws(() => collectSourceLayout({}), /dependency-cruiser JSON/);
});

test("counts test placement by root and keeps shared test suites out of the exceptions", () => {
  const misplaced = `${workspace}/features/tournaments/Form.test.tsx`;
  const report = collectSourceLayout({ modules: [
    targets(misplaced),
    targets(`${workspace}/features/tournaments/test/model.test.ts`),
    targets("packages/shared/src/test/access.test.ts"),
    targets("cloudflare-data/players/test/registry.test.mjs"),
    targets("scripts/test/verify.test.mjs"),
    targets("tests/firestore.rules.test.ts"),
  ] });
  assert.deepEqual(report.testPlacementExceptions, [misplaced]);
  assert.deepEqual(report.testRoots, { apps: 2, packages: 1, "cloudflare-data": 1, scripts: 1, tests: 1 });
  assert.match(formatSourceLayout(report), /Test modules outside test\//);
});

test("reports unresolved local and alias imports with the production caller", () => {
  const app = `${workspace}/features/tournaments/Form.tsx`;
  const unresolved = module => ({ module, couldNotResolve: true });
  const report = collectSourceLayout({ modules: [
    { source: app, dependencies: [
      unresolved("./retiredDraft"), unresolved("./retiredDraft"), unresolved("@shared/moved"),
      unresolved("optional-external"), { module: "@core/standing", couldNotResolve: false },
    ] },
    { source: "cloudflare-data/routes/fixture.mjs", dependencies: [unresolved("../moved.mjs")] },
    { source: `${workspace}/features/tournaments/test/Form.test.tsx`, dependencies: [unresolved("./test-helper")] },
  ] });
  assert.deepEqual(report.unresolvedProjectImports, [
    `${app} -> @shared/moved`, `${app} -> ./retiredDraft`, "cloudflare-data/routes/fixture.mjs -> ../moved.mjs",
  ].sort());
  assert.match(formatSourceLayout(report), /Unresolved local or workspace-alias imports:/);
  assert.match(formatSourceLayout(report), /fixture\.mjs -> \.\.\/moved\.mjs/);
});
