import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { ExportView } from "../ExportView";

const PLAYERS: PlayerRecord[] = [
  {
    "management-id": "0001",
    "player-name": "アルファ",
    "is-anonymous": false,
    "login-id": "alpha",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
  {
    "management-id": "0002",
    "player-name": "ベータ",
    "is-anonymous": false,
    "login-id": "beta",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
];

describe("ExportView", () => {
  it("大会を選ばず3種類の帳票を個別に作成できる", () => {
    render(<ExportView players={PLAYERS} />);

    expect(screen.getByRole("heading", { name: "総当たり表" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "トーナメント表" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "参加者名簿" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
    expect(screen.getByText("LEAGUE PREVIEW")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
    expect(screen.getByText("BRACKET PREVIEW")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("0001｜アルファ"));
    expect(screen.getByText("ROSTER PREVIEW")).toBeInTheDocument();
    expect(screen.getByText("選択中: 1名")).toBeInTheDocument();
  });
});
