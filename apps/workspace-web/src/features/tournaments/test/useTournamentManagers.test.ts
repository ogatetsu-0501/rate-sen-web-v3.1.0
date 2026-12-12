import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
