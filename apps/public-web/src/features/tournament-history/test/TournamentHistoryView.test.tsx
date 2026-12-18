import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MonthlyTournamentEntry, PublicTournamentIndexEntry } from "@shared/types";
import { loadTournamentDetail } from "../../../lib/publicData";
import { TournamentHistoryView } from "../TournamentHistoryView";

vi.mock("../../../lib/publicData", () => ({
  loadTournamentDetail: vi.fn(),
}));

const TOURNAMENT: PublicTournamentIndexEntry = {
  "tournament-id": "t-1",
  "tournament-name": "テスト大会",
  "held-on": "2026-09-13",
  month: "2026-09",
  "participant-ids": ["p-1", "p-2", "p-3", "p-4"],
  "top-four": ["p-1", "p-3", "p-2", "p-4"],
};

const DETAIL: MonthlyTournamentEntry = {
  "tournament-name": "テスト大会",
  "held-on": "2026-09-13",
  "participant-ids": ["p-1", "p-2", "p-3", "p-4"],
  "preliminary-league-count": 2,
  "preliminary-match-count": 1,
  "finals-advance-mode": "standard",
  "preliminary-groups": {
    A: ["p-1", "p-2"],
    B: ["p-3", "p-4"],
  },
  "group-janken-orders": {},
  "confirmed-preliminary-rankings": {
    A: ["p-2", "p-1"],
    B: ["p-3", "p-4"],
  },
  "preliminary-finalized-at": "2026-09-13T11:00:00.000Z",
  "placement-player-ids": ["p-1", "p-3", "p-2", "p-4"],
  matches: [],
  ratings: [
    { "player-id": "p-1", rating: 1510, "rating-change": 10 },
    { "player-id": "p-2", rating: 1490, "rating-change": -10 },
    { "player-id": "p-3", rating: 1520, "rating-change": 20 },
    { "player-id": "p-4", rating: 1480, "rating-change": -20 },
    { "player-id": "p-5", rating: 1600, "rating-change": 20 },
  ],
  "finalized-at": "2026-09-13T12:00:00.000Z",
  "created-at": "2026-09-13T10:00:00.000Z",
  "updated-at": "2026-09-13T12:00:00.000Z",
  revision: 1,
};

const PLAYER_NAMES = new Map([
  ["p-1", "参加者1"],
  ["p-2", "参加者2"],
  ["p-3", "参加者3"],
  ["p-4", "参加者4"],
  ["p-5", "不参加者"],
]);

describe("TournamentHistoryView", () => {
  afterEach(() => vi.mocked(loadTournamentDetail).mockReset());
  it("大会詳細は参加者だけのレートと各リーグ全員の予選順位を表示する", async () => {
    vi.mocked(loadTournamentDetail).mockResolvedValue(DETAIL);

    const { container } = render(
      <TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} />,
    );

    const details = container.querySelector("details");
    expect(details).toBeInTheDocument();
    if (!details) {
      return;
    }

    details.open = true;
    fireEvent(details, new Event("toggle"));

    const ratingTable = await screen.findByRole("table");
    expect(within(ratingTable).getByRole("rowheader", { name: "参加者1" })).toBeInTheDocument();
    expect(within(ratingTable).getByRole("rowheader", { name: "参加者2" })).toBeInTheDocument();
    expect(within(ratingTable).getByRole("rowheader", { name: "参加者3" })).toBeInTheDocument();
    expect(within(ratingTable).getByRole("rowheader", { name: "参加者4" })).toBeInTheDocument();
    expect(within(ratingTable).queryByRole("rowheader", { name: "不参加者" })).not.toBeInTheDocument();

    const gradeHeading = screen.getByRole("heading", { name: "グレードリーグ" });
    const gradeGroup = gradeHeading.closest(".preliminary-ranking-group");
    expect(gradeGroup).toBeInTheDocument();
    if (gradeGroup) {
      expect(within(gradeGroup as HTMLElement).getByText("1位")).toBeInTheDocument();
      expect(within(gradeGroup as HTMLElement).getByText("参加者2")).toBeInTheDocument();
      expect(within(gradeGroup as HTMLElement).getByText("2位")).toBeInTheDocument();
      expect(within(gradeGroup as HTMLElement).getByText("参加者1")).toBeInTheDocument();
    }

    const openHeading = screen.getByRole("heading", { name: "オープンリーグ" });
    const openGroup = openHeading.closest(".preliminary-ranking-group");
    expect(openGroup).toBeInTheDocument();
    if (openGroup) {
      expect(within(openGroup as HTMLElement).getByText("参加者3")).toBeInTheDocument();
      expect(within(openGroup as HTMLElement).getByText("参加者4")).toBeInTheDocument();
    }
  });
});


it("同じ大会IDの公開版が変わると旧版の遅い応答を使わず、開き直した時に最新版を取る", async () => {
  let finishOld!: (value: MonthlyTournamentEntry) => void;
  const old = new Promise<MonthlyTournamentEntry>((resolve) => { finishOld = resolve; });
  const fresh = {
    ...DETAIL,
    ratings: [{ "player-id": "p-1", rating: 1530, "rating-change": 30 }],
  };
  vi.mocked(loadTournamentDetail).mockReset().mockReturnValueOnce(old).mockResolvedValueOnce(fresh);
  const { container, rerender } = render(
    <TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} catalogVersion={1} />,
  );
  const open = () => {
    const details = container.querySelector("details");
    if (!details) throw new Error("fixture detail is not available");
    details.open = true;
    fireEvent(details, new Event("toggle"));
  };
  open();
  expect(loadTournamentDetail).toHaveBeenCalledTimes(1);
  rerender(<TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} catalogVersion={2} />);
  expect(container.querySelector("details")?.open).toBe(false);
  open();
  expect(await within(container).findByText("1530")).toBeInTheDocument();
  await act(async () => finishOld(DETAIL));
  expect(within(container).queryByText("1510")).not.toBeInTheDocument();
  expect(within(container).getByText("1530")).toBeInTheDocument();
  expect(loadTournamentDetail).toHaveBeenCalledTimes(2);
});

it("大会詳細が失敗しても開いたまま再試行でき、成功後は同じ公開版を再取得しない", async () => {
  vi.mocked(loadTournamentDetail).mockReset()
    .mockRejectedValueOnce(new Error("取得に失敗しました"))
    .mockResolvedValueOnce(DETAIL);
  const { container } = render(
    <TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} catalogVersion={1} />,
  );
  const view = within(container);
  const details = container.querySelector("details");
  if (!details) throw new Error("fixture detail is not available");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(await view.findByRole("alert")).toHaveTextContent("取得に失敗しました");

  fireEvent.click(view.getByRole("button", { name: "大会詳細を再読み込み" }));
  expect(await view.findByRole("table")).toBeInTheDocument();
  expect(view.queryByRole("alert")).not.toBeInTheDocument();
  expect(details.open).toBe(true);
  details.open = false;
  fireEvent(details, new Event("toggle"));
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(loadTournamentDetail).toHaveBeenCalledTimes(2);
});

it("メニューの開閉では大会カードを作り直さず、選手名の更新は開いた詳細にも反映する", async () => {
  const tournaments = [TOURNAMENT];
  const buildCards = vi.spyOn(tournaments, "map");
  vi.mocked(loadTournamentDetail).mockReset().mockResolvedValue(DETAIL);

  function Screen({ names = PLAYER_NAMES }: { names?: Map<string, string> }) {
    const [menuOpen, setMenuOpen] = useState(false);
    return (
      <>
        <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>メニュー</button>
        <TournamentHistoryView tournaments={tournaments} catalogVersion={1} playerNames={names} />
      </>
    );
  }
  const { container, rerender } = render(<Screen />);
  const details = container.querySelector("details");
  if (!details) throw Error("合成大会の詳細がありません");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  const table = await screen.findByRole("table");
  expect(buildCards).toHaveBeenCalledTimes(1);
  expect(loadTournamentDetail).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
  expect(screen.getByRole("button", { name: "メニュー" })).toHaveAttribute("aria-expanded", "true");
  expect(buildCards).toHaveBeenCalledTimes(1);
  expect(details.open).toBe(true);

  const renamed = new Map(PLAYER_NAMES);
  renamed.set("p-1", "更新後の選手名");
  rerender(<Screen names={renamed} />);
  expect(buildCards).toHaveBeenCalledTimes(2);
  expect(within(table).getByRole("rowheader", { name: "更新後の選手名" })).toBeInTheDocument();
  expect(details.open).toBe(true);
  expect(loadTournamentDetail).toHaveBeenCalledTimes(1);
});

it("詳細の取得が空の理由で失敗しても再試行を案内し、再取得中は二重に取得しない", async () => {
  let failFirst!: (error: Error) => void;
  const first = new Promise<MonthlyTournamentEntry>((_, reject) => { failFirst = reject; });
  let finishRetry!: (value: MonthlyTournamentEntry) => void;
  const retry = new Promise<MonthlyTournamentEntry>((resolve) => { finishRetry = resolve; });
  vi.mocked(loadTournamentDetail).mockReset()
    .mockReturnValueOnce(first)
    .mockReturnValueOnce(retry);
  const { container } = render(
    <TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} />,
  );
  const view = within(container);
  const details = container.querySelector("details");
  if (!details) throw new Error("fixture detail is not available");
  details.open = true;
  // open により実際に予約される toggle を一度だけ待ってから失敗させる。
  await waitFor(() => expect(loadTournamentDetail).toHaveBeenCalledTimes(1));
  await act(async () => failFirst(new Error()));

  expect(await view.findByRole("alert")).toHaveTextContent("大会詳細を取得できませんでした。");
  fireEvent.click(view.getByRole("button", { name: "大会詳細を再読み込み" }));
  expect(view.queryByRole("alert")).not.toBeInTheDocument();
  expect(view.getByRole("status")).toHaveTextContent("大会詳細を読み込み中");
  details.open = false;
  fireEvent(details, new Event("toggle"));
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(loadTournamentDetail).toHaveBeenCalledTimes(2);

  await act(async () => finishRetry(DETAIL));
  expect(view.getByRole("table")).toBeInTheDocument();
  expect(view.queryByRole("status")).not.toBeInTheDocument();
});

it.each(["未収録", "記録形式が異なる"] as const)("予選順位が%s大会でも参加者とレートは表示する", async (mode) => {
  const archived = structuredClone(DETAIL);
  if (mode === "未収録") {
    Reflect.deleteProperty(archived, "confirmed-preliminary-rankings");
  } else {
    Reflect.set(archived["confirmed-preliminary-rankings"], "A", "旧形式の順位");
  }
  vi.mocked(loadTournamentDetail).mockReset().mockResolvedValue(archived);
  const { container } = render(
    <TournamentHistoryView tournaments={[TOURNAMENT]} playerNames={PLAYER_NAMES} />,
  );
  const details = container.querySelector("details");
  if (!details) throw new Error("fixture detail is not available");
  details.open = true;
  fireEvent(details, new Event("toggle"));

  const ratingTable = await within(container).findByRole("table");
  expect(within(ratingTable).getByRole("rowheader", { name: "参加者1" })).toBeInTheDocument();
  expect(within(ratingTable).getByText("1510")).toBeInTheDocument();
  expect(within(container).queryByRole("heading", { name: "グレードリーグ" })).not.toBeInTheDocument();
  if (mode === "記録形式が異なる") {
    expect(within(container).getByRole("heading", { name: "オープンリーグ" })).toBeInTheDocument();
  } else {
    expect(within(container).queryByRole("region", { name: "予選順位" })).not.toBeInTheDocument();
  }
});

it("大会詳細を取得したカードだけレート照合を行い、選手名の変更では照合し直さない", async () => {
  const tournaments = Array.from({ length: 24 }, (_, index) => ({
    ...TOURNAMENT,
    "tournament-id": `fixture-${index}`,
    "participant-ids": [...TOURNAMENT["participant-ids"]],
  }));
  const checks = tournaments.map(entry => vi.spyOn(entry["participant-ids"], Symbol.iterator));
  const countChecks = () => checks.reduce((total, check) => total + check.mock.calls.length, 0);
  vi.mocked(loadTournamentDetail).mockReset().mockResolvedValue(DETAIL);
  const show = (playerNames: Map<string, string>) => (
    <TournamentHistoryView tournaments={tournaments} playerNames={playerNames} />
  );
  const { container, rerender } = render(show(PLAYER_NAMES));
  expect(countChecks()).toBe(0);
  expect(loadTournamentDetail).not.toHaveBeenCalled();

  const openCard = container.querySelectorAll("details")[7];
  expect(openCard).toBeInTheDocument();
  openCard.open = true;
  fireEvent(openCard, new Event("toggle"));
  const table = await screen.findByRole("table");
  expect(loadTournamentDetail).toHaveBeenCalledExactlyOnceWith(tournaments[7]);
  expect(countChecks()).toBe(1);
  expect(checks[7]).toHaveBeenCalledOnce();
  expect(within(table).getAllByRole("rowheader").map(cell => cell.textContent))
    .toEqual(["参加者1", "参加者2", "参加者3", "参加者4"]);

  const renamed = new Map(PLAYER_NAMES).set("p-3", "更新した名前");
  rerender(show(renamed));
  expect(within(table).getByRole("rowheader", { name: "更新した名前" })).toBeInTheDocument();
  expect(countChecks()).toBe(1);
});

it("大会詳細の再読み込みで消えるボタンから同じ大会の開閉欄にフォーカスを戻す", async () => {
  vi.mocked(loadTournamentDetail).mockReset()
    .mockRejectedValueOnce(new Error("合成エラー"))
    .mockResolvedValueOnce(DETAIL);
  const other = { ...TOURNAMENT, "tournament-id": "other", "tournament-name": "別の大会" };
  const { container } = render(
    <TournamentHistoryView tournaments={[other, TOURNAMENT]} playerNames={PLAYER_NAMES} />,
  );
  const details = container.querySelectorAll("details")[1];
  const summary = details.querySelector("summary");
  details.open = true;
  const retry = await within(details).findByRole("button", { name: "大会詳細を再読み込み" });
  retry.focus();
  fireEvent.click(retry);
  expect(summary).toHaveFocus();
  expect(await within(details).findByRole("table")).toBeInTheDocument();
  expect(summary).toHaveFocus();
  expect(details.open).toBe(true);
  expect(loadTournamentDetail).toHaveBeenCalledTimes(2);
});
