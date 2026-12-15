import { STATIC_DATA_PATHS } from "@shared/constants";
import { deferred } from "@shared/test/fixtures/deferred";
import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("旧Hostingの大会再公開前の保全用読取", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(["ヘッダー", "本文"])("保全用GETの%sが遅れたら30秒で中止し、再取得に旧結果を混ぜない", async phase => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_DATA_SITE_BASE_URL", "https://fixture.invalid/");
    const header = deferred<Response>();
    const body = deferred<string>();
    const fetchMock = vi.fn<typeof fetch>(async input => new Response("current:" + new URL(String(input)).pathname))
      .mockReturnValueOnce(header.promise);
    vi.stubGlobal("fetch", fetchMock);
    const generated = { [STATIC_DATA_PATHS.tournamentIndex]: "index" };
    const onPrepared = vi.fn();
    const pending = prepareTournamentStaticRepublishFiles(generated).then(onPrepared);
    const failed = expect(pending).rejects.toThrow("タイムアウト");
    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    await vi.advanceTimersByTimeAsync(20_000);
    if (phase === "本文") {
      const response = new Response("");
      vi.spyOn(response, "text").mockReturnValue(body.promise);
      header.resolve(response);
    }
    await vi.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(onPrepared).not.toHaveBeenCalled();

    const files = await prepareTournamentStaticRepublishFiles(generated);
    if (phase === "本文") body.resolve("old");
    else header.resolve(new Response("old"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onPrepared).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(10);
    for (const [url, options] of fetchMock.mock.calls) {
      const { pathname, searchParams } = new URL(String(url));
      expect(options?.method ?? "GET").toBe("GET");
      expect(options?.cache).toBe("no-store");
      expect(searchParams.has("republish")).toBe(true);
      expect(files[pathname]).toBe("current:" + pathname);
    }
    expect(files[STATIC_DATA_PATHS.tournamentIndex]).toBe("index");
  });
});
