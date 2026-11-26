import { describe, expect, it } from "vitest";
import type { PartsData } from "@shared/types";
import { buildMasterPublicationRequest, collectPartAdditions, resolveMasterPublicationRevision } from "../masterPublication";
import type { ActiveWorkspaceDraft, StoredMasterDraft } from "@workspace/features/workspace-drafts/types";
import type { CloudflarePreviewDeploymentStatus } from "../types";

const previous: PartsData = {
  version: 1, "updated-at": "",
  categories: [{ "type-id": "Bl", name: "ブレード", enabled: true, "sort-order": 6, "next-part-number": 2 }],
  parts: [{ "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "既存", enabled: true }],
};

describe("パーツ下書きから独立追加を抽出する", () => {
  it("既存内容を保持して追加名だけを送信する", () => {
    const draft = structuredClone(previous);
    draft.categories[0]["next-part-number"] = 3;
    draft.parts.push({ "part-id": "Bl-0002", "type-id": "Bl", "part-name-id": "0002", name: "追加", enabled: true });
    expect(collectPartAdditions(previous, draft)).toEqual([{ "type-id": "Bl", name: "追加" }]);
  });
  it("名称変更・削除・種類変更を純粋追加として扱わない", () => {
    const renamed = structuredClone(previous);
    renamed.parts[0].name = "変更";
    expect(() => collectPartAdditions(previous, renamed)).toThrow("既存種類・パーツ");
    expect(() => collectPartAdditions(previous, { ...previous, parts: [] })).toThrow("既存種類・パーツ");
    const reordered = structuredClone(previous);
    reordered.categories[0]["sort-order"] = 1;
    expect(() => collectPartAdditions(previous, reordered)).toThrow("既存種類・パーツ");
  });
});


describe("マスター公開の固定下書き", () => {
  const document = { version: 1 as const, "record-id": "notice-1", "base-revision": 3,
    "draft-token": "00000000-0000-4000-8000-000000000001", "saved-at": "", payload: "" };
  const draft: ActiveWorkspaceDraft = { "draft-kind": "notice-drafts", "target-id": "notice-1", document };
  const state: CloudflarePreviewDeploymentStatus = { revision: 4, status: "staged", "published-revision": 3,
    "updated-at": "", "error-code": "", "draft-token": document["draft-token"], "draft-target-id": "notice-1" };

  it("保存済みのお知らせから明示的な削除要求を生成する", () => {
    const stored: StoredMasterDraft = { document, value: { kind: "notice", notice: null } };
    expect(buildMasterPublicationRequest(stored)).toEqual({ kind: "notice-update", "notice-id": "notice-1", notice: null,
      "expected-revision": 3, "draft-token": document["draft-token"] });
  });

  it("一致する未配信候補を再利用し、他の下書きと混同しない", () => {
    expect(resolveMasterPublicationRevision(draft, state)).toEqual({ revision: 4, isPublished: false });
    expect(resolveMasterPublicationRevision(draft, { ...state, "draft-token": "other" })).toBeUndefined();
    expect(resolveMasterPublicationRevision(draft, { ...state, revision: 5 })).toBeUndefined();
  });

  it("後続の公開後も一致する本人の配信済み記録で復旧する", () => {
    expect(resolveMasterPublicationRevision(draft, { ...state, revision: 5, status: "published", "published-revision": 5,
      "draft-token": "other", "published-draft-receipt": { revision: 4, "draft-token": document["draft-token"], "draft-target-id": "notice-1" } }))
      .toEqual({ revision: 4, isPublished: true });
  });
});
