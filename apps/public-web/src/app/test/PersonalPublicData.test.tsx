import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import type { User } from "firebase/auth";
import { afterEach, expect, it, vi } from "vitest";
import { deferred } from "@shared/test/fixtures/deferred";
import App from "../../App";
import { makePublicDocumentFixtures, publicDocumentResponse } from "../../lib/test/fixtures/publicDocuments";

const { observePublicUser, loadPersonalScope, setInitialPasswordForLoginId } = vi.hoisted(() => ({
  observePublicUser: vi.fn((_listener: (user: User | null) => void) => () => {}),
  loadPersonalScope: vi.fn(async () => ({
    role: null, visiblePlayers: [{ "management-id": "synthetic", "player-name": "合成選手" }], managedTournaments: [],
  })),
  setInitialPasswordForLoginId: vi.fn(),
}));

vi.mock("@public/lib/firebase/auth", () => ({ observePublicUser, signInWithLoginId: vi.fn(), signOutCurrentUser: vi.fn() }));
vi.mock("@public/lib/personalScope", () => ({ loadPersonalScope }));
vi.mock("../../features/personal-results/initialPassword", () => ({ setInitialPasswordForLoginId }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("マイページで初回設定中の認証通知から公開JSONを一度だけ取得し、紐付け完了まで個人戦績を読まない", async () => {
  vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", "");
  window.history.replaceState(null, "", "/#personal-results");
  const docs = makePublicDocumentFixtures();
  docs["/data/tournaments/index.json"]["publish-revision"] = 7;
  const fetcher = vi.fn(async (path: string) => publicDocumentResponse(docs, path));
  vi.stubGlobal("fetch", fetcher);
  const linking = deferred<void>();
  setInitialPasswordForLoginId.mockReturnValueOnce(linking.promise);
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByRole("heading", { name: "ログイン" }, { timeout: 4000 })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "パスワード未設定の方はこちら" }));
  fireEvent.change(screen.getByLabelText("ログインID"), { target: { value: "synthetic" } });
  for (const label of ["新しいパスワード", "新しいパスワード確認"]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: "synthetic-password" } });
  }
  fireEvent.click(screen.getByRole("button", { name: "パスワードを設定してログイン" }));
  expect(setInitialPasswordForLoginId).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
  const publishUser = observePublicUser.mock.lastCall?.[0];
  if (!publishUser) throw new Error("認証通知が設定されていません");
  const user = { uid: "synthetic" } as User;
  await act(async () => publishUser(user));
  expect(screen.getByRole("heading", { name: "初回パスワード設定" })).toBeInTheDocument();
  expect(loadPersonalScope).not.toHaveBeenCalled();
  await act(async () => linking.resolve());
  expect(await screen.findByRole("heading", { name: "マイページ" })).toBeInTheDocument();
  await waitFor(() => expect(loadPersonalScope).toHaveBeenCalledWith(user, [], 7));
  act(() => publishUser(null));
  expect(screen.getByRole("heading", { name: "ログイン" })).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual([...Object.keys(docs), "/data/statistics.json"].sort());
});

it("マイページでログイン通知を受けるまで公開JSONを取得せず、ログアウトしても重複取得しない", async () => {
  window.history.replaceState(null, "", "/#personal-results");
  const docs = makePublicDocumentFixtures();
  docs["/data/tournaments/index.json"]["publish-revision"] = 7;
  const fetcher = vi.fn(async (path: string) => publicDocumentResponse(docs, path));
  vi.stubGlobal("fetch", fetcher);
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByRole("heading", { name: "ログイン" }, { timeout: 4000 })).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  const publishUser = observePublicUser.mock.lastCall?.[0];
  if (!publishUser) throw new Error("認証通知が設定されていません");
  const user = { uid: "synthetic" } as User;
  await act(async () => publishUser(user));
  expect(screen.getByRole("heading", { name: "マイページ" })).toBeInTheDocument();
  await waitFor(() => expect(loadPersonalScope).toHaveBeenCalledWith(user, [], 7));
  act(() => publishUser(null));
  expect(screen.getByRole("heading", { name: "ログイン" })).toBeInTheDocument();
  expect(fetcher.mock.calls.map(([path]) => path).sort()).toEqual([...Object.keys(docs), "/data/statistics.json"].sort());
});
