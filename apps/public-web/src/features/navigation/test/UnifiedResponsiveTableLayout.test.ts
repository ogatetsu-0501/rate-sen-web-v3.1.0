import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const publicSource = resolve(process.cwd(), "apps/public-web/src");
const globalEntryCss = readFileSync(resolve(publicSource, "styles.css"), "utf8");
const globalStylePaths = [...globalEntryCss.matchAll(/^@import "\.\/(styles\/[^"]+\.css)";$/gm)]
  .map(([, path]) => path);
const globalCss = globalStylePaths.map((path) => readFileSync(resolve(publicSource, path), "utf8")).join("\n");
const analyticsCss = readFileSync(
  resolve(process.cwd(), "apps/public-web/src/features/statistics/personal-analytics.css"),
  "utf8",
);
const personalCss = readFileSync(
  resolve(process.cwd(), "apps/public-web/src/features/personal-results/personal-results.css"),
  "utf8",
);
const leagueCss = readFileSync(
  resolve(process.cwd(), "apps/public-web/src/features/league-guide/league-guide.css"),
  "utf8",
);

describe("unified responsive table layout", () => {
  it("全table-scroll配下の表を内容幅+横スクロールへ統一する", () => {
    expect(globalStylePaths).toContain("styles/mobile-and-overflow.css");
    expect(globalCss).toContain("v6.1.1 unified intrinsic table layout");
    const declarations = /\.table-scroll > table\s*\{([^}]+)\}/.exec(globalCss)?.[1];
    expect(declarations).toContain("width: max-content;");
    expect(declarations).toContain("min-width: 100%;");
    expect(declarations).toContain("max-width: none;");
    expect(declarations).toContain("table-layout: auto;");
  });

  it("個人戦績・統計・リーグ表も同じ表レイアウトへ統一する", () => {
    expect(personalCss).toContain("v6.1.1 unified personal table override");
    expect(analyticsCss).toContain("v6.1.1 unified analytics table override");
    expect(leagueCss).toContain("v6.1.1 unified league guide responsive layout");
  });

  it("リーグ抽選カードはauto-fitで列数を自動決定する", () => {
    expect(leagueCss).toContain("auto-fit");
    expect(leagueCss).toContain("minmax(min(100%, 300px), 1fr)");
  });
});
