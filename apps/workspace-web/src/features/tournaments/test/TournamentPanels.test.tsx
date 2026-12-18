import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminUserSummary } from "@workspace/features/admin-users/types";
import { BlankLeagueTemplatePanel } from "../BlankLeagueTemplatePanel";
import { TournamentManagersPanel } from "../TournamentManagersPanel";

afterEach(cleanup);

describe("大会の空欄総当たり表", () => {
  it("試合数が有効なときだけ作成でき、未生成では印刷を表示しない", () => {
    const create = vi.fn();
    const print = vi.fn();
    const props = { blankLeagueTemplates: [], createBlankLeagueSheets: create, printBlankLeagueSheets: print };
    const { rerender } = render(<BlankLeagueTemplatePanel {...props} hasValidMatchCounts={false} />);
    const createButton = screen.getByRole("button", { name: "総当たり表を作成" }) as HTMLButtonElement;
    expect(createButton.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "A4横で空欄表を印刷" })).not.toBeInTheDocument();
    rerender(<BlankLeagueTemplatePanel {...props} hasValidMatchCounts />);
    fireEvent.click(createButton);
    expect(create).toHaveBeenCalledOnce();
  });
});

describe("大会管理者の設定パネル", () => {
  const admins: AdminUserSummary[] = [
    { uid: "owner", "login-id": "主担当", "player-id": "", enabled: true, role: "super-admin" },
    { uid: "helper", "login-id": "共同担当", "player-id": "", enabled: true, role: "admin" },
    { uid: "inactive", "login-id": "停止中", "player-id": "", enabled: false, role: "admin" },
  ];

  it("有効な候補を表示し、所有者と共同管理者の変更を通知する", () => {
    const ownerChange = vi.fn();
    const managerChange = vi.fn();
    const save = vi.fn(async () => {});
    render(<TournamentManagersPanel
      createdByUid="original" adminUsers={admins} adminUsersError="" editOwnerUid="owner"
      editManagerUids={[]} isBusy={false} onOwnerChange={ownerChange}
      onManagerChange={managerChange} onSave={save}
    />);
    const owners = screen.getByRole("combobox", { name: "主担当の管理者" });
    expect(within(owners).queryByRole("option", { name: /停止中/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "主担当" })).not.toBeInTheDocument();
    fireEvent.change(owners, { target: { value: "helper" } });
    expect(ownerChange).toHaveBeenCalledWith("helper");
    fireEvent.click(screen.getByRole("checkbox", { name: "共同担当" }));
    expect(managerChange).toHaveBeenCalledWith("helper", true);
    fireEvent.click(screen.getByRole("button", { name: "主担当・共同管理者を保存" }));
    expect(save).toHaveBeenCalledOnce();
  });

  it("候補取得に失敗したときは保存できない", () => {
    render(<TournamentManagersPanel
      createdByUid={undefined} adminUsers={admins} adminUsersError="読み込み失敗"
      editOwnerUid="owner" editManagerUids={[]} isBusy={false} onOwnerChange={vi.fn()}
      onManagerChange={vi.fn()} onSave={vi.fn(async () => {})}
    />);
    expect(screen.getByRole("alert").textContent).toBe("読み込み失敗");
    expect((screen.getByRole("button", { name: "主担当・共同管理者を保存" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
