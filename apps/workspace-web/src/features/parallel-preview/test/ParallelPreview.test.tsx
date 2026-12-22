import { act, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLayoutEffect } from "react";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import App from "../../../App";
import { ParallelPreview } from "../ParallelPreview";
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

  it("接続設定がない間は404を返し、現行編集モードに切り替わった場合だけ編集画面を起動する", () => {
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
    const { rerender } = render(<App />);
    expect(screen.getByRole("heading", { name: "404" })).toBeInTheDocument();
    expect(screen.queryByText("通常編集画面")).not.toBeInTheDocument();
    vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
    vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
    rerender(<App />);
    expect(screen.getByText("通常編集画面")).toBeInTheDocument();
    expect(loadParallelPreview).not.toHaveBeenCalled();
  });
});

function snapshot(revision: number) {
  return {
    revision, data: { players: [], tournaments: [], notices: [], "rating-state": null },
    parts: { version: 1 as const, "updated-at": "", parts: [], categories: [] },
    history: { version: 1 as const, checkpoints: [], resets: [] },
  };
}

it("失敗理由が空でも取得失敗と分かり、再取得まで帳票を表示しない", async () => {
  vi.mocked(loadParallelPreview)
    .mockRejectedValueOnce(new Error("　"))
    .mockResolvedValueOnce(snapshot(8));
  render(<ParallelPreview user={user} access={access} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("確定データを取得できませんでした。");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "帳票出力" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
  expect(await screen.findByRole("heading", { name: "公開リビジョン 8" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "帳票出力" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("利用者を変えた最初の描画で旧データを出さず、古い取得結果も採用しない", async () => {
  const next = { uid: "fixture-next" } as User;
  const newer = { uid: "fixture-newer" } as User;
  let noteLate!: (value: ReturnType<typeof snapshot>) => void;
  vi.mocked(loadParallelPreview)
    .mockResolvedValueOnce(snapshot(7))
    .mockReturnValueOnce(new Promise(resolve => { noteLate = resolve; }))
    .mockResolvedValueOnce(snapshot(9));
  const observations: string[] = [];
  function View({ viewer, scope }: { viewer: User; scope: WorkspaceAccess }) {
    useLayoutEffect(() => {
      observations.push(document.querySelector(".workspace-main")?.textContent ?? "");
    }, [viewer, scope]);
    return <ParallelPreview user={viewer} access={scope} />;
  }
  const { rerender } = render(<View viewer={user} scope={access} />);
  expect(await screen.findByRole("heading", { name: "公開リビジョン 7" })).toBeInTheDocument();
  rerender(<View viewer={next} scope={{ ...access, uid: next.uid }} />);
  expect(observations.at(-1)).toContain("確定データを読み込み中");
  expect(observations.at(-1)).not.toContain("公開リビジョン 7");
  expect(screen.queryByRole("button", { name: "帳票出力" })).not.toBeInTheDocument();

  rerender(<View viewer={newer} scope={{ ...access, uid: newer.uid }} />);
  expect(await screen.findByRole("heading", { name: "公開リビジョン 9" })).toBeInTheDocument();
  await act(async () => noteLate(snapshot(8)));
  expect(screen.queryByRole("heading", { name: "公開リビジョン 8" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "公開リビジョン 9" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /保存|公開|削除/ })).not.toBeInTheDocument();
});
