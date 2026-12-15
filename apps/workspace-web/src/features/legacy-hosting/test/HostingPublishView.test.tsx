import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HostingPublishView } from "../HostingPublishView";
import { requestHostingAccessToken } from "../hostingPublisher";

vi.mock("../hostingPublisher", () => ({ requestHostingAccessToken: vi.fn(async () => "test-token") }));

// 旧画面のボタンと認可・公開ハンドラーの接続のみ確認します。
function setup(options: { isBusy?: boolean; statisticsIsCurrent?: boolean; isStatic?: boolean; hasConfig?: boolean } = {}) {
  vi.clearAllMocks();
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", options.isStatic ? "https://example.workers.dev" : "");
  vi.stubEnv("VITE_DATA_HOSTING_SITE_ID", options.hasConfig === false ? "" : "test-site");
  vi.stubEnv("VITE_GOOGLE_OAUTH_CLIENT_ID", "test-client");
  vi.stubEnv("VITE_DATA_SITE_BASE_URL", "https://example.com");
  const onPublish = vi.fn(async () => {});
  const onRepublishTournaments = vi.fn(async () => {});
  render(<HostingPublishView isBusy={!!options.isBusy} partsDirty={false}
    finalizedTournamentCount={1} statisticsGeneratedAt=""
    statisticsIsCurrent={options.statisticsIsCurrent ?? true}
    onPublish={onPublish} onRepublishTournaments={onRepublishTournaments} />);
  return { onPublish, onRepublishTournaments };
}
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

it("全体公開はGoogle認可後に公開ハンドラーを呼ぶ", async () => {
  const { onPublish } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Googleで認可して公開" }));
  await waitFor(() => expect(onPublish).toHaveBeenCalledWith("test-token", expect.any(Function)));
});

it("統計が古くても大会のみの再公開は可能", async () => {
  const { onRepublishTournaments } = setup({ statisticsIsCurrent: false });
  expect(screen.getByRole("button", { name: "Googleで認可して公開" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Googleで認可して大会データだけ再公開" }));
  await waitFor(() => expect(onRepublishTournaments).toHaveBeenCalledWith("test-token", expect.any(Function)));
});

it.each([{ isBusy: true }, { hasConfig: false }])("公開中または未設定の場合は公開を禁止する %o", (options) => {
  setup(options);
  expect(screen.getByRole("button", { name: "Googleで認可して公開" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Googleで認可して大会データだけ再公開" })).toBeDisabled();
});

it("現行モードでは旧公開画面を表示せず認可も呼ばない", () => {
  setup({ isStatic: true });
  expect(screen.queryByRole("button", { name: "Googleで認可して公開" })).not.toBeInTheDocument();
  expect(requestHostingAccessToken).not.toHaveBeenCalled();
});

it("大会名の修正を統計にも反映するには再生成と全体公開が必要だと案内する", () => {
  setup({ statisticsIsCurrent: false });
  expect(screen.getByText(/統計に含まれる大会名は更新されません/)).toHaveTextContent("「統計」で再生成し、「Googleで認可して公開」");
  expect(screen.getByRole("button", { name: "Googleで認可して大会データだけ再公開" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Googleで認可して公開" })).toBeDisabled();
});
