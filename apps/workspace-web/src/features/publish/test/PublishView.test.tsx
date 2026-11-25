import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PublishView } from "../PublishView";
import type { CloudflarePreviewDeploymentStatus } from "../types";

const staged: CloudflarePreviewDeploymentStatus = {
  revision: 2, status: "staged", "published-revision": 1, "updated-at": "", "error-code": "",
};

// 実際の認証・配信は呼ばず、画面とハンドラーの接続を確認します。
function setup(state = staged) {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://preview.example.workers.dev");
  const onSaveCloudflarePreview = vi.fn(async () => {});
  const onRetryCloudflarePreview = vi.fn(async () => {});
  const onLoadCloudflarePreviewStatus = vi.fn(async () => state);
  render(<PublishView isBusy={false} partsDirty={false} finalizedTournamentCount={1}
    statisticsGeneratedAt="" statisticsIsCurrent={false}
    onPublish={vi.fn()} onRepublishTournaments={vi.fn()}
    onSaveCloudflarePreview={onSaveCloudflarePreview}
    onRetryCloudflarePreview={onRetryCloudflarePreview}
    onLoadCloudflarePreviewStatus={onLoadCloudflarePreviewStatus} />);
  return { onSaveCloudflarePreview, onRetryCloudflarePreview, onLoadCloudflarePreviewStatus };
}

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe("Cloudflare公開管理", () => {
  it("公開画面からR2への一時保存操作を取り除く", async () => {
    const handlers = setup();
    expect(await screen.findByText("公開待ち")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "大会情報を保存" })).not.toBeInTheDocument();
    expect(handlers.onSaveCloudflarePreview).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Googleで認可して公開" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Googleで認可して大会データだけ再公開" })).not.toBeInTheDocument();
  });

  it("公開情報を更新すると保存と配信を要求する", async () => {
    const handlers = setup();
    await screen.findByText("公開待ち");
    fireEvent.click(screen.getByRole("button", { name: "公開情報を更新" }));
    await waitFor(() => expect(handlers.onSaveCloudflarePreview).toHaveBeenCalledWith(expect.any(Function), true));
  });

  it("配信確認待ちの候補は新規保存せず同じ番号で再試行する", async () => {
    const handlers = setup({ ...staged, status: "activation-uncertain" });
    await screen.findByText("配信状態の再確認が必要");
    expect(screen.queryByRole("button", { name: "大会情報を保存" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "公開情報を更新" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "保存済み公開候補を配信・再試行" }));
    await waitFor(() => expect(handlers.onRetryCloudflarePreview).toHaveBeenCalledWith(2, expect.any(Function)));
    expect(handlers.onSaveCloudflarePreview).not.toHaveBeenCalled();
  });

  it("公開中は新規保存も再試行もできない", async () => {
    setup({ ...staged, status: "publishing" });
    expect(await screen.findByText("公開中")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "大会情報を保存" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存済み公開候補を配信・再試行" })).not.toBeInTheDocument();
  });
});
