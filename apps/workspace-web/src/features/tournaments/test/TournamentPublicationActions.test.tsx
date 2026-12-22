import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { TournamentsView } from "../TournamentsView";

/** 既存大会を選んだ状態で、保存と公開が別のサーバー処理を呼ぶことを検証します。 */
function tournamentBundle(finalized = true): TournamentBundle {
  const tournament: TournamentRecord = {
    "tournament-id": "t1",
    "tournament-name": "テスト大会",
    "created-by-uid": "admin-a",
    "owner-uid": "admin-a",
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
    "finalized-at": finalized ? "2026-11-12T10:00:00Z" : "",
    "created-at": "2026-11-12T08:00:00Z",
    "updated-at": "2026-11-12T10:00:00Z",
    revision: 1,
  };
  return { tournament, matches: [] };
}

describe("管理用の保存・最終公開ボタン", () => {
  beforeEach(() => {
    // 試合構造変更の確認ダイアログはテストでは常に承認します。
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("保存はFirestore保存だけ、公開はフォーム保存後の公開APIを呼ぶ", async () => {
    const bundle = tournamentBundle();
    const onUpdate = vi.fn(async () => bundle);
    const onSaveManaged = vi.fn(async () => {});
    const onPublishManaged = vi.fn(async () => {});

    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={[bundle]}
        isBusy={false}
        publicationEnabled
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={onUpdate}
        onSaveManaged={onSaveManaged}
        onPublishManaged={onPublishManaged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "大会情報を保存" }));
    await waitFor(() => expect(onSaveManaged).toHaveBeenCalledWith(bundle));
    expect(onPublishManaged).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /公開情報を更新/ }));
    await waitFor(() => expect(onPublishManaged).toHaveBeenCalledWith(bundle));
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it("未確定大会には公開更新ボタンを押せない", () => {
    const bundle = tournamentBundle(false);
    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={[bundle]}
        isBusy={false}
        publicationEnabled
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => bundle)}
        onSaveManaged={vi.fn(async () => {})}
        onPublishManaged={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByRole("button", { name: /公開情報を更新/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "大会情報を保存" })).not.toBeDisabled();
  });

  it("クラウドと端末の大会原稿が異なる場合は公開・保存を停止する", () => {
    const bundle = tournamentBundle();
    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={[bundle]}
        isBusy={false}
        publicationEnabled
        managedConflictIds={["t1"]}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => bundle)}
        onSaveManaged={vi.fn(async () => {})}
        onPublishManaged={vi.fn(async () => {})}
        onRestoreManaged={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByRole("button", { name: "大会情報を保存" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /公開情報を更新/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Firestoreの大会原稿を読み込む" })).toBeInTheDocument();
  });
});
