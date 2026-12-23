import { beforeEach, expect, it, vi } from "vitest";
import { readWorkspacePublicationStatus } from "../readWorkspacePublicationStatus";

const mocks = vi.hoisted(() => ({ loadStatus: vi.fn(), readSession: vi.fn() }));
vi.mock("../staticPublicationClient", () => ({ loadStaticPublicationStatus: mocks.loadStatus }));
vi.mock("../workspacePublicationSession", () => ({ readWorkspacePublicationSession: mocks.readSession }));

beforeEach(() => vi.resetAllMocks());

it("読取の接続がないときはネットワーク処理を呼ばない", async () => {
  await expect(readWorkspacePublicationStatus("", "synthetic-uid"))
    .rejects.toThrow("検証用APIの設定または管理者権限を確認してください。");
  expect(mocks.readSession).toHaveBeenCalledExactlyOnceWith("", "synthetic-uid");
  expect(mocks.loadStatus).not.toHaveBeenCalled();
});

it("現在のセッションのトークンが取れてから、その接続先の公開状況だけを返す", async () => {
  let resolveToken!: (token: string) => void;
  const getIdToken = vi.fn(() => new Promise<string>(resolve => { resolveToken = resolve; }));
  mocks.readSession.mockReturnValue({ apiBaseUrl: "https://fixture.invalid", getIdToken });
  const status = Object.freeze({ revision: 42, "publication-reserved": false });
  mocks.loadStatus.mockResolvedValue(status);
  const pending = readWorkspacePublicationStatus("https://fixture.invalid", "synthetic-uid");
  expect(getIdToken).toHaveBeenCalledOnce();
  expect(mocks.loadStatus).not.toHaveBeenCalled();
  resolveToken("synthetic-token");
  await expect(pending).resolves.toBe(status);
  expect(mocks.loadStatus).toHaveBeenCalledExactlyOnceWith("https://fixture.invalid", "synthetic-token");
});

it("トークンの取得に失敗したら管理者ログインの固定案内を返し、状況の読取を開始しない", async () => {
  const failure = new Error("合成のセッション失効");
  mocks.readSession.mockReturnValue({ apiBaseUrl: "https://fixture.invalid", getIdToken: vi.fn().mockRejectedValue(failure) });
  await expect(readWorkspacePublicationStatus("https://fixture.invalid", "synthetic-uid")).rejects.toThrow("公開状態を読み込むための管理者ログイン情報を確認できませんでした。");
  expect(mocks.loadStatus).not.toHaveBeenCalled();
});
