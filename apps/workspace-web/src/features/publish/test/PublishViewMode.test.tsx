import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PublishView } from "../PublishView";

/** 公開モード別のUIだけを確認し、Firebaseの実データは変更しません。 */
function renderPublishView(publicationEnabled: boolean) {
  render(
    <PublishView
      isBusy={false}
      publicationEnabled={publicationEnabled}
      partsDirty={false}
      finalizedTournamentCount={1}
      statisticsGeneratedAt="2026-11-13"
      statisticsIsCurrent={true}
      onPublish={vi.fn(async () => {})}
      onRepublishTournaments={vi.fn(async () => {})}
    />,
  );
}

describe("公開管理画面のモード切替", () => {
  it("新方式では旧Hosting直接公開ボタンを表示しない", () => {
    renderPublishView(true);

    expect(screen.queryByRole("button", { name: "Googleで認可して公開" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Googleで認可して大会データだけ再公開" }))
      .not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "公開中断を照合して復旧" }))
      .toBeDisabled();
  });

  it("公開操作IDを入力すると復旧ボタンを操作できる", () => {
    renderPublishView(true);

    fireEvent.change(screen.getByLabelText("公開操作ID"), {
      target: { value: "b928c22e-5d5c-4fab-9f19-99445ce5dbd4" },
    });
    expect(screen.getByRole("button", { name: "公開中断を照合して復旧" }))
      .not.toBeDisabled();
  });

  it("旧方式では既存の公開操作を維持する", () => {
    renderPublishView(false);

    expect(screen.getByRole("button", { name: "Googleで認可して公開" }))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Googleで認可して大会データだけ再公開" }))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "公開中断を照合して復旧" }))
      .not.toBeInTheDocument();
  });
});
