import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { User } from "firebase/auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceAccess } from "@shared/types";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import App from "../../App";
import { useWorkspaceController } from "../useWorkspaceController";

vi.mock("@workspace/lib/workspaceConnection", async importOriginal => {
  const original = await importOriginal<typeof import("@workspace/lib/workspaceConnection")>();
  return { ...original, readWorkspaceConnection: vi.fn(original.readWorkspaceConnection) };
});
vi.mock("@workspace/app/workspaceEntryPath", () => ({ isWorkspaceEntryPath: () => true }));
vi.mock("@workspace/features/auth/AuthGate", () => ({
  AuthGate: ({ children }: { children: (user: User, access: WorkspaceAccess) => ReactNode }) =>
    children({ uid: "fixture", email: "fixture@example.invalid" } as User, { uid: "fixture", role: "super-admin" }),
}));
vi.mock("@workspace/features/parallel-preview/ParallelPreview", () => ({
  ParallelPreview: () => <main aria-label="閲覧専用">閲覧のみ</main>,
}));
vi.mock("@workspace/lib/firebase", () => ({ signOutWorkspace: vi.fn() }));
vi.mock("../useWorkspaceController", () => ({ useWorkspaceController: vi.fn() }));
vi.mock("@workspace/features/players/PlayersView", () => ({
  PlayersView: ({ integrated }: { integrated: boolean }) => <p>選手画面 {integrated ? "現行" : "旧Hosting"}</p>,
}));
vi.mock("@workspace/features/parts/PartsView", () => ({
  PartsView: ({ integrated }: { integrated: boolean }) => <p>パーツ画面 {integrated ? "現行" : "旧Hosting"}</p>,
}));
vi.mock("@workspace/features/notices/NoticesView", () => ({
  NoticesView: ({ integrated }: { integrated: boolean }) => <p>お知らせ画面 {integrated ? "現行" : "旧Hosting"}</p>,
}));

const screens = [
  ["players", "選手", "player-drafts"],
  ["parts", "パーツ", "parts-drafts"],
  ["notices", "お知らせ", "notice-drafts"],
] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(useWorkspaceController).mockClear();
  vi.mocked(readWorkspaceConnection).mockClear();
});

function stubController(page: typeof screens[number][0], busy = false) {
  const draft = { id: "synthetic", name: "合成の下書き", heldOn: "", savedAt: "" };
  const load = vi.fn(async () => [draft]);
  const restore = vi.fn(async () => {});
  vi.mocked(useWorkspaceController).mockReturnValue({
    isLoading: false, loadState: "ready", partsData: {}, isBusy: busy,
    currentPage: page, data: { players: [], tournaments: [], notices: [] },
    handleLoadMasterDrafts: load, handleRestoreMasterDraft: restore,
  } as unknown as ReturnType<typeof useWorkspaceController>);
  return { draft, load, restore };
}

describe("接続モード別の管理画面", () => {
  it.each(screens)("現行の%sでは該当するカテゴリだけを読み込み、選んで確認後に復元する", async (page, label, kind) => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://fixture.example.invalid");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    const { draft, load, restore } = stubController(page);
    const confirmRestore = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    expect(await screen.findByText(`${label}画面 現行`)).toBeInTheDocument();
    expect(readWorkspaceConnection).toHaveBeenCalledTimes(1);
    expect(useWorkspaceController).toHaveBeenCalledWith({ uid: "fixture", role: "super-admin" }, {
      mode: "static-active", apiBaseUrl: "https://fixture.example.invalid",
    });
    expect(load).not.toHaveBeenCalled();
    expect(screen.getAllByRole("region", { name: /一時保存から復元/ })).toHaveLength(1);
    const picker = within(screen.getByRole("region", { name: `${label}の一時保存から復元` }));
    fireEvent.click(picker.getByRole("button", { name: `一時保存した${label}を表示` }));
    expect(load).toHaveBeenCalledExactlyOnceWith(kind);
    const button = await picker.findByRole("button", { name: /合成の下書き/ });
    fireEvent.click(button);
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(restore).toHaveBeenCalledExactlyOnceWith(kind, draft));
    await waitFor(() => expect(picker.queryByRole("button", { name: /合成の下書き/ })).not.toBeInTheDocument());
    expect(confirmRestore).toHaveBeenCalledTimes(2);
  });

  it.each(screens)("旧Hostingの%sには現行の下書き入口を出さない", async (page, label) => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", undefined);
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    const { load, restore } = stubController(page);
    render(<App />);
    expect(await screen.findByText(`${label}画面 旧Hosting`)).toBeInTheDocument();
    const navigation = within(screen.getByRole("navigation", { name: "操作メニュー" }));
    expect(navigation.queryByRole("button", { name: "公開" })).not.toBeInTheDocument();
    expect(navigation.queryByRole("button", { name: "統計" })).not.toBeInTheDocument();
    expect(readWorkspaceConnection).toHaveBeenCalledTimes(1);
    expect(useWorkspaceController).toHaveBeenCalledWith({ uid: "fixture", role: "super-admin" }, {
      mode: "legacy-hosting", apiBaseUrl: "",
    });
    expect(screen.queryByRole("region", { name: /一時保存から復元/ })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
  });

  it("選手からパーツへ移動したら開いていた一覧を引き継がず、処理中には読み込まない", async () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://fixture.example.invalid");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    const players = stubController("players");
    const view = render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "一時保存した選手を表示" }));
    expect(await screen.findByRole("button", { name: /合成の下書き/ })).toBeInTheDocument();
    expect(players.load).toHaveBeenCalledExactlyOnceWith("player-drafts");

    const parts = stubController("parts", true);
    view.rerender(<App />);
    const partsButton = await screen.findByRole("button", { name: "一時保存したパーツを表示" });
    expect(partsButton).toBeDisabled();
    expect(screen.queryByRole("button", { name: /合成の下書き/ })).not.toBeInTheDocument();
    fireEvent.click(partsButton);
    expect(parts.load).not.toHaveBeenCalled();
  });

  it("閲覧専用は編集コントローラーや下書き入口を起動しない", () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://fixture.example.invalid");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
    const { load, restore } = stubController("players");
    render(<App />);
    expect(screen.getByRole("main", { name: "閲覧専用" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "操作メニュー" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /一時保存から復元/ })).not.toBeInTheDocument();
    expect(readWorkspaceConnection).toHaveBeenCalledTimes(1);
    expect(useWorkspaceController).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
  });
});
