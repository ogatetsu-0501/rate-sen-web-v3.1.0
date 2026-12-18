import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../../App";
import { loadBattleAnalysisBatches } from "../../features/battle-analysis/battleAnalysisStore";
import { makePublicDocumentFixtures, publicDocumentResponse } from "../../lib/test/fixtures/publicDocuments";

const { observePublicUser } = vi.hoisted(() => ({
  observePublicUser: vi.fn((_listener: (user: User | null) => void) => () => {}),
}));

vi.mock("@public/lib/firebase/auth", () => ({ observePublicUser }));
vi.mock("../../features/battle-analysis/battleAnalysisStore", () => ({
  loadBattleAnalysisBatches: vi.fn(async () => []),
  submitBattleAnalysisBatch: vi.fn(),
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/#battle-analysis");
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  observePublicUser.mockClear();
  vi.mocked(loadBattleAnalysisBatches).mockClear();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function stubPublicResponses() {
  const docs = makePublicDocumentFixtures();
  docs["/data/players.json"].players.push({ "player-id": "synthetic-battle-player", "public-name": "合成ランキング選手", "is-active": true });
  docs["/data/rating-state.json"].players["synthetic-battle-player"] = { rating: 1500, deviation: 350, volatility: 0.06 };
  docs["/data/parts.json"].categories.push({ "type-id": "Bl", name: "合成ブレード", enabled: true, "sort-order": 1 });
  const fetcher = vi.fn(async (path: string) => {
    return publicDocumentResponse(docs, path);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function expectExactlyOnePublicRead(fetcher: ReturnType<typeof stubPublicResponses>) {
  const paths = fetcher.mock.calls.map(([path]) => path).sort();
  expect(paths).toEqual([
    "/data/notices.json", "/data/parts.json", "/data/players.json", "/data/rating-state.json",
    "/data/statistics.json", "/data/tournaments/index.json",
  ]);
}

it("未ログインで分析を直接開いても公開データや対戦履歴は読まず、ランキングへの移動で公開データを取得する", async () => {
  const fetcher = stubPublicResponses();
  render(<App />);
  // 直接遷移では詳細対戦画面の分割チャンクが初回ロードされます。
  expect(await screen.findByRole("button", { name: "ログインへ" }, { timeout: 5000 })).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  expect(loadBattleAnalysisBatches).not.toHaveBeenCalled();

  act(() => window.history.replaceState(null, "", "/#ranking"));
  fireEvent(window, new Event("hashchange"));
  expect(await screen.findByRole("rowheader", { name: "合成ランキング選手" })).toBeInTheDocument();
  expectExactlyOnePublicRead(fetcher);
});

it("分析画面でログイン済みの通知が来れば公開パーツを1回読み、ログアウト後も案内に戻れる", async () => {
  const fetcher = stubPublicResponses();
  render(<App />);
  expect(await screen.findByRole("button", { name: "ログインへ" })).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();

  const publishUser = observePublicUser.mock.lastCall?.[0];
  if (!publishUser) throw new Error("合成のログイン状態通知が設定されていません");
  act(() => publishUser({ uid: "synthetic-battle-sign-in" } as User));
  expect(await screen.findAllByRole("option", { name: "合成ブレード" })).toHaveLength(2);
  await waitFor(() => expect(loadBattleAnalysisBatches).toHaveBeenCalledTimes(1));
  expectExactlyOnePublicRead(fetcher);

  act(() => publishUser(null));
  expect(await screen.findByRole("button", { name: "ログインへ" })).toBeInTheDocument();
  expectExactlyOnePublicRead(fetcher);
});
