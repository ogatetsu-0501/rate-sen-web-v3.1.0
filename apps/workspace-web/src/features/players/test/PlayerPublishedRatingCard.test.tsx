import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PlayerPublishedRatingCard } from "../PlayerPublishedRatingCard";

afterEach(cleanup);

it("公開レートがなければ日付欄自体を表示しない", () => {
  render(<PlayerPublishedRatingCard publishedRating={undefined} publishedRank={undefined} />);
  expect(screen.getByText("この選手の公開レート情報はありません。")).toBeInTheDocument();
  expect(screen.queryByText("最終参加日")).not.toBeInTheDocument();
});

it.each([
  ["未設定", {}, "—"],
  ["空文字", { "last-participated-on": "" }, "—"],
  ["開催日あり", { "last-participated-on": "2026-12-04" }, "2026/12/04"],
] as const)("最終参加日が%sでも公開レートを保持する", (_, date, expected) => {
  const rating = { rating: 1500, deviation: 100, volatility: 0.06, ...date };
  render(<PlayerPublishedRatingCard publishedRating={rating} publishedRank={1} />);
  expect(screen.getByText("1500.0")).toBeInTheDocument();
  expect(screen.getByText("最終参加日").nextElementSibling).toHaveTextContent(expected);
});
