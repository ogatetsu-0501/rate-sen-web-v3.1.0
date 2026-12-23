import { beforeEach, describe, expect, it, vi } from "vitest";
import { readWorkspacePublicationSession } from "../workspacePublicationSession";

const firebase = vi.hoisted(() => ({
  auth: { currentUser: null as null | { uid: string; getIdToken: () => Promise<string> } },
}));
vi.mock("@workspace/lib/firebase", () => ({ getWorkspaceFirebaseClients: () => firebase }));

describe("大会・マスター公開が共通で使う管理者セッション", () => {
  beforeEach(() => { firebase.auth.currentUser = null; });

  it("未ログイン・別の管理者・API設定なしでは利用できない", () => {
    expect(readWorkspacePublicationSession("https://fixture.invalid", "operator")).toBeUndefined();
    firebase.auth.currentUser = { uid: "other", getIdToken: vi.fn() };
    expect(readWorkspacePublicationSession("https://fixture.invalid", "operator")).toBeUndefined();
    firebase.auth.currentUser = { uid: "operator", getIdToken: vi.fn() };
    expect(readWorkspacePublicationSession("", "operator")).toBeUndefined();
  });

  it("一致した管理者のトークンはロックなどの事前確認後に取得できる", async () => {
    const getIdToken = vi.fn(async () => "fixture");
    firebase.auth.currentUser = { uid: "operator", getIdToken };
    const session = readWorkspacePublicationSession("https://fixture.invalid", "operator");
    expect(session?.apiBaseUrl).toBe("https://fixture.invalid");
    expect(getIdToken).not.toHaveBeenCalled();
    await expect(session?.getIdToken()).resolves.toBe("fixture");
    expect(getIdToken).toHaveBeenCalledOnce();
  });
});
