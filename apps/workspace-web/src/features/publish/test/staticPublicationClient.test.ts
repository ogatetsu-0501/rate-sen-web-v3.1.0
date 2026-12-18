import { publicationFailureMessage } from "../publicationTransportFailure";
import type { StaticTournamentCalculationResponse, StaticTournamentCommitRequest } from "@shared/types/static-tournament-api";
import type {
  StaticAdminPlayersResponse, StaticAdminRatingHistoryResponse, StaticEditableTournamentsResponse,
  StaticPublicationConfirmedResponse, StaticPublicationReleaseResponse, StaticPublicationReserveResponse,
  StaticPublicationStatusResponse, StaticTournamentCommitResponse,
} from "@shared/types/static-admin-api";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { loadStaticPublicationStatus, loadStaticTournamentCalculation, commitStaticTournament, publishStaticMaster,
  reconcileStaticPublication, releaseStaticReservation, reserveStaticDraft, loadStaticPlayers, loadStaticRatingHistory, loadStaticEditableTournaments } from "@workspace/features/publish/staticPublicationClient";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { parseEditableTournament } from "../cloudflarePublicationProtocol";
import { PublicationReflectionPending } from "../publicationReflection";
import type { StaticTournamentRequest, ScopedTournamentCommitInput } from "../types";

const base = "https://static.example.com";
const draftToken = "00000000-0000-4000-8000-000000000001";
const proposal = { "expected-revision": 7, "expected-tournament-revision": 0, "draft-token": draftToken,
  tournament: { "tournament-id": "new", revision: 1 }, matches: [] } as unknown as StaticTournamentRequest;
const commit = { "expected-revision": 7 } as ScopedTournamentCommitInput;
const state = { revision: 8, status: "published", "published-revision": 8, "updated-at": "", "error-code": "" };

describe("Static Assets公開クライアント", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("マスターの正常応答を画面用に補完し、大会確定は独立した配信済み版を要求する", async () => {
    const master = { revision: 8, status: "published" } satisfies StaticPublicationConfirmedResponse;
    const tournament = { ...master, "published-revision": 8 } satisfies StaticTournamentCommitResponse;
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(master))
      .mockResolvedValueOnce(Response.json(master))
      .mockResolvedValueOnce(Response.json(tournament));
    vi.stubGlobal("fetch", fetcher);
    await expect(publishStaticMaster(base, "token", {
      kind: "notice-update", "notice-id": "fixture", notice: null,
      "expected-revision": 7, "draft-token": draftToken,
    })).resolves.toEqual(tournament);
    await expect(commitStaticTournament(base, "token", { proposal, commit })).rejects.toThrow("公開完了を確認できません");
    await expect(commitStaticTournament(base, "token", { proposal, commit })).resolves.toEqual(tournament);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("固定申請を計算・確定へ送信し、旧deployを呼ばない", async () => {
    const fixturesTime = "2026-12-16T00:00:00Z";
    const calculation = {
      revision: 7, proposalId: draftToken, tournamentId: "new",
      "asset-format": "static-v1", "statistics-input-mode": "browser-v1",
      "rating-prefix": [], "statistics-inputs": [], bundles: [],
      masters: {
        players: { version: 1, "generated-at": fixturesTime, players: [] },
        parts: { version: 1, "updated-at": fixturesTime, categories: [], parts: [] },
        notices: { version: 1, "generated-at": fixturesTime, notices: [] },
      },
      settings: { tournament: 10, month: 10, cumulative: 10 },
      "calculation-players": [], "rating-replay-history": { version: 1, checkpoints: [], resets: [] },
      "recalculation-start-index": 0, "recalculated-tournament-ids": ["new"], "checkpoint-event-keys": ["fixture"],
    } satisfies StaticTournamentCalculationResponse;
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(calculation))
      .mockResolvedValueOnce(Response.json(state));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticTournamentCalculation(base, "token", proposal)).resolves.toEqual(calculation);
    const fixedCommit = { proposal, commit } satisfies StaticTournamentCommitRequest;
    await expect(commitStaticTournament(base, "token", fixedCommit)).resolves.toEqual({
      revision: 8, status: "published", "published-revision": 8,
    });
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/tournament-calculation", base + "/api/preview/static/tournament-commit"]);
    const calculationBody = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    const commitBody = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body));
    expect(commitBody).toEqual(fixedCommit);
    expect(commitBody.proposal).toEqual(calculationBody);
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer token" });
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBeUndefined();
    expect(fetcher.mock.calls[1]?.[1]?.signal).toBeUndefined();
  });

  it("マスターの確定応答を検証し、競合時は別経路へ送らない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 8, status: "published" } satisfies StaticPublicationConfirmedResponse))
      .mockResolvedValueOnce(Response.json({}, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    const input = { kind: "notice-update" as const, "expected-revision": 7, "draft-token": draftToken, "notice-id": "notice", notice: null };
    await expect(publishStaticMaster(base, "token", input)).resolves.toEqual({ revision: 8, status: "published", "published-revision": 8 });
    await expect(publishStaticMaster(base, "token", input)).rejects.toThrow("競合");
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/notices", base + "/api/preview/static/notices"]);
  });

  it("版指定GETの既知の409だけを反映待ちとして扱う", async () => {
    const reflection = { error: "確定済み公開版を確認できません。" };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(reflection, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ error: "別の競合" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json(reflection, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).rejects.toBeInstanceOf(PublicationReflectionPending);
    await expect(loadStaticRatingHistory(base, "token", 7)).rejects.not.toBeInstanceOf(PublicationReflectionPending);
    await expect(commitStaticTournament(base, "token", { proposal, commit })).rejects.not.toBeInstanceOf(PublicationReflectionPending);
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET", "POST"]);
  });

  it.each([undefined, 7])("大会の確定応答は一覧の公開版（%s）が不足または不一致なら拒否する", async published => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...state, "published-revision": published }));
    vi.stubGlobal("fetch", fetcher);
    await expect(commitStaticTournament(base, "token", { proposal, commit })).rejects.toThrow("公開完了を確認できません");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["配信結果が未確定です。別の公開は開始できません。", "配信結果が未確定です。別の公開は開始できません。"],
    ["synthetic dependency error", "Static Assetsの公開操作に失敗しました (HTTP 503)。"],
  ])("照合HTTP 503では配信未確定と通常障害を区別し、送信を繰り返さない", async (error, expected) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ error }, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(reconcileStaticPublication(base, "token")).rejects.toThrow(expected);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/reconcile");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it.each([
    ["text/html", "<html>synthetic proxy error</html>"],
    ["application/json", "{malformed"],
  ])("照合HTTP 503の不明な本文は共通案内にし、再送しない", async (contentType, body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(body, { status: 503, headers: { "content-type": contentType } }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(reconcileStaticPublication(base, "token"))
      .rejects.toThrow("Static Assetsの公開操作に失敗しました (HTTP 503)。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("結果不明は照合API、計算中断は解除APIだけを呼ぶ", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 8, status: "published" } satisfies StaticPublicationConfirmedResponse))
      .mockResolvedValueOnce(Response.json(state)).mockResolvedValueOnce(Response.json({ status: "released" } satisfies StaticPublicationReleaseResponse));
    vi.stubGlobal("fetch", fetcher);
    await expect(reconcileStaticPublication(base, "token")).resolves.toEqual(state);
    await releaseStaticReservation(base, "token", draftToken);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/reconcile", base + "/api/preview/static/status", base + "/api/preview/static/release"]);
    expect(JSON.parse(String(fetcher.mock.calls[2]?.[1]?.body))).toEqual({ token: draftToken });
  });

  it.each([null, {}, { status: "pending" }])("解除応答が %j なら成功と扱わず、送信は1回に限る", async result => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(result));
    vi.stubGlobal("fetch", fetcher);
    await expect(releaseStaticReservation(base, "token", draftToken)).rejects.toThrow("公開予約の解除を確認できません");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["headers", "body"] as const)("GETの%sが停止した場合に同じ30秒で中断し、手動で再取得できる", async phase => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>().mockImplementationOnce((_url, options) => {
        const signal = options?.signal;
        const awaitAbort = () => new Promise<never>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new DOMException("読み込み中断", "AbortError")), { once: true });
        });
        if (phase === "headers") return awaitAbort();
        return new Promise(resolve => setTimeout(() => {
          resolve({ ok: true, json: awaitAbort } as unknown as Response);
        }, 20_000));
      }).mockResolvedValueOnce(Response.json(state));
      vi.stubGlobal("fetch", fetcher);

      const request = loadStaticPublicationStatus(base, "token");
      const outcome = expect(request).rejects.toThrow("公開APIの読み込みがタイムアウト");
      await vi.advanceTimersByTimeAsync(29_999);
      expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await outcome;
      expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);

      await expect(loadStaticPublicationStatus(base, "token")).resolves.toEqual(state);
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("管理データGETの通信失敗は固定案内にし、結果未確認の公開POSTでは既存の例外を維持する", async () => {
    const cause = new TypeError("合成通信エラー");
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(cause);
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).rejects.toThrow(
      "管理用データを取得できませんでした。通信状態を確認して再試行してください。",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(commitStaticTournament(base, "token", { proposal, commit })).rejects.toBe(cause);
    expect(publicationFailureMessage(cause, "公開結果を確認できません。")).toBe("公開結果を確認できません。");
    expect(publicationFailureMessage(new Error("別端末で公開準備中です。再読み込みしてください。"), "公開結果を確認できません。"))
      .toBe("別端末で公開準備中です。再読み込みしてください。");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("公開状態GETの通信失敗は内部の例外理由を出さず自動再送しない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("synthetic-transport-detail"));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPublicationStatus(base, "token")).rejects.toMatchObject({
      message: "公開状態を取得できませんでした。通信状態を確認して再試行してください。",
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("未移行時に旧R2の状態を取得しない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPublicationStatus(base, "token")).rejects.toThrow("HTTP 503");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});


describe("確定選手の読み取り", () => {
  afterEach(() => vi.unstubAllGlobals());
  const date = "2026-11-26T00:00:00Z";
  const own = { "management-id": "0001", "created-by-uid": "owner", "player-name": "匿名選手",
    "is-anonymous": true, "login-id": "login", "firebase-uid": "uid", "is-active": true,
    "is-rating-participant": true, "is-login-enabled": true, "created-at": date, "updated-at": date };
  const other = { "management-id": "0002", "created-by-uid": "other", "player-name": "別選手",
    "is-anonymous": false, "is-active": false, "is-rating-participant": false, "is-login-enabled": false,
    "created-at": date, "updated-at": date };
  const access = { uid: "owner", role: "admin" } as const;

  it("担当選手だけ認証属性を取得し、他担当の属性は空欄として扱う", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ revision: 7, players: [other, own] } satisfies StaticAdminPlayersResponse));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPlayers(base, "token", 7, access)).resolves.toEqual([own, { ...other, "login-id": "", "firebase-uid": "" }]);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/players?revision=7");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("異なる公開版・重複ID・認証属性の漏えい・担当選手の属性欠損を拒否する", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 8, players: [own] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [own, own] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [{ ...other, "login-id": "secret", "firebase-uid": "secret-uid" }] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [{ ...own, "login-id": undefined }] }));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 4; i++) await expect(loadStaticPlayers(base, "token", 7, access)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("確定済みレート履歴の読み取り", () => {
  afterEach(() => vi.unstubAllGlobals());
  const rating = { rating: 1510, deviation: 200, volatility: 0.06 };
  const reset = { "reset-id": "fixture-reset", "held-on": "2026-11-26", "created-at": "2026-11-25T15:00:00Z" };
  const checkpoint = { "event-key": '["reset","fixture-reset","2026-11-26","2026-11-25T15:00:00Z"]',
    players: { "0001": rating, "0002": { ...rating, "last-participated-on": "2026-11-20" } } };
  const history: StaticAdminRatingHistoryResponse["history"] = { version: 1, checkpoints: [checkpoint], resets: [reset] };

  it("最終参加日未設定の状態も含めて、確定済みの履歴をそのまま返す", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ revision: 7, history } satisfies StaticAdminRatingHistoryResponse));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).resolves.toEqual(history);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/rating-history?revision=7");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it.each([
    ["異なる公開版", { revision: 8, history }],
    ["異なる履歴バージョン", { revision: 7, history: { ...history, version: 2 } }],
    ["選手状態の欠損", { revision: 7, history: { ...history, checkpoints: [{ "event-key": "fixture" }] } }],
    ["数値型でない選手レート", { revision: 7, history: { ...history, checkpoints: [
      { ...checkpoint, players: { "0001": { ...rating, rating: "1510" } } },
    ] } }],
    ["開催日の欠損", { revision: 7, history: { ...history, resets: [{ ...reset, "held-on": undefined }] } }],
  ])("%sを計算へ渡さず拒否する", async (_label, body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).rejects.toThrow("確定レート履歴が一致しません。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("編集用の大会原本の読み取り", () => {
  afterEach(() => vi.unstubAllGlobals());
  const original = (id: string) => ({
    version: 2,
    tournament: { "tournament-id": id, "tournament-name": "合成原本", "held-on": "2026-09-12",
      "finalized-at": "2026-09-12T09:00:00Z", revision: 2, "participant-ids": ["p1", "p2"] },
    matches: [{ "match-id": id + "-1", "player-1-management-id": "p1", "player-2-management-id": "p2",
      "player-1-score": 0, "player-2-score": null }],
  });
  const publicBundle = (id: string) => ({
    tournament: { ...original(id).tournament, "tournament-name": "合成公開版" }, matches: [],
  }) as unknown as TournamentBundle;

  it("編集可能な原本だけを取得し、0点・未入力・対象外大会をそのまま保持する", async () => {
    const first = publicBundle("a");
    const untouched = publicBundle("public-only");
    const fetched = original("a");
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "tournament-ids": ["a"] } satisfies StaticEditableTournamentsResponse))
      .mockResolvedValueOnce(Response.json(fetched));
    vi.stubGlobal("fetch", fetcher);
    const actual = await loadStaticEditableTournaments(base, "token", 7, [first, untouched]);
    expect(actual[0]).toEqual({ tournament: fetched.tournament, matches: fetched.matches });
    expect(actual[1]).toBe(untouched);
    expect(first.matches).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("大会詳細GETで旧原本のスコア欠落・現行原本のnull・0点を区別して保持する", async () => {
    const old = original("old");
    const [match] = old.matches;
    const legacy = { ...old, matches: [{
      "match-id": match["match-id"], "player-1-management-id": "p1", "player-2-management-id": "p2",
    }] };
    const current = original("current");
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "tournament-ids": ["old", "current"] } satisfies StaticEditableTournamentsResponse))
      .mockResolvedValueOnce(Response.json(legacy))
      .mockResolvedValueOnce(Response.json(current));
    vi.stubGlobal("fetch", fetcher);

    const [readOld, readCurrent] = await loadStaticEditableTournaments(base, "token", 7, [
      publicBundle("old"), publicBundle("current"),
    ]);
    expect(Object.hasOwn(readOld.matches[0], "player-1-score")).toBe(false);
    expect(Object.hasOwn(readOld.matches[0], "player-2-score")).toBe(false);
    expect(readCurrent.matches[0]).toMatchObject({ "player-1-score": 0, "player-2-score": null });
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [base + "/api/preview/static/editable-tournaments?revision=7", "GET"],
      [base + "/api/preview/static/tournaments/old?revision=7", "GET"],
      [base + "/api/preview/static/tournaments/current?revision=7", "GET"],
    ]);
  });

  it("読取原本の補助項目と旧形式の未設定得点を置き換えない", () => {
    const raw = original("a");
    const source = { ...raw, "extra-field": "合成",
      matches: [{ ...raw.matches[0], "player-2-score": undefined }] };
    expect(parseEditableTournament(source, "a", 2)).toEqual({
      tournament: source.tournament, matches: source.matches, "extra-field": "合成",
    });
    expect(source.version).toBe(2);
  });

  it.each([null, [], { ...original("a"), version: 1 }, { ...original("a"), tournament: {} }])(
    "入れ物・版・大会識別の不一致を拒否する %#", raw => {
      expect(() => parseEditableTournament(raw, "a", 2)).toThrow("管理用大会原本が一致しません。");
    },
  );

  it("要求した版が未指定のときは内容が揃った原本も採用しない", () => {
    expect(() => parseEditableTournament(original("a"), "a", undefined)).toThrow("管理用大会原本が一致しません。");
  });

  const second = original("b");
  it.each([
    ["原本の版不一致", { ...second, tournament: { ...second.tournament, revision: 3 } }],
    ["空の大会名", { ...second, tournament: { ...second.tournament, "tournament-name": " " } }],
    ["文字列でない開催日", { ...second, tournament: { ...second.tournament, "held-on": ["2026-09-12"] } }],
    ["日付形式でない開催日", { ...second, tournament: { ...second.tournament, "held-on": "2026/09/12" } }],
    ["確定日時の欠損", { ...second, tournament: { ...second.tournament, "finalized-at": undefined } }],
    ["文字列の得点", { ...second, matches: [{ ...second.matches[0], "player-1-score": "3" }] }],
    ["要求と異なる大会ID", { ...second, tournament: { ...second.tournament, "tournament-id": "other" } }],
    ["試合一覧の形式不一致", { ...second, matches: {} }],
    ["参加者ではない選手の試合", { ...second, matches: [{ ...second.matches[0], "player-2-management-id": "other" }] }],
    ["参加者一覧の欠損", { ...second, tournament: { ...second.tournament, "participant-ids": undefined } }],
  ])("%sのときは成功した原本も部分反映しない", async (_label, invalid) => {
    const input = [publicBundle("a"), publicBundle("b")];
    const previous = structuredClone(input);
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "tournament-ids": ["a", "b"] } satisfies StaticEditableTournamentsResponse))
      .mockResolvedValueOnce(Response.json(original("a")))
      .mockResolvedValueOnce(Response.json(invalid));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticEditableTournaments(base, "token", 7, input)).rejects.toThrow("管理用大会原本が一致しません。");
    expect(input).toEqual(previous);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});

describe("公開状態の応答境界", () => {
  const receipt = { revision: 7, "draft-token": draftToken, "draft-target-id": "tournament-demo" };
  const read = (value: object) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(value)));
    return loadStaticPublicationStatus(base, "token");
  };
  afterEach(() => vi.unstubAllGlobals());
  it("補助項目のない旧応答と確定記録つきの正常な応答を保持する", async () => {
    await expect(read(state)).resolves.toEqual(state);
    const current = { ...state, status: "published", "error-code": "", "publication-reserved": false, "published-draft-receipt": receipt } satisfies StaticPublicationStatusResponse;
    await expect(read(current)).resolves.toEqual(current);
    const pending = { ...current, status: "activation-uncertain", "publication-reserved": true,
      "error-code": "activation-uncertain" } satisfies StaticPublicationStatusResponse;
    await expect(read(pending)).resolves.toEqual(pending);
    // 旧配備の補助項目・エラーコードの挙動は現行wire型とは別に維持する。
    const oldPending = { ...state, status: "activation-uncertain" };
    await expect(read(oldPending)).resolves.toEqual(oldPending);
  });
  it("最新候補と配信済みの番号が異なる場合、配信済みまでの記録だけを保持する", async () => {
    const staged = { ...state, status: "staged", revision: 9, "published-revision": 7,
      "published-draft-receipt": receipt };
    await expect(read(staged)).resolves.toEqual(staged);
    await expect(read({ ...staged, "published-draft-receipt": { ...receipt, revision: 8 } }))
      .rejects.toThrow("公開状態の応答が不正です。");
  });
  it("公開済み番号の不一致を補助項目の異常より先に報告する", async () => {
    await expect(read({ ...state, "published-revision": 7, "publication-reserved": null }))
      .rejects.toThrow("公開済みリビジョンが一致しません。");
  });
  it.each([
    { "publication-reserved": "false" },
    { "publication-reserved": null },
    { "draft-token": 1 },
    { "draft-target-id": [] },
    { "published-draft-receipt": null },
    { "published-draft-receipt": { ...receipt, revision: "7" } },
    { "published-draft-receipt": { ...receipt, revision: 9 } },
    { "published-draft-receipt": { ...receipt, revision: 0 } },
    { "published-draft-receipt": { ...receipt, revision: 1.5 } },
    { "published-draft-receipt": { ...receipt, "draft-target-id": " " } },
    { "published-draft-receipt": { ...receipt, "draft-token": "" } },
    { "published-draft-receipt": { ...receipt, "draft-target-id": null } },
  ])("不正な補助項目を読み込み時に拒否する %#", async invalid => {
    await expect(read({ ...state, ...invalid })).rejects.toThrow("公開状態の応答が不正です。");
  });
});

describe("公開確定と状態照会の役割分離", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("大会とマスターの正常な確定結果には要照合を含めない", () => {
    type TournamentCommit = Awaited<ReturnType<typeof commitStaticTournament>>;
    type MasterCommit = Awaited<ReturnType<typeof publishStaticMaster>>;
    type StatusRead = Awaited<ReturnType<typeof loadStaticPublicationStatus>>;
    expectTypeOf<TournamentCommit["status"]>().toEqualTypeOf<"published">();
    expectTypeOf<MasterCommit["status"]>().toEqualTypeOf<"published">();
    expectTypeOf<"activation-uncertain">().toExtend<StatusRead["status"]>();
  });

  it("HTTP成功でも配信要照合の確定結果は完了とせず、再送もしない", async () => {
    const unresolved = { ...state, status: "activation-uncertain", "published-revision": 7 };
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(unresolved));
    vi.stubGlobal("fetch", fetcher);

    await expect(commitStaticTournament(base, "token", { proposal, commit }))
      .rejects.toThrow("公開完了を確認できません");
    expect(fetcher).toHaveBeenCalledTimes(1);

    await expect(publishStaticMaster(base, "token", {
      kind: "part-add", "expected-revision": 7, "draft-token": draftToken, additions: [],
    })).rejects.toThrow("公開完了を確認できません");
    expect(fetcher).toHaveBeenCalledTimes(2);

    await expect(loadStaticPublicationStatus(base, "token")).resolves.toEqual(unresolved);
    expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual(["POST", "POST", "GET"]);
  });
});

describe("公開予約・確定一覧の応答形式", () => {
  const access = { uid: "fixture-admin", role: "admin" } as const;
  afterEach(() => vi.unstubAllGlobals());

  it.each([null, [], { revision: 8, players: [], "tournament-ids": [] }, { revision: 7 },
    { revision: 7, players: "none", "tournament-ids": "none" },
  ])("公開版不一致または一覧欠損は追加取得せずに拒否する %#", async body => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPlayers(base, "token", 7, access)).rejects.toThrow("確定選手一覧が一致しません");
    await expect(loadStaticEditableTournaments(base, "token", 7, [])).rejects.toThrow("編集可能大会の一覧が不正");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("正しい版で対象ゼロなら、両方の一覧を空として保持する", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      revision: 7, players: [], "tournament-ids": [],
    }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPlayers(base, "token", 7, access)).resolves.toEqual([]);
    await expect(loadStaticEditableTournaments(base, "token", 7, [])).resolves.toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("予約は応答のトークンと数値の期限を確かめ、自動で再送しない", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json({ token: "different", "expires-at": 1234 }))
      .mockResolvedValueOnce(Response.json({ token: draftToken, "expires-at": null }))
      .mockResolvedValueOnce(Response.json({ token: draftToken, "expires-at": 1234 } satisfies StaticPublicationReserveResponse));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 3; i++) {
      await expect(reserveStaticDraft(base, "token", 7, draftToken)).rejects.toThrow("公開予約の応答が不正");
      expect(fetcher).toHaveBeenCalledTimes(i + 1);
    }
    await expect(reserveStaticDraft(base, "token", 7, draftToken)).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual({ "expected-revision": 7, token: draftToken });
  });
});
