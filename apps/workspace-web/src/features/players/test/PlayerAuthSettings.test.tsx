import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { PlayerAuthSettings } from "../PlayerAuthSettings";
import { requestPlayerAuth } from "../playerAuthClient";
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

  it.each(["fixture@example.invalid", "a".repeat(129)])("形式が違うIDは保存前に案内し、そのまま修正できる", async invalid => {
    const valid = "B".repeat(128);
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", changed: true,
        auth: { "login-id": valid, "firebase-uid": "", "is-login-enabled": true } }));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={context} playerId="0001" isBusy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を取得" }));
    const input = await screen.findByRole("textbox", { name: "ログインID" });
    fireEvent.change(input, { target: { value: invalid } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    expect(screen.getByRole("alert")).toHaveTextContent("ログインIDの形式が不正です。");
    expect(fetcher).toHaveBeenCalledOnce();
    fireEvent.change(input, { target: { value: " " + valid + " " } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    await screen.findByRole("status");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))["login-id"]).toBe(valid);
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
  it.each(["", "synthetic transport detail"])("取得失敗時に内部理由を表示せず再取得できる (%s)", async detail => {
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error(detail))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={context} playerId="0001" isBusy={false} />);
    const load = screen.getByRole("button", { name: "ログイン設定を取得" });
    fireEvent.click(load);
    expect(await screen.findByRole("alert")).toHaveTextContent("認証設定を取得できませんでした");
    expect(screen.queryByRole("button", { name: "ログイン設定を保存" })).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledOnce();
    fireEvent.click(load);
    expect(await screen.findByRole("textbox", { name: "ログインID" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each(["  ", "synthetic Firebase token detail"])("保存時にログイン情報を取得できない場合も内部理由を出さず再取得を案内する (%s)", async detail => {
    const getIdToken = vi.fn<() => Promise<string>>()
      .mockResolvedValueOnce("token").mockRejectedValueOnce(new Error(detail));
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={{ ...context, user: { ...context.user, getIdToken } }}
      playerId="0001" isBusy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を取得" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "ログインID" }), { target: { value: "fixture" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("認証設定を確認できませんでした");
    expect(screen.queryByRole("button", { name: "ログイン設定を保存" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ログイン設定を取得" })).toBeEnabled();
    expect(getIdToken).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("保存応答が壊れていれば結果を確定せず、自動再送せずに再取得を求める", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }))
      .mockResolvedValueOnce(new Response("{"));
    vi.stubGlobal("fetch", fetcher);
    render(<PlayerAuthSettings context={context} playerId="0001" isBusy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を取得" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "ログインID" }), { target: { value: "fixture" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン設定を保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("再読み込みしてください");
    expect(screen.queryByRole("button", { name: "ログイン設定を保存" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ログイン設定を取得" })).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    { revision: 8, "player-id": "0001", auth: null },
    { revision: 7, "player-id": "0002", auth: null },
    { revision: 7, "player-id": "0001", auth: null, changed: false },
    { revision: 7, "player-id": "0001", auth: { "login-id": "fixture", "firebase-uid": "", "is-login-enabled": "invalid" } },
  ])("対象、公開版、取得形式、認証行が違う成功応答を表示しない (%#)", async body => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)));
    await expect(requestPlayerAuth(context, "0001")).rejects.toThrow("応答が一致しません");
  });

  it("取得の成功応答から画面に必要な項目だけを返す", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      revision: 7, "player-id": "0001", auth: null, unused: "fixture",
    })));
    await expect(requestPlayerAuth(context, "0001")).resolves.toStrictEqual({
      revision: 7, "player-id": "0001", auth: null,
    });
  });
});
