import { describe, expect, it } from "vitest";
import type { PartsData, PlayerRecord } from "@shared/types";
import { playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft, StoredMasterDraft } from "@workspace/features/workspace-drafts/types";
import { buildMasterPublicationRequest, collectPartAdditions, resolveMasterPublicationRevision, validatePlayerMasterPublication } from "../masterPublication";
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
  it.each([0, 100, 101])("追加%s件の公開上限を守る", count => {
    const draft = structuredClone(previous);
    const additions = Array.from({ length: count }, (_, index) => {
      const id = String(index + 2).padStart(4, "0");
      return { "part-id": "Bl-" + id, "type-id": "Bl", "part-name-id": id, name: "追加" + id, enabled: true };
    });
    draft.parts.push(...additions);
    if (count === 100) {
      expect(collectPartAdditions(previous, draft)).toEqual(additions.map(({ name }) => ({ "type-id": "Bl", name })));
    } else {
      expect(() => collectPartAdditions(previous, draft)).toThrow("公開可能な追加パーツ");
    }
  });
  it.each([200, 201])("追加パーツ名は前後の空白を除いて%s文字", length => {
    const draft = structuredClone(previous);
    const name = "合".repeat(length);
    draft.parts.push({ "part-id": "Bl-0002", "type-id": "Bl", "part-name-id": "0002", name: "　" + name + " ", enabled: true });
    if (length === 200) {
      expect(collectPartAdditions(previous, draft)).toEqual([{ "type-id": "Bl", name }]);
    } else {
      expect(() => collectPartAdditions(previous, draft)).toThrow("公開する新規パーツ名は200文字以内");
    }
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

  it("確定済み選手の削除下書きだけ専用公開要求に変換する", () => {
    const stored: StoredMasterDraft = { document: { ...document, "record-id": "0007" },
      value: { kind: "player", "base-player-key": "base", player: null } };
    expect(buildMasterPublicationRequest(stored)).toEqual({ kind: "player-delete", "player-id": "0007",
      "expected-revision": 3, "draft-token": document["draft-token"] });
    expect(() => buildMasterPublicationRequest({ ...stored, value: { kind: "player", player: null, "base-player-key": "" } })).toThrow("未公開選手");
  });

  it("一致する未配信候補を再利用し、他の下書きと混同しない", () => {
    expect(resolveMasterPublicationRevision(draft, state)).toEqual({ revision: 4, isPublished: false });
    expect(resolveMasterPublicationRevision(draft, { ...state, "draft-token": "other" })).toBeUndefined();
    expect(resolveMasterPublicationRevision(draft, { ...state, revision: 5 })).toBeUndefined();
  });

  it("基準を変更して確定した場合も固定トークンで復旧する", () => {
    const locked = { ...draft, "is-publishing": true, "commit-started": true };
    expect(resolveMasterPublicationRevision(locked, { ...state, revision: 7, "published-revision": 6 })).toEqual({ revision: 7, isPublished: false });
    expect(resolveMasterPublicationRevision(locked, { ...state, revision: 7, status: "published", "published-revision": 7 })).toEqual({ revision: 7, isPublished: true });
    expect(resolveMasterPublicationRevision(locked, { ...state, revision: 3 })).toBeUndefined();
  });

  it("後続の公開後も一致する本人の配信済み記録で復旧する", () => {
    expect(resolveMasterPublicationRevision(draft, { ...state, revision: 5, status: "published", "published-revision": 5,
      "draft-token": "other", "published-draft-receipt": { revision: 4, "draft-token": document["draft-token"], "draft-target-id": "notice-1" } }))
      .toEqual({ revision: 4, isPublished: true });
  });
});


describe("選手原本の独立確定", () => {
  const access = { uid: "owner", role: "admin" as const };
  const player: PlayerRecord = {
    "management-id": "0001", "player-name": "選手", "created-by-uid": "owner", "is-anonymous": false,
    "login-id": "", "firebase-uid": "", "is-active": true, "is-login-enabled": true, "is-rating-participant": true,
    "created-at": "2026-11-26T00:00:00Z", "updated-at": "2026-11-26T00:00:00Z",
  };
  const value = { kind: "player" as const, "base-player-key": "", player };
  it("新規登録を許可し、同じIDに既存選手がいれば拒否する", () => {
    expect(validatePlayerMasterPublication({ access, value })).toEqual(player);
    expect(() => validatePlayerMasterPublication({ access, value, current: player })).toThrow("確定選手情報");
  });
  it("他管理者の選手・ログイン設定付きの新規選手を拒否する", () => {
    expect(() => validatePlayerMasterPublication({ access, value: { ...value, player: { ...player, "created-by-uid": "other" } } })).toThrow("編集権限");
    expect(() => validatePlayerMasterPublication({ access, value: { ...value, player: { ...player, "login-id": "new-login" } } })).toThrow("ログインID");
  });
  it("表示変更だけを許可し、計算属性や認証設定変更を拒否する", () => {
    const edited = { ...value, "base-player-key": playerDraftBaseKey(player), player: { ...player, "player-name": "変更", "is-anonymous": true } };
    expect(validatePlayerMasterPublication({ access, value: edited, current: player })).toEqual(edited.player);
    expect(() => validatePlayerMasterPublication({ access, current: player, value: { ...edited, player: { ...edited.player, "is-rating-participant": false } } })).toThrow("計算属性");
    expect(() => validatePlayerMasterPublication({ access, current: player, value: { ...edited, player: { ...edited.player, "is-login-enabled": false } } })).toThrow("ログイン設定");
  });
});
