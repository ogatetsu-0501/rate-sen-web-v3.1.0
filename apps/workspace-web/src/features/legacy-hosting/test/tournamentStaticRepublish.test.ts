import { STATIC_DATA_PATHS } from "@shared/constants";
import { describe, expect, it, vi } from "vitest";
import { prepareTournamentStaticRepublishFiles } from "../tournamentStaticRepublish";

describe("prepareTournamentStaticRepublishFiles", () => {
  it("大会以外は現在公開中の内容を保持し、大会一覧と月別大会だけを差し替える", async () => {
    const generated = {
      [STATIC_DATA_PATHS.players]: "generated-players",
      [STATIC_DATA_PATHS.parts]: "generated-parts",
      [STATIC_DATA_PATHS.ratingState]: "generated-rating",
      [STATIC_DATA_PATHS.tournamentIndex]: "new-index",
      "/data/tournaments/2026-10.json": "new-october",
    };
    const loader = vi.fn(async (path: string) => `published:${path}`);

    const files = await prepareTournamentStaticRepublishFiles(generated, loader);

    expect(files[STATIC_DATA_PATHS.tournamentIndex]).toBe("new-index");
    expect(files["/data/tournaments/2026-10.json"]).toBe("new-october");
    expect(files[STATIC_DATA_PATHS.players]).toBe(`published:${STATIC_DATA_PATHS.players}`);
    expect(files[STATIC_DATA_PATHS.parts]).toBe(`published:${STATIC_DATA_PATHS.parts}`);
    expect(files[STATIC_DATA_PATHS.ratingState]).toBe(`published:${STATIC_DATA_PATHS.ratingState}`);
    expect(files[STATIC_DATA_PATHS.notices]).toBe(`published:${STATIC_DATA_PATHS.notices}`);
    expect(files[STATIC_DATA_PATHS.statistics]).toBe(`published:${STATIC_DATA_PATHS.statistics}`);
    expect(loader).toHaveBeenCalledTimes(5);
  });

  it("大会一覧が生成されていない場合は公開しない", async () => {
    await expect(prepareTournamentStaticRepublishFiles(
      { "/data/tournaments/2026-10.json": "month" },
      async () => "published",
    )).rejects.toThrow("大会一覧JSON");
  });
});
