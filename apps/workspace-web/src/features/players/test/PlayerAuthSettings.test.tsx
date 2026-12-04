import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { PlayerAuthSettings } from "../PlayerAuthSettings";
import type { PlayerAuthSettingsContext } from "../types";

const context: PlayerAuthSettingsContext = {
  baseUrl: "https://static.example.com", revision: 7,
  user: { getIdToken: async () => "token" } as User,
};

describe("独立ログイン設定フォーム", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("認証原本取得後だけ発行でき、保存後も公開更新を要求しない", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", changed: true,
        auth: { "login-id": "new", "firebase-uid": "", "is-login-enabled": true } }));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={context} playerId="0001" isBusy={false} />);
    expect(screen.queryByRole("button", { name: "ログイン設定を保存" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を取得" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "ログインID" }), { target: { value: "new" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    expect(await screen.findByRole("status")).toHaveTextContent("公開情報の更新は不要です");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("既発行IDの変更を禁止し、競合後は再取得まで保存ボタンを表示しない", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001",
        auth: { "login-id": "shared", "firebase-uid": "uid", "is-login-enabled": true } }))
      .mockResolvedValueOnce(Response.json({ error: "再読み込みしてください。" }, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={context} playerId="0001" isBusy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を取得" }));
    expect(await screen.findByRole("textbox", { name: "ログインID" })).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("checkbox", { name: "BEYRateログインを有効にする" }));
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("再読み込み");
    expect(screen.queryByRole("button", { name: "ログイン設定を保存" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ログイン設定を取得" })).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
