import { deferred } from "@shared/test/fixtures/deferred";
import { StrictMode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as notices from "@shared/notices";
import App from "../../App";
import { makePublicDocumentFixtures, publicDocumentResponse } from "../../lib/test/fixtures/publicDocuments";

vi.mock("@public/lib/firebase/auth", () => ({
  observePublicUser: () => () => {},
}));

let fixtures: ReturnType<typeof makePublicDocumentFixtures>;

beforeEach(() => {
  fixtures = makePublicDocumentFixtures();
});


afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("お知らせの初回読込失敗は空の一覧と区別し、その場で再試行できる", async () => {
  window.history.replaceState(null, "", "/#news");
  let current = deferred<Response>();
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/data/notices.json") return current.promise;
    return publicDocumentResponse(fixtures, path);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  try {
    expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
    expect(screen.queryByText("お知らせはまだありません。")).not.toBeInTheDocument();

    await act(async () => { current.resolve(new Response(null, { status: 503 })); });
    expect(screen.getByRole("alert")).toHaveTextContent("503");
    expect(screen.queryByText("お知らせはまだありません。")).not.toBeInTheDocument();

    current = deferred<Response>();
    fireEvent.click(screen.getByRole("button", { name: "読み込みを再試行" }));
    expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => { current.resolve(Response.json(fixtures["/data/notices.json"])); });
    expect(await screen.findByText("お知らせはまだありません。")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/data/notices.json", "/data/notices.json"]);
  } finally {
    await act(async () => { current.resolve(new Response(null, { status: 503 })); });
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
    return publicDocumentResponse(fixtures, path);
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

const siteLinks = [
  ["#terms", "利用規約", "TERMS OF USE"],
  ["#privacy", "プライバシーポリシー", "PRIVACY POLICY"],
  ["#about", "このサイトについて", "ABOUT THIS SITE"],
  ["#contact", "お問い合わせ", "CONTACT"],
] as const;

function expectSiteLinks() {
  const navigation = screen.getByRole("navigation", { name: "サイト情報" });
  const links = within(navigation).getAllByRole("link");
  expect(links.map((link) => [link.getAttribute("href"), link.textContent]))
    .toEqual(siteLinks.map(([href, label]) => [href, label]));
}

it.each(siteLinks)("サイト情報 %s はリンクと同じ見出しを通信なしで表示する", async (href, label, eyebrow) => {
  window.history.replaceState(null, "", "/" + href);
  vi.stubGlobal("scrollTo", vi.fn());
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  const region = await screen.findByRole("region", { name: label });
  expect(within(region).getByRole("heading", { level: 1, name: label })).toBeInTheDocument();
  expect(within(region).getByText(eyebrow)).toBeInTheDocument();
  expectSiteLinks();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["元の履歴", "別のトップ履歴", "直接ハッシュ", "APIなし"])(
  "お知らせから元の履歴に戻った場合だけボタンへ戻る（%s）",
  async (mode) => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    vi.stubGlobal("scrollTo", vi.fn());
    let entryKey = "origin";
    if (mode !== "APIなし") {
      vi.stubGlobal("navigation", { get currentEntry() { return { key: entryKey }; } });
    }
    window.history.replaceState({ existing: "keep" }, "", "/");
    vi.stubGlobal("fetch", vi.fn(async (path: string) => path === "/data/notices.json"
      ? Response.json({ version: 1, "generated-at": "", notices: homeNotices(6) })
      : publicDocumentResponse(fixtures, path)));
    render(<App />);
    const source = await screen.findByRole("button", { name: /もっと見る/ });
    if (mode === "直接ハッシュ") {
      await act(async () => { window.location.hash = "#news"; });
    } else {
      source.focus();
      fireEvent.click(source, { detail: 0 });
    }
    entryKey = "news";
    await screen.findByRole("heading", { name: "お知らせ", level: 1 });
    entryKey = mode === "別のトップ履歴" ? "different-home" : "origin";
    window.history.back();
    const returned = await screen.findByRole("button", { name: /もっと見る/ });
    if (mode === "元の履歴") expect(returned).toHaveFocus();
    else expect(returned).not.toHaveFocus();
    expect(window.history.state).toEqual({ existing: "keep" });

    if (mode === "元の履歴") {
      entryKey = "news";
      window.history.forward();
      await screen.findByRole("heading", { name: "お知らせ", level: 1 });
      entryKey = "origin";
      window.history.back();
      expect(await screen.findByRole("button", { name: /もっと見る/ })).not.toHaveFocus();
    }
  },
);

it("トップのメニュー開閉でお知らせを並べ直さず、通信後の内容には追従する", async () => {
  const sortNotices = vi.spyOn(notices, "sortNotices");
  const response = deferred<Response>();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/data/notices.json") return response.promise;
    return publicDocumentResponse(fixtures, path);
  }));

  render(<App />);
  expect(screen.getByText("お知らせはまだありません。")).toBeInTheDocument();
  expectSiteLinks();
  const initialSorts = sortNotices.mock.calls.length;

  try {
    fireEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
    expect(screen.getByRole("button", { name: "メニューを閉じる" })).toHaveAttribute("aria-expanded", "true");
    expect(sortNotices).toHaveBeenCalledTimes(initialSorts);
    fireEvent.click(screen.getByRole("button", { name: "メニューを閉じる" }));
    expect(sortNotices).toHaveBeenCalledTimes(initialSorts);
  } finally {
    await act(async () => {
      response.resolve(Response.json({ version: 1, "generated-at": "", notices: homeNotices(6) }));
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
    return publicDocumentResponse(fixtures, path);
  }));
  const openingChecks = () => matchMedia.mock.calls.length;
  const hashChange = (hash: string) => act(() => {
    window.history.replaceState(null, "", "/" + hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  render(<App />);
  expect(openingChecks()).toBe(1);
  expect(screen.getByRole("heading", { name: "お知らせ", level: 2 })).toHaveAttribute("id", "news-title");
  fireEvent.click(await screen.findByRole("button", { name: /もっと見る/ }));
  expect(window.location.hash).toBe("#news");
  expect(screen.getByRole("heading", { name: "お知らせ", level: 1 })).toHaveAttribute("id", "news-page-title");
  expect(screen.getByText("合成のお知らせ 1")).toBeInTheDocument();
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });

  hashChange("");
  expect(screen.getByRole("heading", { name: "BEYRate" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "お知らせ", level: 2 })).toHaveAttribute("id", "news-title");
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

it("最新大会の詳細だけが失敗しても順位を表示し、画面更新で前回比を復元する", async () => {
  window.history.replaceState(null, "", "/#ranking");
  const id = "fixture-ranking-recovery";
  const month = "2026-04";
  const heldOn = "2026-04-11";
  const assetPath = `/data/tournaments/${month}/${id}.json`;
  const participants = ["9001", "9002"];
  const tournament = {
    "tournament-id": id, "tournament-name": "合成大会", "held-on": heldOn, month,
    "participant-ids": participants, "top-four": [], "asset-path": assetPath,
  };
  fixtures["/data/tournaments/index.json"].tournaments = [tournament];
  fixtures["/data/rating-state.json"]["last-tournament-id"] = id;
  fixtures["/data/rating-state.json"].players = {
    "9001": { rating: 1520, deviation: 200, volatility: 0.06 },
    "9002": { rating: 1500, deviation: 200, volatility: 0.06 },
  };
  const detail = {
    version: 2, revision: 1, "tournament-id": id, "tournament-name": tournament["tournament-name"], "held-on": heldOn,
    "public-data": {
      "tournament-name": tournament["tournament-name"], "held-on": heldOn, "participant-ids": participants, matches: [],
      ratings: [
        { "player-id": "9001", rating: 1520, "rating-change": 20 },
        { "player-id": "9002", rating: 1500, "rating-change": 0 },
      ],
    },
    "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
  };
  const recovery = deferred<Response>();
  let recovering = false;
  const fetcher = vi.fn(async (path: string) => {
    if (path === assetPath) return recovering ? recovery.promise : new Response(null, { status: 503 });
    return publicDocumentResponse(fixtures, path);
  });
  vi.stubGlobal("fetch", fetcher);

  render(<App />);
  try {
    const table = await screen.findByRole("table");
    const rows = () => within(table).getAllByRole("row").slice(1);
    const standing = () => rows().map(row => [
      within(row).getByRole("rowheader").textContent,
      ...within(row).getAllByRole("cell").slice(0, 2).map(cell => cell.textContent),
    ]);
    const expectedStanding = [["9001", "1", "1520"], ["9002", "2", "1500"]];
    expect(standing()).toEqual(expectedStanding);
    expect(rows().map(row => within(row).getByText("未取得").textContent)).toEqual(["未取得", "未取得"]);
    expect(screen.getByRole("status")).toHaveTextContent("最新大会の前回比を取得できませんでした");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    recovering = true;
    fireEvent.click(screen.getByRole("button", { name: "公開データを更新" }));
    expect(screen.getByRole("button", { name: "公開データを更新中" })).toBeDisabled();
    expect(standing()).toEqual(expectedStanding);
    expect(screen.getByRole("status")).toHaveTextContent("最新大会の前回比を取得できませんでした");

    await act(async () => { recovery.resolve(Response.json(detail)); });
    expect(standing()).toEqual(expectedStanding);
    expect(within(rows()[0]).getByText("↑ +20")).toBeInTheDocument();
    expect(within(rows()[1]).getByText("—")).toBeInTheDocument();
    expect(within(table).queryByText("未取得")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "公開データを更新" })).toBeEnabled();

    const requestedPaths = fetcher.mock.calls.map(([path]) => path);
    const expectedBatch = [...Object.keys(fixtures), "/data/statistics.json", assetPath];
    expect(requestedPaths.toSorted()).toEqual([...expectedBatch, ...expectedBatch].sort());
  } finally {
    await act(async () => { recovery.resolve(new Response(null, { status: 503 })); });
  }
});

it.each(["league-guide", "terms", "privacy", "about", "contact"])(
  "静的ページ #%s では公開JSONを取らず、ランキングへ移動したときだけ読み込む",
  async (page) => {
    window.history.replaceState(null, "", "/#" + page);
    vi.stubGlobal("scrollTo", vi.fn());
    const response = deferred<Response>();
    const fetcher = vi.fn(async (path: string) => {
      if (path === "/data/players.json") return response.promise;
      return publicDocumentResponse(fixtures, path);
    });
    vi.stubGlobal("fetch", fetcher);

    const navigate = (hash: string) => act(() => {
      window.history.replaceState(null, "", "/" + hash);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });

    render(<StrictMode><App /></StrictMode>);
    try {
      await act(async () => {});
      expect(fetcher).not.toHaveBeenCalled();

      navigate("#ranking");
      expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
      expect(screen.queryByText("ランキングデータはまだありません。")).not.toBeInTheDocument();
      const requested = [...Object.keys(fixtures), "/data/statistics.json"].sort();
      expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual(requested);

      navigate("#" + page);
      navigate("#ranking");
      expect(screen.getByRole("status")).toHaveTextContent("公開データを読み込んでいます");
      await act(async () => { response.resolve(Response.json(fixtures["/data/players.json"])); });
      expect(screen.getByText("ランキングデータはまだありません。")).toBeInTheDocument();

      navigate("#" + page);
      navigate("#ranking");
      expect(screen.getByText("ランキングデータはまだありません。")).toBeInTheDocument();
      expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual(requested);
    } finally {
      await act(async () => { response.resolve(new Response(null, { status: 503 })); });
    }
  },
);

it("全画面メニューを開いた間だけ本文とフッターを操作対象から外す", () => {
  window.history.replaceState(null, "", "/#terms");
  vi.stubGlobal("fetch", vi.fn());
  render(<App />);
  const main = screen.getByRole("main");
  const footer = screen.getByRole("contentinfo");
  const trigger = screen.getByRole("button", { name: "メニューを開く" });
  for (const element of [main, footer]) expect(element).not.toHaveAttribute("inert");
  fireEvent.click(trigger);
  for (const element of [main, footer]) expect(element).toHaveAttribute("inert");
  expect(trigger.closest("[inert]")).toBeNull();
  fireEvent.keyDown(window, { key: "Escape" });
  for (const element of [main, footer]) expect(element).not.toHaveAttribute("inert");
  expect(trigger).toHaveFocus();
});

it("ツール初回は名簿だけを読み、形式エラーでも空の総当たり表を使えて再試行できる", async () => {
  window.history.replaceState(null, "", "/#tools");
  const fetcher = vi.fn(async (path: string) => publicDocumentResponse(fixtures, path))
    .mockResolvedValueOnce(Response.json({ players: null }));
  vi.stubGlobal("fetch", fetcher);
  render(<StrictMode><App /></StrictMode>);
  expect((await screen.findByRole("alert")).closest(".no-guest-tool-print")).toHaveTextContent("公開選手一覧");
  expect(screen.getByText("空の総当たり表を作成")).toBeInTheDocument();
  expect(screen.queryByLabelText("選手を検索")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "選手一覧を再試行" }));
  expect(await screen.findByLabelText("選手を検索")).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/data/players.json", "/data/players.json"]);
});

it("名簿待ちのツールからランキングに移ると名簿だけ共有し全体を取得する", async () => {
  window.history.replaceState(null, "", "/#tools");
  const delayed = deferred<Response>();
  const fetcher = vi.fn(async (path: string) => path === "/data/players.json" ? delayed.promise : publicDocumentResponse(fixtures, path));
  vi.stubGlobal("fetch", fetcher);
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByText("空の総当たり表を作成")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByText("選手一覧を読み込んでいます…").closest(".no-guest-tool-print")).not.toBeNull();
  act(() => {
    window.history.replaceState(null, "", "/#ranking");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await act(async () => { delayed.resolve(Response.json(fixtures["/data/players.json"])); });
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(new Set(fetcher.mock.calls.map(([path]) => path)).size).toBe(6);
});

it("ランキングでお知らせの取得が失敗してもツールは選手一覧だけを取得する", async () => {
  window.history.replaceState(null, "", "/#ranking");
  const fetcher = vi.fn(async (path: string) => path === "/data/notices.json"
    ? new Response(null, { status: 503 })
    : publicDocumentResponse(fixtures, path));
  vi.stubGlobal("fetch", fetcher);
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(6);
  act(() => {
    window.history.replaceState(null, "", "/#tools");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(await screen.findByLabelText("選手を検索")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetcher.mock.calls.map(([path]) => path).slice(6)).toEqual(["/data/players.json"]);
});

it("鮮度内の公開キャッシュがあるツール初回は名簿を再取得しない", async () => {
  const fetcher = vi.fn(async (path: string) => publicDocumentResponse(fixtures, path));
  vi.stubGlobal("fetch", fetcher);
  const { readPublicDataCache, refreshPublicData } = await import("../../lib/publicData");
  await refreshPublicData();
  expect(fetcher).toHaveBeenCalledTimes(6);
  const saved = readPublicDataCache();
  expect(saved).not.toBeNull();
  fetcher.mockClear();
  window.history.replaceState(null, "", "/#tools");
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByLabelText("選手を検索")).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  expect(readPublicDataCache()).toEqual(saved);
});

it("お知らせ読込中のトップ移動は同じ通信を共有し、全体更新後の一覧に戻っても再取得しない", async () => {
  window.history.replaceState(null, "", "/#news");
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  vi.stubGlobal("scrollTo", vi.fn());
  const pending = deferred<Response>();
  const fetcher = vi.fn(async (path: string) => path === "/data/notices.json"
    ? pending.promise : publicDocumentResponse(fixtures, path));
  vi.stubGlobal("fetch", fetcher);
  render(<StrictMode><App /></StrictMode>);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(["/data/notices.json"]);
  act(() => {
    window.history.replaceState(null, "", "/");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await act(async () => {
    pending.resolve(Response.json({ version: 1, "generated-at": "", notices: homeNotices(6) }));
  });
  expect(screen.getByText("合成のお知らせ 6")).toBeInTheDocument();
  expect(screen.queryByText("合成のお知らせ 1")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /もっと見る/ }));
  expect(screen.getByText("合成のお知らせ 1")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(new Set(fetcher.mock.calls.map(([path]) => path)).size).toBe(6);
});

it("一覧だけを取得した後もヘッダー更新は全体を読み、古い一覧を残して新しい内容へ切り替える", async () => {
  window.history.replaceState(null, "", "/#news");
  const delayed = deferred<Response>();
  const fetcher = vi.fn(async (path: string) => path === "/data/notices.json"
    ? delayed.promise : publicDocumentResponse(fixtures, path))
    .mockResolvedValueOnce(Response.json({ version: 1, "generated-at": "", notices: homeNotices(1) }));
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  expect(await screen.findByText("合成のお知らせ 1")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "公開データを更新" }));
  expect(screen.getByRole("button", { name: "公開データを更新中" })).toBeDisabled();
  expect(screen.getByText("合成のお知らせ 1")).toBeInTheDocument();
  await act(async () => {
    delayed.resolve(Response.json({ version: 1, "generated-at": "", notices: homeNotices(2) }));
  });
  expect(screen.getByText("合成のお知らせ 2")).toBeInTheDocument();
  expect(new Set(fetcher.mock.calls.slice(1).map(([path]) => path)).size).toBe(6);
  expect(fetcher).toHaveBeenCalledTimes(7);
});
