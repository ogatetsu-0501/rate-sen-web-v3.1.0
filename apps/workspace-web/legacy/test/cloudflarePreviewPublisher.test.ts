import { afterEach, describe, expect, it, vi } from "vitest";
import { reserveCloudflarePublication, releaseCloudflarePublication, stageScopedMasterPublication, commitScopedTournament, saveCloudflarePreviewSnapshots, stageCloudflarePreviewPublication, loadCloudflarePreviewDeploymentStatus, deployCloudflarePreviewPublication } from "../cloudflarePreviewPublisher";
import type { CloudflarePreviewPublicationInput, CloudflarePreviewSnapshot, ScopedTournamentCommitInput } from "@workspace/features/publish/types";

/** テスト専用の最小データ。Worker側の完全な検証は別のNodeテストで実施します。 */
const snapshots = [
  { version: 1, tournament: { "tournament-id": "sample-1" } },
  { version: 1, tournament: { "tournament-id": "sample-2" } },
] as unknown as CloudflarePreviewSnapshot[];

describe("Cloudflare検証用R2アップロード", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("大会ごとにBearer認証を付けて保存し、結果を確認する", async () => {
    // Workerの書き込み結果だけを模擬します。クラウドへは接続しません。
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      const tournament = JSON.parse(String(options.body)).tournament;
      const tournamentId = tournament["tournament-id"];
      return Response.json({
        id: "00000000-0000-4000-8000-000000000000",
        "object-key": "preview/snapshots/00000000-0000-4000-8000-000000000000.json",
        "tournament-id": tournamentId,
        "tournament-revision": 1,
      }, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onProgress = vi.fn();

    const results = await saveCloudflarePreviewSnapshots(
      "https://beyrate-data-preview.example.workers.dev/",
      "test-token",
      snapshots,
      onProgress,
    );

    expect(results).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: "Bearer test-token",
      "content-type": "application/json",
    });
    expect(onProgress).toHaveBeenLastCalledWith(expect.stringContaining("公開JSONは未更新"));
  });

  it("途中で失敗した場合は後続の保存を止める", async () => {
    // 部分保存が発生した場合も成功扱いにしません。
    const fetchMock = vi.fn(async () => new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(saveCloudflarePreviewSnapshots(
      "https://preview.example.workers.dev",
      "test-token",
      snapshots,
      vi.fn(),
    )).rejects.toThrow("HTTP 403");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("HTTP URLと空の大会を拒否する", async () => {
    // 本番の誤送信や誤った成功扱いを防止します。
    await expect(saveCloudflarePreviewSnapshots(
      "http://example.invalid",
      "token",
      snapshots,
      vi.fn(),
    )).rejects.toThrow("URLまたは認証情報");
    await expect(saveCloudflarePreviewSnapshots(
      "https://preview.example.workers.dev",
      "token",
      [],
      vi.fn(),
    )).rejects.toThrow("確定済み大会");
  });
});

describe("Cloudflare公開候補の確定", () => {
  const endpoint = "https://preview.example.workers.dev";
  const input: CloudflarePreviewPublicationInput = {
    "expected-revision": 3,
    snapshots,
    masters: {
      players: { version: 1, "generated-at": "", players: [] },
      parts: { version: 1, "updated-at": "", categories: [], parts: [] },
      notices: { version: 1, "generated-at": "", notices: [] },
      "rating-participant-ids": [],
    },
  };

  afterEach(() => vi.unstubAllGlobals());

  it("基準リビジョンを確認し、全大会保存後に公開候補を生成する", async () => {
    const id1 = "00000000-0000-4000-8000-000000000001";
    const id2 = "00000000-0000-4000-8000-000000000002";
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 3 }))
      .mockResolvedValueOnce(Response.json({ id: id1, "object-key": "preview/snapshots/" + id1 + ".json", "tournament-id": "sample-1" }))
      .mockResolvedValueOnce(Response.json({ id: id2, "object-key": "preview/snapshots/" + id2 + ".json", "tournament-id": "sample-2" }))
      .mockResolvedValueOnce(Response.json({ revision: 4, status: "staged", "candidate-key": "preview/publications/candidates/" + id1 + ".json" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await stageCloudflarePreviewPublication(endpoint, "token", input, vi.fn());
    expect(result.revision).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const body = JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body));
    expect(body["expected-revision"]).toBe(3);
    expect(body["snapshot-ids"]).toEqual([id1, id2]);
  });

  it("古い下書きは大会保存前に拒否する", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 4 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(stageCloudflarePreviewPublication(endpoint, "token", input, vi.fn())).rejects.toThrow("別の公開候補");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("大会保存が失敗したら公開候補生成を呼ばない", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 3 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(stageCloudflarePreviewPublication(endpoint, "token", input, vi.fn())).rejects.toThrow("HTTP 500");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("Cloudflare公開状態と再試行", () => {
  const endpoint = "https://preview.example.workers.dev";
  const state = { revision: 4, status: "published", "published-revision": 4, "updated-at": "", "error-code": "" };

  afterEach(() => vi.unstubAllGlobals());

  it("公開状態をキャッシュせず取得する", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(state));
    vi.stubGlobal("fetch", fetchMock);
    expect(await loadCloudflarePreviewDeploymentStatus(endpoint, "token")).toEqual(state);
    expect(fetchMock).toHaveBeenCalledWith(endpoint + "/api/preview/publications", {
      headers: { authorization: "Bearer token" }, cache: "no-store",
    });
  });

  it("指定した候補の配信だけを要求する", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(state));
    vi.stubGlobal("fetch", fetchMock);
    expect(await deployCloudflarePreviewPublication(endpoint, "token", 4)).toEqual(state);
    expect(fetchMock).toHaveBeenCalledWith(endpoint + "/api/preview/publications/deploy", {
      method: "POST", headers: { authorization: "Bearer token", "content-type": "application/json" },
      body: JSON.stringify({ revision: 4 }),
    });
  });

  it("配信失敗時はサーバーが保持する失敗状態を返す", async () => {
    const failed = { ...state, status: "activation-uncertain", "published-revision": 3, "error-code": "activation-check-required" };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(failed, { status: 503 })));
    expect(await deployCloudflarePreviewPublication(endpoint, "token", 4)).toEqual(failed);
  });

  it("公開番号の不一致と競合を拒否する", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...state, "published-revision": 3 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(deployCloudflarePreviewPublication(endpoint, "token", 4)).rejects.toThrow("公開済みリビジョン");
    await expect(deployCloudflarePreviewPublication(endpoint, "token", 4)).rejects.toThrow("競合");
  });
});

describe("系統別の先行公開後の大会確定", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("計算基準より2以上進んだ確定番号も受け取れる", async () => {
    const input: ScopedTournamentCommitInput = {
      "expected-revision": 3, "rating-updates": [], checkpoints: [],
      "rating-state": { version: 1, "updated-at": "", "last-tournament-id": "", players: {} },
      statistics: {} as ScopedTournamentCommitInput["statistics"],
      "statistics-mode": "full-v1", "statistics-input-updates": [],
    };
    const result = { revision: 5, status: "staged", "published-revision": 4 };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(result)));
    await expect(commitScopedTournament("https://preview.example.workers.dev", "token",
      "00000000-0000-4000-8000-000000000001", input)).resolves.toEqual(result);
  });
});

describe("独立マスター公開API", () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = "https://preview.example.workers.dev";
  const token = "00000000-0000-4000-8000-000000000099";
  const input = { kind: "part-add" as const, "expected-revision": 3, "draft-token": token, additions: [{ "type-id": "Bl", name: "追加" }] };
  it("固定APIに下書きトークンを送信し確定と配信完了を区別する", async () => {
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 4, status: "staged" }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ revision: 4, status: "published", "published-revision": 4 }));
    vi.stubGlobal("fetch", mock);
    await expect(stageScopedMasterPublication(base, "token", input)).resolves.toEqual({ revision: 4, status: "staged", "published-revision": 3 });
    await expect(stageScopedMasterPublication(base, "token", input)).resolves.toEqual({ revision: 4, status: "published", "published-revision": 4 });
    expect(mock.mock.calls[0]?.[0]).toBe(base + "/api/preview/publications/parts/additions");
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body))).toEqual({ "expected-revision": 3, "draft-token": token, additions: input.additions });
    expect(mock.mock.calls[1]?.[1]?.body).toBe(mock.mock.calls[0]?.[1]?.body);
  });
  it("異なるリビジョンと不正トークンを拒否する", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 5, status: "staged" }));
    vi.stubGlobal("fetch", mock);
    await expect(stageScopedMasterPublication(base, "token", input)).rejects.toThrow("応答が不正");
    await expect(stageScopedMasterPublication(base, "token", { ...input, "draft-token": "" })).rejects.toThrow("一時保存トークン");
    expect(mock).toHaveBeenCalledTimes(1);
  });
});


describe("先着公開予約", () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = "https://preview.example.workers.dev";
  const token = "00000000-0000-4000-8000-000000000099";

  it("先行公開中は待機案内を表示し、確定処理を開始しない", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: "publication-busy" }, { status: 409 }));
    vi.stubGlobal("fetch", mock);
    await expect(reserveCloudflarePublication(base, "auth", 3, token)).rejects.toThrow("時間をおいてから再度実行");
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]?.[0]).toBe(base + "/api/preview/publications/reserve");
  });

  it("取得した予約トークンだけを解放する", async () => {
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ token, "expires-at": Date.now() + 900000 }))
      .mockResolvedValueOnce(Response.json({ released: true }));
    vi.stubGlobal("fetch", mock);
    await reserveCloudflarePublication(base, "auth", 3, token);
    await releaseCloudflarePublication(base, "auth", token);
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body))).toEqual({ token, "expected-revision": 3 });
    expect(JSON.parse(String(mock.mock.calls[1]?.[1]?.body))).toEqual({ token });
  });
});
