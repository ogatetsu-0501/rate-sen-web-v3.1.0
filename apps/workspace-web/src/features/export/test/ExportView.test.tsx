import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { PlayerRecord } from "@shared/types";
import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";
import { WorkspaceScreens } from "@workspace/app/WorkspaceScreens";
import { workspaceScreens } from "@workspace/features/workspace-navigation/navigation";
import { buildParticipantRosterRows } from "../participantRoster";
import { ExportView } from "../ExportView";

vi.mock("../participantRoster", async (importOriginal) => {
  const original = await importOriginal<typeof import("../participantRoster")>();
  return { ...original, buildParticipantRosterRows: vi.fn(original.buildParticipantRosterRows) };
});

const PLAYERS = [
  workspacePlayer("0001", "アルファ", { "login-id": "alpha" }),
  workspacePlayer("0002", "ベータ", { "login-id": "beta" }),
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
  it("仕様の選択肢が空なら選択済みの帳票形式を変えない", () => {
    render(<ExportView players={PLAYERS} />);
    const spec = screen.getByRole("combobox", { name: "トーナメント仕様" });
    fireEvent.change(spec, { target: { value: "seeded" } });
    expect(spec).toHaveValue("seeded");
    fireEvent.change(spec, { target: { value: "存在しない仕様" } });
    expect(spec).toHaveValue("seeded");
    fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
    expect(screen.getByText("BRACKET PREVIEW")).toBeInTheDocument();
  });
  it("32人用紙を選んで画面から独立したトーナメント表を印刷できる", () => {
    render(<ExportView players={PLAYERS} />);
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.body).toHaveClass("print-tournament-bracket");
      expect(screen.getByLabelText("32人トーナメント表").querySelectorAll('[data-slot-position]')).toHaveLength(32);
    });
    try {
      fireEvent.change(screen.getByRole("combobox", { name: "トーナメント仕様" }), { target: { value: "thirty-two-player-manual" } });
      expect(screen.getByRole("option", { name: "32人トーナメント（32人用紙）" })).toBeInTheDocument();
      expect(screen.queryByRole("spinbutton", { name: "参加人数" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
      fireEvent.click(screen.getByRole("button", { name: "A4横で印刷・PDF保存" }));
      expect(print).toHaveBeenCalledTimes(1);
      expect(document.body).not.toHaveClass("print-tournament-bracket");
    } finally {
      print.mockRestore();
    }
  });

  it("シード式は2〜32人に補正し、人数入力を変更したら古いプレビューを消す", () => {
    render(<ExportView players={PLAYERS} />);
    fireEvent.change(screen.getByRole("combobox", { name: "トーナメント仕様" }), { target: { value: "seeded" } });
    const participants = screen.getByRole("spinbutton", { name: "参加人数" });
    const create = screen.getByRole("button", { name: "トーナメント表を作成" });
    expect(participants).toHaveAttribute("min", "2");
    expect(participants).toHaveAttribute("max", "32");
    expect(participants).toHaveValue(16);
    fireEvent.click(create);
    expect(screen.getByText("BRACKET PREVIEW")).toBeInTheDocument();
    fireEvent.change(participants, { target: { value: "8.9" } });
    expect(participants).toHaveValue(8);
    expect(screen.queryByText("BRACKET PREVIEW")).not.toBeInTheDocument();
    fireEvent.change(participants, { target: { value: "33" } });
    expect(participants).toHaveValue(32);
    fireEvent.change(participants, { target: { value: "0" } });
    expect(participants).toHaveValue(2);
    fireEvent.click(create);
    expect(screen.getByText("BRACKET PREVIEW")).toBeInTheDocument();
  });
  it("チェックした順に関係なく選手一覧順で印刷用名簿を作り、21枠を超えない", () => {
    const players = Array.from({ length: 22 }, (_, index) => ({
      ...PLAYERS[0],
      "management-id": String(index + 1).padStart(4, "0"),
      "player-name": `合成選手${index + 1}`,
    }));
    const { container } = render(<ExportView players={players} />);
    const sheetNames = () => Array.from(container.querySelectorAll(".participant-roster-table__name"))
      .map(cell => cell.textContent).filter(Boolean);

    fireEvent.click(screen.getByLabelText("0022｜合成選手22"));
    fireEvent.click(screen.getByLabelText("0001｜合成選手1"));
    expect(sheetNames()).toEqual(["合成選手1", "合成選手22"]);

    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(sheetNames()).toEqual(players.slice(0, 21).map(entry => entry["player-name"]));
    expect(screen.getByLabelText("0022｜合成選手22")).toBeDisabled();
    expect(screen.getByLabelText("0022｜合成選手22")).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "すべて解除" }));
    expect(sheetNames()).toEqual([]);
    expect(screen.getByLabelText("0022｜合成選手22")).not.toBeDisabled();
  });
});

it("管理画面の状態表示だけの変更では名簿を作り直さず、選手名の更新は反映する", async () => {
  const onNavigate = () => {};
  const partsData = { version: 1, "updated-at": "", categories: [], parts: [] };
  function Screen({ players, status }: { players: PlayerRecord[]; status: string }) {
    // 帳票ページはコントローラーから選手一覧しか参照しません。
    const workspace = { data: { players }, partsData } as unknown as ComponentProps<typeof WorkspaceScreens>["workspace"];
    return <>
      <p role="status">{status}</p>
      <WorkspaceScreens workspace={workspace}
        screens={workspaceScreens("export", true, false, false)} currentUid="synthetic"
        isStaticWorkspace isSuperAdmin={false} effectiveTournamentMode="create"
        showTournamentPublication={false} openTournament={onNavigate} openTournamentEditing={onNavigate} />
    </>;
  }
  const { rerender } = render(<Screen players={PLAYERS} status="初期" />);
  fireEvent.click(await screen.findByLabelText("0001｜アルファ"));
  expect(screen.getByText("ROSTER PREVIEW")).toBeInTheDocument();
  const rowBuilds = vi.mocked(buildParticipantRosterRows).mock.calls.length;
  rerender(<Screen players={PLAYERS} status="状態更新1" />);
  rerender(<Screen players={PLAYERS} status="状態更新2" />);
  expect(screen.getByRole("status")).toHaveTextContent("状態更新2");
  expect(vi.mocked(buildParticipantRosterRows).mock.calls.length - rowBuilds).toBe(0);

  const renamed = [{ ...PLAYERS[0], "player-name": "アルファ更新後" }, PLAYERS[1]];
  rerender(<Screen players={renamed} status="選手更新" />);
  expect(within(screen.getByRole("table")).getByText("アルファ更新後")).toBeInTheDocument();
  expect(screen.getByLabelText("0001｜アルファ更新後")).toBeChecked();
  expect(vi.mocked(buildParticipantRosterRows).mock.calls.length - rowBuilds).toBe(1);
});

it.each(["人数", "対戦数"])("総当たり表で候補外の%sでは設定とプレビューを維持する", (control) => {
  render(<ExportView players={PLAYERS} />);
  const participants = screen.getByRole("combobox", { name: "参加人数" });
  const matches = screen.getByRole("combobox", { name: "1人あたり対戦数" });
  fireEvent.change(participants, { target: { value: "8" } });
  fireEvent.change(matches, { target: { value: "7" } });
  expect(matches).toHaveValue("7");
  fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
  expect(screen.getByText("LEAGUE PREVIEW")).toBeInTheDocument();

  fireEvent.change(control === "人数" ? participants : matches, { target: { value: "" } });
  expect(participants).toHaveValue("8");
  expect(matches).toHaveValue("7");
  expect(screen.getByText("LEAGUE PREVIEW")).toBeInTheDocument();

  fireEvent.change(participants, { target: { value: "2" } });
  expect(participants).toHaveValue("2");
  expect(matches).toHaveValue("1");
  expect(screen.queryByText("LEAGUE PREVIEW")).not.toBeInTheDocument();
});

it("トーナメントの設定を変えても、作成済みの総当たり表と参加者名簿は維持する", () => {
  render(<ExportView players={PLAYERS} />);
  fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
  fireEvent.click(screen.getByLabelText("0001｜アルファ"));
  fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
  const league = screen.getByText("LEAGUE PREVIEW");
  const roster = screen.getByText("ROSTER PREVIEW");
  expect(screen.getByText("BRACKET PREVIEW")).toBeInTheDocument();

  fireEvent.change(screen.getByRole("combobox", { name: "トーナメント仕様" }), { target: { value: "seeded" } });
  expect(screen.queryByText("BRACKET PREVIEW")).not.toBeInTheDocument();
  expect(screen.getByText("LEAGUE PREVIEW")).toBe(league);
  expect(screen.getByText("ROSTER PREVIEW")).toBe(roster);
  expect(screen.getByLabelText("0001｜アルファ")).toBeChecked();
});

it("リーグの追加・削除では以前の総当たり表だけを解除し、他の帳票は保持する", () => {
  render(<ExportView players={PLAYERS} />);
  fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
  fireEvent.click(screen.getByLabelText("0001｜アルファ"));
  const bracket = screen.getByText("BRACKET PREVIEW");
  const roster = screen.getByText("ROSTER PREVIEW");
  const generate = screen.getByRole("button", { name: "総当たり表を作成" });
  fireEvent.click(generate);
  expect(screen.getByText("1枚")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "リーグを追加" }));
  expect(screen.queryByText("LEAGUE PREVIEW")).not.toBeInTheDocument();
  expect(screen.getByText("BRACKET PREVIEW")).toBe(bracket);
  expect(screen.getByText("ROSTER PREVIEW")).toBe(roster);
  fireEvent.click(generate);
  expect(screen.getByText("2枚")).toBeInTheDocument();

  for (const league of ["リーグ1", "リーグ2"]) {
    expect(screen.getByRole("combobox", { name: `${league} 参加人数` })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: `${league} 1人あたり対戦数` })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button", { name: "リーグ2を削除" }));
  expect(screen.queryByText("LEAGUE PREVIEW")).not.toBeInTheDocument();
  expect(screen.getByText("BRACKET PREVIEW")).toBe(bracket);
  expect(screen.getByText("ROSTER PREVIEW")).toBe(roster);
  fireEvent.click(generate);
  expect(screen.getByText("1枚")).toBeInTheDocument();
});

it("名簿の選択上限は選手一覧から外れた選手を除いて判定する", () => {
  const players = Array.from({ length: 22 }, (_, index) =>
    workspacePlayer(String(index + 1).padStart(4, "0"), `合成選手${index + 1}`));
  const { rerender } = render(<ExportView players={players} />);
  expect(screen.getByText("A4縦1枚に21名分の枠を固定で作成します。選択できる参加者は最大21名です。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "全選択" }));
  expect(screen.getByLabelText("0022｜合成選手22")).toBeDisabled();

  rerender(<ExportView players={players.slice(1)} />);
  expect(screen.getByText("選択中: 20名")).toBeInTheDocument();
  const replacement = screen.getByLabelText("0022｜合成選手22");
  expect(replacement).toBeEnabled();
  fireEvent.click(replacement);
  expect(screen.getByText("選択中: 21名")).toBeInTheDocument();
  expect(screen.getByText("合成選手22")).toBeInTheDocument();

  rerender(<ExportView players={players} />);
  expect(screen.getByLabelText("0001｜合成選手1")).not.toBeChecked();
  expect(screen.getByLabelText("0022｜合成選手22")).toBeChecked();
});

it("出力画面を開き直すと古い帳票は印刷できず、名簿の縦設定が次の横印刷に残らない", () => {
  const layouts: string[][] = [];
  const print = vi.spyOn(window, "print").mockImplementation(() => {
    layouts.push([
      ...Array.from(document.body.classList).filter(name => name.startsWith("print-")),
      ...Array.from(document.querySelectorAll("#participant-roster-page-style"), style => style.id),
    ]);
  });
  try {
    const { unmount } = render(<ExportView players={PLAYERS} />);
    fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
    fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
    fireEvent.click(screen.getByLabelText("0001｜アルファ"));
    fireEvent.click(screen.getByRole("button", { name: "A4縦で印刷・PDF保存" }));
    unmount();

    render(<ExportView players={PLAYERS} />);
    expect(screen.queryByText(/^(LEAGUE|BRACKET|ROSTER) PREVIEW$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /印刷・PDF保存/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("0001｜アルファ")).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "トーナメント表を作成" }));
    fireEvent.click(screen.getByRole("button", { name: "A4横で印刷・PDF保存" }));
    expect(layouts).toEqual([
      ["print-participant-roster", "participant-roster-page-style"],
      ["print-tournament-bracket"],
    ]);
    expect(document.body).not.toHaveClass("print-tournament-bracket");
  } finally {
    print.mockRestore();
  }
});
