import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as rankings from "@public/lib/competitionRanking";
import App from "../../App";
import { makePublicDocumentFixtures } from "../../lib/test/fixtures/publicDocuments";

vi.mock("@public/lib/firebase/auth", () => ({
  observePublicUser: () => () => {},
}));

let fixtures: ReturnType<typeof makePublicDocumentFixtures>;

beforeEach(() => {
  fixtures = makePublicDocumentFixtures();
});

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

it("公開ランキングはメニュー開閉と更新待ちで順位を再計算せず、受信後はレートを反映する", async () => {
  window.history.replaceState(null, "", "/#ranking");
  vi.stubGlobal("scrollTo", vi.fn());
  const recalculate = vi.spyOn(rankings, "competitionRanking");
  const ratingDocument = fixtures["/data/rating-state.json"];
  ratingDocument.players = Object.fromEntries(Array.from({ length: 200 }, (_, index) => [
    `fixture-${index}`, { rating: 2000 - index, deviation: 200, volatility: 0.06 },
  ]));
  const ratingRefresh = whenResponse();
  let isRefreshingRatings = false;
  const fetcher = vi.fn(async (path: string) => {
    if (isRefreshingRatings && path === "/data/rating-state.json") return ratingRefresh.pending;
    return fixtures[path] ? Response.json(fixtures[path]) : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  const table = await screen.findByRole("table");
  if (!(table instanceof HTMLTableElement)) throw new Error("ランキング表が見つかりません。");
  // 200行のアクセシブル名を毎回計算せず、順序はテーブル自身の行で確認する。
  const siteHeader = screen.getByRole("button", { name: "メニューを開く" }).closest("header");
  if (!siteHeader) throw new Error("サイトのヘッダーが見つかりません。");
  const header = within(siteHeader);
  const oldFirstRow = table.rows[1];
  expect(within(oldFirstRow).getByRole("rowheader", { name: "fixture-0" })).toBeInTheDocument();
  expect(within(oldFirstRow).getByText("2000")).toBeInTheDocument();
  expect(table.rows).toHaveLength(201);
  const initialCalculations = recalculate.mock.calls.length;
  expect(initialCalculations).toBeGreaterThan(0);
  const initialRequests = fetcher.mock.calls.length;

  try {
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(header.getByRole("button", { name: "メニューを開く" }));
      expect(header.getByRole("button", { name: "メニューを閉じる" })).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(header.getByRole("button", { name: "メニューを閉じる" }));
    }
    expect(recalculate).toHaveBeenCalledTimes(initialCalculations);
    expect(fetcher).toHaveBeenCalledTimes(initialRequests);
    expect(table.rows[1]).toBe(oldFirstRow);

    isRefreshingRatings = true;
    fireEvent.click(header.getByRole("button", { name: "公開データを更新" }));
    expect(header.getByRole("button", { name: "公開データを更新中" })).toBeDisabled();
    expect(recalculate).toHaveBeenCalledTimes(initialCalculations);
    expect(within(oldFirstRow).getByText("2000")).toBeInTheDocument();

    const promoted = "fixture-199";
    await act(async () => {
      ratingRefresh.finish(Response.json({
        ...ratingDocument,
        players: { ...ratingDocument.players, [promoted]: { ...ratingDocument.players[promoted], rating: 2200 } },
      }));
    });
    expect(recalculate).toHaveBeenCalledTimes(initialCalculations + 1);
    const firstRow = table.rows[1];
    expect(within(firstRow).getByRole("rowheader")).toHaveTextContent(promoted);
    expect(within(firstRow).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["1", "2200", "—"]);
  } finally {
    await act(async () => { ratingRefresh.finish(new Response(null, { status: 503 })); });
  }
});
