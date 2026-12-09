import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as notices from "@shared/notices";
import App from "../../App";

vi.mock("@public/lib/firebase", () => ({
  observePublicUser: () => () => {},
}));

const fixtures: Record<string, object> = {
  "/data/players.json": { version: 1, "generated-at": "", players: [] },
  "/data/rating-state.json": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  "/data/parts.json": { version: 1, "updated-at": "", categories: [], parts: [] },
  "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [] },
  "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
};

const whenResponse = () => {
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  return { finish, pending };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("お知らせの初回読込失敗は空の一覧と区別し、その場で再試行できる", async () => {
  window.history.replaceState(null, "", "/#news");
  let current = whenResponse();
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/data/notices.json") return current.pending;
    return fixtures[path] ? Response.json(fixtures[path]) : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  try {
    expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
    expect(screen.queryByText("お知らせはまだありません。")).not.toBeInTheDocument();

    await act(async () => { current.finish(new Response(null, { status: 503 })); });
    expect(screen.getByRole("alert")).toHaveTextContent("503");
    expect(screen.queryByText("お知らせはまだありません。")).not.toBeInTheDocument();

    current = whenResponse();
    fireEvent.click(screen.getByRole("button", { name: "読み込みを再試行" }));
    expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => { current.finish(Response.json(fixtures["/data/notices.json"])); });
    expect(await screen.findByText("お知らせはまだありません。")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(12);
  } finally {
    await act(async () => { current.finish(new Response(null, { status: 503 })); });
  }
});

it("公開データを読込済みなら、手動更新が失敗しても以前のお知らせを表示する", async () => {
  window.history.replaceState(null, "", "/#news");
  let fail = false;
  const notice = { "notice-id": "fixture-notice", "published-on": "2026-11-01", title: "合成のお知らせ", url: "",
    "created-at": "", "updated-at": "" };
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/data/notices.json") {
      return fail ? new Response(null, { status: 503 })
        : Response.json({ version: 1, "generated-at": "", notices: [notice] });
    }
    return fixtures[path] ? Response.json(fixtures[path]) : new Response(null, { status: 404 });
  }));
  render(<App />);
  expect(await screen.findByText("合成のお知らせ")).toBeInTheDocument();
  fail = true;
  fireEvent.click(screen.getByRole("button", { name: "公開データを更新" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("503");
  expect(screen.getByText("合成のお知らせ")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "読み込みを再試行" })).not.toBeInTheDocument();
});

function homeNotices(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    "notice-id": `fixture-${index}`,
    "published-on": `2026-11-0${index + 1}`,
    title: `合成のお知らせ ${index + 1}`,
    url: "",
    "created-at": "",
    "updated-at": "",
  }));
}

it("トップのメニュー開閉でお知らせを並べ直さず、通信後の内容には追従する", async () => {
  const sortNotices = vi.spyOn(notices, "sortNotices");
  const response = whenResponse();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/data/notices.json") return response.pending;
    return fixtures[path] ? Response.json(fixtures[path]) : new Response(null, { status: 404 });
  }));

  render(<App />);
  expect(screen.getByText("お知らせはまだありません。")).toBeInTheDocument();
  const initialSorts = sortNotices.mock.calls.length;

  try {
    fireEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
    expect(screen.getByRole("button", { name: "メニューを閉じる" })).toHaveAttribute("aria-expanded", "true");
    expect(sortNotices).toHaveBeenCalledTimes(initialSorts);
    fireEvent.click(screen.getByRole("button", { name: "メニューを閉じる" }));
    expect(sortNotices).toHaveBeenCalledTimes(initialSorts);
  } finally {
    await act(async () => {
      response.finish(Response.json({ version: 1, "generated-at": "", notices: homeNotices(6) }));
    });
  }

  expect(screen.getByText("合成のお知らせ 6")).toBeInTheDocument();
  expect(screen.queryByText("合成のお知らせ 1")).not.toBeInTheDocument();
  expect(sortNotices).toHaveBeenCalledTimes(initialSorts + 1);
});

it("もっと見るとハッシュによるページ移動を維持し、トップへ戻ったときだけ冒頭演出を再初期化する", async () => {
  const matchMedia = vi.fn(() => ({ matches: true }));
  const scrollTo = vi.fn();
  vi.stubGlobal("matchMedia", matchMedia);
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/data/notices.json") {
      return Response.json({ version: 1, "generated-at": "", notices: homeNotices(6) });
    }
    return fixtures[path] ? Response.json(fixtures[path]) : new Response(null, { status: 404 });
  }));
  const openingChecks = () => matchMedia.mock.calls.length;
  const hashChange = (hash: string) => act(() => {
    window.history.replaceState(null, "", "/" + hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  render(<App />);
  expect(openingChecks()).toBe(1);
  fireEvent.click(await screen.findByRole("button", { name: /もっと見る/ }));
  expect(window.location.hash).toBe("#news");
  expect(screen.getByText("合成のお知らせ 1")).toBeInTheDocument();
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });

  hashChange("");
  expect(screen.getByRole("heading", { name: "BEYRate" })).toBeInTheDocument();
  expect(openingChecks()).toBe(2);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "auto" });
  hashChange("");
  expect(openingChecks()).toBe(2);
  hashChange("#news");
  expect(screen.getByText("合成のお知らせ 1")).toBeInTheDocument();
  expect(openingChecks()).toBe(2);

  fireEvent.click(screen.getByRole("button", { name: "BEYRate トップへ" }));
  expect(screen.getByRole("heading", { name: "BEYRate" })).toBeInTheDocument();
  expect(openingChecks()).toBe(3);
});
