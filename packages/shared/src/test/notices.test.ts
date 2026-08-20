import { describe, expect, it } from "vitest";
import { buildNoticesData, sortNotices } from "../notices";
import type { NoticeEntry } from "../types";

describe("notices", () => {
  it("公開日が新しい記事を先に表示する", () => {
    const base: NoticeEntry = {
      "notice-id": "a",
      "published-on": "2026-08-20",
      title: "A",
      url: "",
      "created-at": "2026-08-20T00:00:00+09:00",
      "updated-at": "2026-08-20T00:00:00+09:00",
    };
    const sorted = sortNotices([
      base,
      { ...base, "notice-id": "b", "published-on": "2026-09-13", title: "B" },
    ]);
    expect(sorted.map((notice) => notice["notice-id"])).toEqual(["b", "a"]);
  });

  it("同日は更新日時が新しい記事を先に表示する", () => {
    const base: NoticeEntry = {
      "notice-id": "a",
      "published-on": "2026-09-13",
      title: "A",
      url: "",
      "created-at": "2026-08-20T00:00:00+09:00",
      "updated-at": "2026-08-20T00:00:00+09:00",
    };
    const sorted = sortNotices([
      base,
      { ...base, "notice-id": "b", title: "B", "updated-at": "2026-08-21T00:00:00+09:00" },
    ]);
    expect(sorted.at(0)?.title).toBe("B");
  });

  it("空のお知らせも公開JSONとして生成できる", () => {
    const data = buildNoticesData([]);
    expect(data).toEqual({ version: 1, "generated-at": "", notices: [] });
  });
});
