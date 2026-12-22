import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublishView } from "../PublishView";

const { previewMigration, applyMigration } = vi.hoisted(() => ({
  previewMigration: vi.fn(),
  applyMigration: vi.fn(),
}));

// Firebase Functionsはモックし、実際のFirestoreや公開Hostingは変更しません。
vi.mock("@workspace/lib/firebase/tournamentPublication", () => ({
  previewLegacyTournamentMigrationFromCloud: previewMigration,
  applyLegacyTournamentMigrationFromCloud: applyMigration,
  recoverTournamentPublicationFromCloud: vi.fn(),
}));

const preview = {
  "tournament-count": 2,
  "existing-record-count": 0,
  "legacy-index-hash": "test-hash",
  months: ["2026-10", "2026-11"],
  totals: {
    "tournament-count": 2,
    "participant-entry-count": 4,
    "completed-match-count": 2,
    "bey-entry-count": 2,
    "score-total": 12,
  },
  "month-summaries": [
    {
      month: "2026-10",
      "tournament-count": 1,
      "participant-entry-count": 2,
      "completed-match-count": 1,
      "bey-entry-count": 1,
      "score-total": 6,
    },
    {
      month: "2026-11",
      "tournament-count": 1,
      "participant-entry-count": 2,
      "completed-match-count": 1,
      "bey-entry-count": 1,
      "score-total": 6,
    },
  ],
};

/** スーパー管理者の公開管理画面を旧公開ボタン無しで表示します。 */
function renderPublication() {
  render(
    <PublishView
      isBusy={false}
      publicationEnabled={true}
      partsDirty={false}
      finalizedTournamentCount={2}
      statisticsGeneratedAt=""
      statisticsIsCurrent={false}
      onPublish={vi.fn(async () => {})}
      onRepublishTournaments={vi.fn(async () => {})}
    />,
  );
}

describe("旧大会移行プレビューと明示承認", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("プレビューだけではFirestore移行処理を呼び出さない", async () => {
    previewMigration.mockResolvedValue(preview);
    renderPublication();

    fireEvent.click(screen.getByRole("button", { name: "旧大会の移行プレビュー" }));

    await waitFor(() => expect(screen.getByText(/対象: 2大会/)).toBeInTheDocument());
    expect(screen.getByText(/2026-10: 1大会/)).toBeInTheDocument();
    expect(screen.getByText(/2026-11: 1大会/)).toBeInTheDocument();
    expect(applyMigration).not.toHaveBeenCalled();
  });

  it("プレビュー後の確認ダイアログが承認された場合だけ移行する", async () => {
    previewMigration.mockResolvedValue(preview);
    applyMigration.mockResolvedValue({ "migration-complete": true, "tournament-count": 2 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPublication();

    fireEvent.click(screen.getByRole("button", { name: "旧大会の移行プレビュー" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /照合結果を承認してFirestoreへ移行/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /照合結果を承認してFirestoreへ移行/ }));

    await waitFor(() => expect(applyMigration).toHaveBeenCalledWith(preview));
    expect(screen.getByText(/2件のFirestore移行が完了/)).toBeInTheDocument();
  });

  it("移行承認が取り消された場合は書き込みを行わない", async () => {
    previewMigration.mockResolvedValue(preview);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPublication();

    fireEvent.click(screen.getByRole("button", { name: "旧大会の移行プレビュー" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /照合結果を承認してFirestoreへ移行/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /照合結果を承認してFirestoreへ移行/ }));

    expect(applyMigration).not.toHaveBeenCalled();
  });
});
