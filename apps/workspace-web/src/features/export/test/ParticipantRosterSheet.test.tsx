import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ParticipantRosterSheet } from "../ParticipantRosterSheet";

describe("ParticipantRosterSheet", () => {
  it("選択人数に関係なく1枚の名簿として必要な列を表示する", () => {
    const { container } = render(
      <ParticipantRosterSheet
        participants={[
          { "management-id": "p-1", "player-name": "アルファ" },
          { "management-id": "p-2", "player-name": "ベータ" },
        ]}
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
    expect(screen.getByText("1 / 1")).toBeInTheDocument();

    const sheets = container.querySelectorAll(".participant-roster-sheet");
    const idWriteSpaces = container.querySelectorAll(".participant-roster-table__id-write-space");
    expect(sheets).toHaveLength(1);
    expect(idWriteSpaces).toHaveLength(21);
  });
});
