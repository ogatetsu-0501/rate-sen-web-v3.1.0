import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TeamBuilder } from "../TeamBuilder";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

it("空の結果通知欄を維持し、チーム分けと取り消しの結果を同じ欄で伝える", () => {
  render(<TeamBuilder players={[
    { "player-id": "01", "public-name": "テスト選手A", "is-active": true },
    { "player-id": "02", "public-name": "テスト選手B", "is-active": true },
  ]} />);
  const status = screen.getByRole("status");
  expect(status).toBeEmptyDOMElement();

  fireEvent.click(screen.getByRole("button", { name: "表示中を全選択" }));
  fireEvent.click(screen.getByRole("button", { name: "ランダムにチーム分け" }));
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("第1回を記録しました。");

  fireEvent.click(screen.getByRole("button", { name: "直前の結果を取り消す" }));
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("直前のチーム分けを取り消しました。");
});
