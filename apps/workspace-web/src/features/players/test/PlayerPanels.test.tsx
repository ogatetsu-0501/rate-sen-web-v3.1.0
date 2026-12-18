import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { LegacyPlayerLoginPanel } from "../LegacyPlayerLoginPanel";
import { PlayerMasterList } from "../PlayerMasterList";

afterEach(cleanup);

const example: PlayerRecord = {
  "management-id": "01", "player-name": "選手01", "is-anonymous": false,
  "login-id": "fixture", "firebase-uid": "fixture-uid", "is-active": true,
  "is-rating-participant": true, "is-login-enabled": true, "created-at": "", "updated-at": "",
};

describe("選手一覧と旧ログイン設定", () => {
  it("統合版の一覧は選手を選択でき、旧ログイン状態を表示しない", () => {
    const select = vi.fn();
    render(<PlayerMasterList players={[example]} selectedPlayerId="" dirtyIdSet={new Set(["01"])}
      integrated publishedRatingState={null} onSelect={select} />);
    const button = screen.getByRole("button", { name: /選手01/ });
    expect(button.textContent).not.toContain("ログイン有効");
    expect(button.textContent).toContain("●");
    fireEvent.click(button);
    expect(select).toHaveBeenCalledWith("01");
  });

  it("発行済みのログインIDは編集できず、有効化だけを切り替える", () => {
    const enabled = vi.fn();
    render(<LegacyPlayerLoginPanel issuedAccount createLoginAccount={false}
      loginId="fixture" loginEnabled password="" passwordConfirmation="" sharedLoginPlayers={[]}
      onLoginEnabledChange={enabled} onLoginIdChange={vi.fn()} onCreateLoginChange={vi.fn()}
      onPasswordChange={vi.fn()} onPasswordConfirmationChange={vi.fn()} />);
    expect((screen.getByLabelText("ログインID") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByLabelText("初期パスワード（任意）")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "BEYRateログインを有効にする" }));
    expect(enabled).toHaveBeenCalledWith(false);
  });
});
