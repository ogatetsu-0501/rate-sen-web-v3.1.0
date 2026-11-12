import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { TournamentsView } from "../TournamentsView";
import type { TournamentManagersUpdateInput } from "../types";

/** 一覧取得はモックし、UIDを選択した時の入力値だけを検証します。 */
vi.mock("@workspace/lib/firebase/adminUsers", () => ({
  listAdminUsers: vi.fn(async () => [
    { uid: "original", "login-id": "original", role: "admin", enabled: true },
    { uid: "lead", "login-id": "lead", role: "admin", enabled: true },
    { uid: "cohost-1", "login-id": "cohost-1", role: "admin", enabled: true },
    { uid: "cohost-2", "login-id": "cohost-2", role: "admin", enabled: true },
    { uid: "disabled", "login-id": "disabled", role: "admin", enabled: false },
  ]),
}));

const tournament: TournamentRecord = {
  "tournament-id": "sample",
  "tournament-name": "共同主催大会",
  "created-by-uid": "original",
  "owner-uid": "original",
  "manager-uids": [],
  "held-on": "2026-11-12",
  "participant-ids": ["p1", "p2"],
  "preliminary-league-count": 1,
  "preliminary-match-count": 1,
  "finals-advance-mode": "standard",
  "preliminary-groups": { A: ["p1", "p2"] },
  "group-janken-orders": {},
  "confirmed-preliminary-rankings": {},
  "preliminary-finalized-at": "",
  "placement-player-ids": [],
  "bey-entries": {},
  "finalized-at": "",
  "created-at": "2026-11-12",
  "updated-at": "2026-11-12",
  revision: 1,
};

const bundles: TournamentBundle[] = [{ tournament, matches: [] }];

describe("大会の管理者設定", () => {
  it("スーパー管理者が主担当を変更して複数の共同管理者を登録できる", async () => {
    const onUpdateManagers = vi.fn(async (_input: TournamentManagersUpdateInput) => {});
    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={bundles}
        isBusy={false}
        isSuperAdmin
        onUpdateManagers={onUpdateManagers}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    const leadSelect = await screen.findByLabelText("主担当の管理者");
    await waitFor(() => expect(screen.getByRole("option", { name: "lead（管理者）" })).toBeInTheDocument());
    fireEvent.change(leadSelect, { target: { value: "lead" } });
    fireEvent.click(screen.getByLabelText("cohost-1"));
    fireEvent.click(screen.getByLabelText("cohost-2"));
    fireEvent.click(screen.getByRole("button", { name: "主担当・共同管理者を保存" }));

    await waitFor(() => expect(onUpdateManagers).toHaveBeenCalledWith({
      "tournament-id": "sample",
      "owner-uid": "lead",
      "manager-uids": ["cohost-1", "cohost-2"],
    }));
    expect(screen.getByText(/登録者UID：original/)).toBeInTheDocument();
    expect(screen.queryByLabelText("disabled")).not.toBeInTheDocument();
  });

  it("通常管理者には主担当・共同管理者の割り当て画面を表示しない", () => {
    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={bundles}
        isBusy={false}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );
    expect(screen.queryByLabelText("大会の管理者設定")).not.toBeInTheDocument();
  });
});
