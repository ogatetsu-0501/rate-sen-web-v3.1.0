import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { NoticeEntry } from "@shared/types";
import { HomeView } from "@public/features/home/HomeView";
import type { HomeViewProps } from "@public/features/home/types";
import { NewsView } from "@public/features/news/NewsView";

vi.mock("@public/features/home/TopOpeningAnimation", () => ({ TopOpeningAnimation: () => null }));
vi.mock("@public/features/home/HomeFeaturePreview", () => ({ HomeFeaturePreview: () => null }));

function notice(day: number, url = ""): NoticeEntry {
  return {
    "notice-id": `fixture-${day}`, "published-on": `2026-12-0${day}`, title: `合成のお知らせ${day}`, url,
    "created-at": "", "updated-at": "",
  };
}

function homeProps(notices: NoticeEntry[]): HomeViewProps {
  return {
    animationKey: 0, notices, ranking: [], tournaments: [], playerNames: new Map(),
    statistics: {} as HomeViewProps["statistics"], onNavigate: vi.fn(),
  };
}

it("公開トップは先頭5件、一覧は全件。共通の行は従来と同じHTMLで表示する", () => {
  const notices = [notice(1), notice(6, "https://example.test/news"), notice(3), notice(5), notice(2), notice(4)];
  const props = homeProps(notices);
  const { container } = render(<><HomeView {...props} /><NewsView notices={notices} /></>);
  const top = [...container.querySelectorAll(".home-news-list .news-item")];
  const all = [...container.querySelectorAll(".news-list--all .news-item")];
  expect(top.map(row => row.querySelector("time")?.getAttribute("datetime")))
    .toEqual(["2026-12-06", "2026-12-05", "2026-12-04", "2026-12-03", "2026-12-02"]);
  expect(all.map(row => row.querySelector("time")?.getAttribute("datetime")))
    .toEqual(["2026-12-06", "2026-12-05", "2026-12-04", "2026-12-03", "2026-12-02", "2026-12-01"]);
  expect(top.map(row => row.outerHTML)).toEqual(all.slice(0, 5).map(row => row.outerHTML));
  expect(all[0].outerHTML).toBe('<article class="news-item"><time datetime="2026-12-06">2026/12/06</time><a href="https://example.test/news" target="_blank" rel="noreferrer"><strong>合成のお知らせ6</strong><span aria-hidden="true">↗</span></a></article>');
  expect(all[1].outerHTML).toBe('<article class="news-item"><time datetime="2026-12-05">2026/12/05</time><strong>合成のお知らせ5</strong></article>');
  fireEvent.click(screen.getByRole("button", { name: /もっと見る/ }));
  expect(props.onNavigate).toHaveBeenCalledWith("news");
});

it("0件は両画面で同じ案内を表示し、5件までトップの『もっと見る』は出さない", () => {
  const props = homeProps([]);
  const { rerender } = render(<><HomeView {...props} /><NewsView notices={[]} /></>);
  expect(screen.getAllByText("お知らせはまだありません。")).toHaveLength(2);
  rerender(<HomeView {...homeProps([1, 2, 3, 4].map(day => notice(day)))} />);
  expect(screen.getAllByRole("article")).toHaveLength(4);
  expect(screen.queryByRole("button", { name: /もっと見る/ })).not.toBeInTheDocument();
  rerender(<HomeView {...homeProps([1, 2, 3, 4, 5].map(day => notice(day)))} />);
  expect(screen.getAllByRole("article")).toHaveLength(5);
  expect(screen.queryByRole("button", { name: /もっと見る/ })).not.toBeInTheDocument();
});

it("掲載日が空や実在しない日でもお知らせを残し、正しい日だけtime要素を使う", () => {
  const notices = [
    { ...notice(1), "published-on": "" },
    { ...notice(2, "https://example.test/news"), "published-on": "2026-02-29" },
    { ...notice(3), "published-on": "2024-02-29" },
    { ...notice(4), "published-on": "invalid" },
  ];
  const { container } = render(<NewsView notices={notices} />);
  expect(screen.getAllByRole("article")).toHaveLength(4);
  expect(screen.getAllByText("掲載日不明")).toHaveLength(3);
  expect(container.querySelectorAll("time")).toHaveLength(1);
  expect(screen.getByText("2024/02/29")).toHaveAttribute("datetime", "2024-02-29");
  expect(screen.getByRole("link", { name: "合成のお知らせ2" })).toHaveAttribute("href", "https://example.test/news");
});
