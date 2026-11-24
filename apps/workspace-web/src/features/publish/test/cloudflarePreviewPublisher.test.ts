import { afterEach, describe, expect, it, vi } from "vitest";
import { saveCloudflarePreviewSnapshots, stageCloudflarePreviewPublication } from "@workspace/lib/cloudflarePreviewPublisher";
import type { CloudflarePreviewPublicationInput, CloudflarePreviewSnapshot } from "../types";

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
