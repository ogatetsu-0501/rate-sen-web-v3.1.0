import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { AdminUserSummary } from "@workspace/features/admin-users/types";
import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";
import { useTournamentManagers } from "../useTournamentManagers";

vi.mock("@workspace/lib/firebase/adminUsers", () => ({ listAdminUsers: vi.fn() }));

const manager = (id: string): AdminUserSummary => ({ uid: id, "login-id": id, "player-id": id, role: "admin", enabled: true });

it("管理者候補は表示権限が戻ってから再読込し、完了まで以前の一覧や案内を出さない", async () => {
  let fail!: (error: Error) => void;
  let load!: (users: AdminUserSummary[]) => void;
  const read = vi.mocked(listAdminUsers)
    .mockResolvedValueOnce([manager("fixture-old")])
    .mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; }))
    .mockReturnValueOnce(new Promise(resolve => { load = resolve; }));
  const update = vi.fn(async () => {});
  const setError = vi.fn();
  const { result, rerender } = renderHook(({ isSuperAdmin, scope }) =>
    useTournamentManagers(isSuperAdmin, update, setError, scope), { initialProps: { isSuperAdmin: true, scope: "first" } });
  await waitFor(() => expect(result.current.adminUsers).toEqual([manager("fixture-old")]));

  rerender({ isSuperAdmin: true, scope: "second" });
  expect(result.current.adminUsers).toEqual([manager("fixture-old")]);
  expect(read).toHaveBeenCalledTimes(1);

  rerender({ isSuperAdmin: false, scope: "second" });
  expect(result.current.adminUsers).toEqual([]);
  rerender({ isSuperAdmin: true, scope: "second" });
  expect(result.current.adminUsers).toEqual([]);
  expect(result.current.adminUsersError).toBe("");
  await act(async () => fail(new Error("前回の合成失敗")));
  expect(result.current.adminUsers).toEqual([]);
  expect(result.current.adminUsersError).toBe("前回の合成失敗");

  rerender({ isSuperAdmin: false, scope: "second" });
  expect(result.current.adminUsersError).toBe("");
  rerender({ isSuperAdmin: true, scope: "second" });
  expect(result.current.adminUsers).toEqual([]);
  expect(result.current.adminUsersError).toBe("");
  await act(async () => load([manager("fixture-current")]));
  expect(result.current.adminUsers).toEqual([manager("fixture-current")]);
  expect(result.current.adminUsersError).toBe("");
  expect(read).toHaveBeenCalledTimes(3);
  expect(update).not.toHaveBeenCalled();
});
