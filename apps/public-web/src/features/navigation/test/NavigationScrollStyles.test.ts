import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const navigationFixCss = readFileSync(
  resolve(process.cwd(), "apps/public-web/src/navigation-scroll-fix.css"),
  "utf-8",
);

describe("navigation scroll styles", () => {
  it("PCを含む全画面メニューをviewport内の縦スクロール領域にする", () => {
    expect(navigationFixCss).toMatch(/\.navigation-overlay\s*\{[\s\S]*height:\s*100dvh;[\s\S]*overflow:\s*hidden;/);
    expect(navigationFixCss).toMatch(/\.navigation-overlay__inner\s*\{[\s\S]*max-height:\s*100dvh;[\s\S]*overflow-y:\s*auto;/);
  });

  it("縦が低いPCではメニュー項目を少し詰める", () => {
    expect(navigationFixCss).toContain("@media (min-width: 961px) and (max-height: 920px)");
    expect(navigationFixCss).toContain("min-height: 96px");
  });
});
