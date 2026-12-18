import { describe, expect, it } from "vitest";
import type { NoticeEntry } from "@shared/types";
import { applyWorkspaceNoticeDraft, buildWorkspaceNotice, removeWorkspaceNotice } from "../noticeDraftChanges";

const current: NoticeEntry = {
  "notice-id": "a", "published-on": "2026-12-07", title: "前の見出し", url: "",
  "created-at": "2026-12-01", "updated-at": "2026-12-07",
};

describe("お知らせ下書きの作成・復元", () => {
  it("構造を更新しても登録日と識別子を変えない", () => {
    const draft = buildWorkspaceNotice({ ...current, title: "新しい見出し" }, [current], "2026-12-08");
    expect(draft).toMatchObject({
      "notice-id": "a", "created-at": "2026-12-01", "updated-at": "2026-12-08", title: "新しい見出し",
    });
    expect(current.title).toBe("前の見出し");
  });

  it("同じIDを置き換えて公開日から並べ直し、削除は対象だけに限定する", () => {
    const other = { ...current, "notice-id": "b", "published-on": "2026-12-04" };
    const changed = { ...current, "published-on": "2026-12-01" };
    const now = [current, other];
    expect(applyWorkspaceNoticeDraft(now, "a", changed)).toEqual([other, changed]);
    expect(applyWorkspaceNoticeDraft(now, "a", null)).toEqual([other]);
    expect(removeWorkspaceNotice(now, "b")).toEqual([current]);
    expect(now).toEqual([current, other]);
  });
});
