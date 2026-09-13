import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ParticipantRosterSheet } from "../ParticipantRosterSheet";

describe("ParticipantRosterSheet", () => {
  it("大会情報なしで受付に必要な列と12桁のブレーダーID記入欄を表示する", () => {
    const { container } = render(
      <ParticipantRosterSheet
        participants={[
          { "management-id": "p-1", "player-name": "アルファ" },
          { "management-id": "p-2", "player-name": "ベータ" },
        ]}
        rowsPerPage={10}
      />,
    );

    expect(screen.getByText("参加者名簿")).toBeInTheDocument();
    expect(screen.getByText("BeyRate")).toBeInTheDocument();
    expect(screen.getByText("ブレーダーネーム")).toBeInTheDocument();
    expect(screen.getByText("匿名希望")).toBeInTheDocument();
    expect(screen.getByText("出欠確認")).toBeInTheDocument();
    expect(screen.getByText("ブレーダーID（12桁）")).toBeInTheDocument();
    expect(screen.getByText("アルファ")).toBeInTheDocument();
    expect(screen.getByText("ベータ")).toBeInTheDocument();

    const idWriteSpaces = container.querySelectorAll(".participant-roster-table__id-write-space");
    expect(idWriteSpaces).toHaveLength(10);
    expect(container.querySelector(".participant-roster-table__id-digit")).toBeNull();
  });
});
