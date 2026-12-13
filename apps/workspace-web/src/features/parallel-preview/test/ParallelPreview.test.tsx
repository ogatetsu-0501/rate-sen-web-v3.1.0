import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import App from "../../../App";
import { loadParallelPreview } from "../loadParallelPreview";

const user = { uid: "manager" } as User;
const access: WorkspaceAccess = { uid: "manager", role: "super-admin" };
vi.mock("@workspace/features/auth/AuthGate", () => ({ AuthGate: ({ children }: { children: (user: User, access: WorkspaceAccess) => React.ReactNode }) => children(user, access) }));
vi.mock("@workspace/app/workspaceEntryPath", () => ({ isWorkspaceEntryPath: () => true }));
vi.mock("../../../WorkspaceShell", () => ({ WorkspaceShell: () => <p>通常編集画面</p> }));
vi.mock("@workspace/lib/firebase", () => ({ signOutWorkspace: vi.fn() }));
vi.mock("../loadParallelPreview", () => ({ loadParallelPreview: vi.fn() }));

describe("並行稼働中の管理画面", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it("Cloudflare接続済み・認証未移行では編集画面を起動せず確定データだけを表示する", async () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
    vi.mocked(loadParallelPreview).mockResolvedValue({
      revision: 1, data: { players: [], tournaments: [], notices: [], "rating-state": null },
      parts: { version: 1, "updated-at": "", parts: [], categories: [] },
      history: { version: 1, checkpoints: [], resets: [] },
    });
    render(<App />);
    expect(await screen.findByText("公開リビジョン 1")).toBeInTheDocument();
    expect(screen.queryByText("通常編集画面")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "帳票出力" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存|公開|削除/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
    expect(await screen.findByText("公開リビジョン 1")).toBeInTheDocument();
    expect(loadParallelPreview).toHaveBeenCalledTimes(2);
  });

  it("確定データの取得失敗から再読み込みしても編集を許可しない", async () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
    vi.mocked(loadParallelPreview)
      .mockRejectedValueOnce(new Error("合成データを取得できませんでした"))
      .mockResolvedValueOnce({
        revision: 2, data: { players: [], tournaments: [], notices: [], "rating-state": null },
        parts: { version: 1, "updated-at": "", parts: [], categories: [] },
        history: { version: 1, checkpoints: [], resets: [] },
      });
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("確定データを読み込み中");
    const reload = screen.getByRole("button", { name: "再読み込み" });
    expect(reload).toBeDisabled();
    expect(await screen.findByRole("alert")).toHaveTextContent("合成データを取得できませんでした");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.click(reload);
    expect(reload).toBeDisabled();
    expect(await screen.findByText("公開リビジョン 2")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存|公開|削除/ })).not.toBeInTheDocument();
    expect(loadParallelPreview).toHaveBeenCalledTimes(2);
  });

  it("旧Firebase版と移行済みCloudflare版は従来の編集画面を起動する", () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
    const { rerender } = render(<App />);
    expect(screen.getByText("通常編集画面")).toBeInTheDocument();
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    rerender(<App />);
    expect(screen.getByText("通常編集画面")).toBeInTheDocument();
    expect(loadParallelPreview).not.toHaveBeenCalled();
  });
});
