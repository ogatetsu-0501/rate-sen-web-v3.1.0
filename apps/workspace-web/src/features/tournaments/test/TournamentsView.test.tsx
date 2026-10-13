import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayerRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { TournamentsView } from "../TournamentsView";

function players(count: number): PlayerRecord[] {
  return Array.from({ length: count }, (_, index) => ({
    "management-id": `p${index + 1}`,
    "player-name": `選手${index + 1}`,
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  }));
}

function selectParticipants(count: number) {
  for (let index = 1; index <= count; index += 1) {
    fireEvent.click(screen.getByLabelText(new RegExp(`選手${index}$`)));
  }
}

describe("TournamentsView", () => {
  it("参加予定人数入力を使わず、チェック人数から8人大会を自動構成する", () => {
    render(
      <TournamentsView
        players={players(9)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    expect(screen.queryByLabelText("参加予定人数")).not.toBeInTheDocument();
    selectParticipants(8);

    expect(screen.getByText("参加者（8名）")).toBeInTheDocument();
    const leagueCount = screen.getByLabelText("予選リーグ数") as HTMLSelectElement;
    expect(leagueCount.value).toBe("1");
    expect(leagueCount).toBeDisabled();

    const matchCount = screen.getByLabelText("8人リーグ：1人あたり予選試合数") as HTMLSelectElement;
    expect(matchCount.value).toBe("6");
    expect(matchCount).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("9人を選ぶとA5/B4の2リーグにして、配置未抽選でも作成時に自動配置する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    render(
      <TournamentsView
        players={players(9)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={onCreate}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "9人大会" } });
    selectParticipants(9);

    expect((screen.getByLabelText("予選リーグ数") as HTMLSelectElement).value).toBe("2");
    expect(screen.getByText(/5名.*4名/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));

    const created = onCreate.mock.calls[0]?.[0];
    expect(created?.tournament["participant-ids"]).toHaveLength(9);
    expect(created?.tournament["preliminary-league-count"]).toBe(2);
    expect(created?.tournament["preliminary-groups"].A).toHaveLength(5);
    expect(created?.tournament["preliminary-groups"].B).toHaveLength(4);
    expect(created?.matches.length).toBeGreaterThan(0);
  });
});
