import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { preparePlayerDraft } from "../preparePlayerDraft";

const before = "2026-01-01T00:00:00Z";
const timestamp = "2026-01-02T00:00:00Z";
const draft: PlayerRecord = {
  "management-id": "0001", "player-name": " 合成選手 ", "is-anonymous": true,
  "is-active": true, "is-rating-participant": false, "login-id": " sample.player ",
  "firebase-uid": "", "is-login-enabled": true, "created-at": before, "updated-at": before,
};

describe("選手下書きの保存用入力", () => {
  it.each([
    { createLoginAccount: false, issued: false, password: "sample1", expectedLogin: "", expectsCredential: false },
    { createLoginAccount: false, issued: true, password: "x", expectedLogin: "sample.player", expectsCredential: false },
    { createLoginAccount: true, issued: true, password: "x", expectedLogin: "sample.player", expectsCredential: false },
    { createLoginAccount: true, issued: false, password: "", expectedLogin: "sample.player", expectsCredential: false },
    { createLoginAccount: true, issued: false, password: "mock12", expectedLogin: "sample.player", expectsCredential: true },
  ])("アカウント状態で必要なログイン情報だけを渡す %#", ({
    createLoginAccount, issued, password, expectedLogin, expectsCredential,
  }) => {
    const input = Object.freeze({ ...draft, "firebase-uid": issued ? "synthetic-uid" : "" });
    const { player, credential } = preparePlayerDraft({
      draft: input, createLoginAccount, password, passwordConfirmation: password, timestamp,
    });
    expect(player).toEqual({
      ...input, "player-name": "合成選手", "login-id": expectedLogin, "updated-at": timestamp,
    });
    expect(credential).toEqual(expectsCredential
      ? { "player-id": "0001", "login-id": expectedLogin, password }
      : null);
    expect(input["updated-at"]).toBe(before);
  });

  it.each([
    ["", "mock12", "パスワードは6文字以上で入力してください。"],
    ["short", "short", "パスワードは6文字以上で入力してください。"],
    ["mock12", "mock13", "パスワード確認が一致していません。"],
  ])("不完全な初期パスワードを拒否する %#", (password, passwordConfirmation, message) => {
    expect(() => preparePlayerDraft({
      draft, createLoginAccount: true, password, passwordConfirmation, timestamp,
    })).toThrow(message);
  });

  it("初期パスワードより選手情報のエラーを先に出す", () => {
    expect(() => preparePlayerDraft({
      draft: { ...draft, "player-name": "　 " }, createLoginAccount: true,
      password: "bad", passwordConfirmation: "", timestamp,
    })).toThrow("ユーザー名を入力してください。");
  });
});
