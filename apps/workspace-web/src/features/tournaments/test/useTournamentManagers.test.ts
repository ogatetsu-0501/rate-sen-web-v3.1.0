import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";
import { useTournamentManagers } from "../useTournamentManagers";

vi.mock("@workspace/lib/firebase/adminUsers", () => ({ listAdminUsers: vi.fn() }));

const list = vi.mocked(listAdminUsers);
const admins = [
  { uid: "owner", "login-id": "主担当", "player-id": "", enabled: true, role: "super-admin" },
  { uid: "helper", "login-id": "共同管理者", "player-id": "", enabled: true, role: "admin" },
  { uid: "disabled", "login-id": "無効", "player-id": "", enabled: false, role: "admin" },
] as const;

describe("大会管理者の割り当て", () => {
  beforeEach(() => {
    list.mockReset().mockResolvedValue([...admins]);
  });

  it("通常管理者は一覧を読み込まず保存もしない", async () => {
    const save = vi.fn(async () => {});
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentManagers(false, save, setError));
    await act(async () => { await result.current.saveManagers("t1"); });
    expect(list).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("担当変更の操作が提供されない画面では管理者一覧を読まない", async () => {
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentManagers(true, undefined, setError));
    await act(async () => { await result.current.saveManagers("t1"); });
    expect(list).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  it("所有者の兼任を除いて、有効な管理者の割り当てを保存する", async () => {
    const save = vi.fn(async () => {});
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentManagers(true, save, setError));
    await waitFor(() => expect(result.current.adminUsers).toHaveLength(3));
    act(() => {
      result.current.changeManager("owner", true);
      result.current.changeOwner("owner");
      result.current.changeManager("helper", true);
    });
    expect(result.current.editManagerUids).toEqual(["helper"]);
    await act(async () => { await result.current.saveManagers("t1"); });
    expect(save).toHaveBeenCalledWith({
      "tournament-id": "t1", "owner-uid": "owner", "manager-uids": ["helper"],
    });
  });

  it("保存関数が画面更新で新しくなっても、管理者一覧を取り直さず最新の関数で保存する", async () => {
    const initialSave = vi.fn(async () => {});
    const currentSave = vi.fn(async () => {});
    const setError = vi.fn();
    const { result, rerender } = renderHook(
      ({ save }) => useTournamentManagers(true, save, setError),
      { initialProps: { save: initialSave } },
    );
    await waitFor(() => expect(result.current.adminUsers).toHaveLength(3));
    act(() => { result.current.changeOwner("owner"); });
    await act(async () => { rerender({ save: currentSave }); });
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => { await result.current.saveManagers("t1"); });
    expect(initialSave).not.toHaveBeenCalled();
    expect(currentSave).toHaveBeenCalledExactlyOnceWith({
      "tournament-id": "t1", "owner-uid": "owner", "manager-uids": [],
    });
  });

  it("無効な管理者の選択は保存前に拒否する", async () => {
    const save = vi.fn(async () => {});
    const setError = vi.fn();
    const { result } = renderHook(() => useTournamentManagers(true, save, setError));
    await waitFor(() => expect(result.current.adminUsers).toHaveLength(3));
    act(() => { result.current.changeOwner("disabled"); });
    await act(async () => { await result.current.saveManagers("t1"); });
    expect(save).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith("主担当・共同管理者は有効な管理者アカウントから選択してください。");
  });
});

it("別の大会へ切り替えたら古い保存失敗は表示せず、現在の空の失敗は案内する", async () => {
  let rejectOld!: (error: Error) => void;
  const old = new Promise<void>((_, reject) => { rejectOld = reject; });
  const save = vi.fn(async () => {}).mockReturnValueOnce(old).mockRejectedValueOnce(new Error(" "));
  const setError = vi.fn();
  list.mockReset().mockResolvedValue([...admins]);
  const { result } = renderHook(() => useTournamentManagers(true, save, setError));
  await waitFor(() => expect(result.current.adminUsers).toHaveLength(3));
  const fixture = (id: string) => ({
    "tournament-id": id, "owner-uid": "owner", "manager-uids": ["helper"],
  }) as TournamentRecord;
  act(() => { result.current.resetManagers(fixture("old")); });
  let pending!: Promise<void>;
  act(() => { pending = result.current.saveManagers("old"); });
  expect(save).toHaveBeenCalledOnce();

  act(() => { result.current.resetManagers(fixture("now")); });
  setError.mockClear();
  await act(async () => { rejectOld(new Error("以前の大会の失敗")); await pending; });
  expect(setError).not.toHaveBeenCalled();
  await act(async () => { await result.current.saveManagers("now"); });
  expect(setError).toHaveBeenLastCalledWith("大会の管理者を変更できませんでした。");
  expect(save).toHaveBeenLastCalledWith({ "tournament-id": "now", "owner-uid": "owner", "manager-uids": ["helper"] });
});

it("管理者一覧の失敗理由が空でも読み込みエラーを表示する", async () => {
  list.mockReset().mockRejectedValue(new Error(""));
  const { result } = renderHook(() => useTournamentManagers(true, vi.fn(), vi.fn()));
  await waitFor(() => expect(result.current.adminUsersError).toBe("管理者アカウントを読み込めませんでした。"));
});

it("管理者欄から別画面へ移った後には、元の大会の失敗を表示しない", async () => {
  let respond!: (error: Error) => void;
  const wait = new Promise<void>((_, reject) => { respond = reject; });
  const save = vi.fn(() => wait);
  const setError = vi.fn();
  list.mockReset().mockResolvedValue([...admins]);
  const { result, rerender } = renderHook(
    ({ scope }) => useTournamentManagers(true, save, setError, scope),
    { initialProps: { scope: "edit:fixture" } },
  );
  await waitFor(() => expect(result.current.adminUsers).toHaveLength(3));
  act(() => result.current.changeOwner("owner"));
  let pending!: Promise<void>;
  act(() => { pending = result.current.saveManagers("fixture"); });
  rerender({ scope: "create:" });
  setError.mockClear();
  await act(async () => { respond(new Error("元の画面の合成エラー")); await pending; });
  expect(setError).not.toHaveBeenCalled();
  expect(list).toHaveBeenCalledOnce();
});
