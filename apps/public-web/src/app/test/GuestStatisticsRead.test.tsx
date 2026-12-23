import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deferred } from "@shared/test/fixtures/deferred";
import App from "../../App";
import { emptyStatisticsData, readPublicDataCache, refreshPublicData } from "../../lib/publicData";
import { makePublicDocumentFixtures, publicDocumentResponse } from "../../lib/test/fixtures/publicDocuments";

const observe = vi.hoisted(() => vi.fn((_listener: (user: User | null) => void) => () => {}));
vi.mock("@public/lib/firebase/auth", () => ({ observePublicUser: observe }));
vi.mock("../../features/statistics/StatisticsView", () => ({
  StatisticsView: ({ statistics, viewer }: { statistics: { "generated-at": string }; viewer: { parts: { "updated-at": string } } | null }) =>
    <div>{statistics["generated-at"] || "未公開"} / {viewer ? viewer.parts["updated-at"] : "ゲスト"}</div>,
}));

const path = "/data/statistics.json";
function setup() {
  const documents = makePublicDocumentFixtures("合成原本");
  documents[path] = { ...emptyStatisticsData(), "generated-at": "前回" };
  const fetcher = vi.fn(async (url: string) => publicDocumentResponse(documents, url));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/#statistics");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  observe.mockClear();
  window.history.replaceState(null, "", "/");
});

it("統計だけの503は未公開とせず、再試行で404なら未公開にする", async () => {
  const fetcher = setup()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByRole("alert")).toHaveTextContent("公開統計を読み込めませんでした");
  expect(screen.queryByText(/未公開/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "統計の読み込みを再試行" }));
  expect(await screen.findByText("未公開 / ゲスト")).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([path, path]);
  expect(readPublicDataCache()).toBeNull();
});

it("温キャッシュは追加通信せず、期限後の統計失敗は旧表示を維持し、再試行でも全体の時刻を変えない", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
  const fetcher = setup();
  await refreshPublicData();
  fetcher.mockClear();
  const first = render(<App />);
  expect(await screen.findByText("前回 / ゲスト")).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  first.unmount();
  now.mockReturnValue(3_610_000);
  fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...emptyStatisticsData(), "generated-at": "再取得" }));
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("前回取得した統計");
  expect(screen.getByText("前回 / ゲスト")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "統計の読み込みを再試行" }));
  expect(await screen.findByText("再取得 / ゲスト")).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([path, path]);
  expect(readPublicDataCache()?.["cached-at"]).toBe(10_000);
});

it("ログイン通知で全体を取得し、必要な原本を取得するまで個人統計を表示しない", async () => {
  const delayed = deferred<Response>();
  const fetcher = setup();
  render(<App />);
  expect(await screen.findByText("前回 / ゲスト")).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([path]);
  const docs = makePublicDocumentFixtures();
  fetcher.mockImplementation(async url => url === "/data/parts.json" ? delayed.promise
    : url === path ? Response.json({ ...emptyStatisticsData(), "generated-at": "新規" }) : publicDocumentResponse(docs, url));
  act(() => observe.mock.calls[0][0]({ uid: "fixture" } as User));
  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.queryByText(/前回/)).not.toBeInTheDocument();
  await act(async () => { delayed.resolve(Response.json({ ...docs["/data/parts.json"], "updated-at": "確定" })); });
  expect(await screen.findByText("新規 / 確定")).toBeInTheDocument();
  expect(new Set(fetcher.mock.calls.slice(1).map(([url]) => url)).size).toBe(6);
});

it.each(["トップ", "手動更新"])("統計を待つ間の%sは同じ通信を共有して全体を取得する", async action => {
  const delayed = deferred<Response>();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  vi.stubGlobal("scrollTo", vi.fn());
  const fetcher = setup().mockImplementationOnce(() => delayed.promise);
  render(<App />);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([path]);
  if (action === "トップ") {
    window.history.replaceState(null, "", "/");
    fireEvent(window, new Event("hashchange"));
  } else {
    fireEvent.click(screen.getByRole("button", { name: "公開データを更新" }));
    expect(screen.getByRole("button", { name: "公開データを更新中" })).toBeDisabled();
  }
  await act(async () => { delayed.resolve(Response.json(emptyStatisticsData())); });
  await waitFor(() => expect(readPublicDataCache()?.data.players["generated-at"]).toBe("合成原本"));
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(new Set(fetcher.mock.calls.map(([url]) => url)).size).toBe(6);
});
