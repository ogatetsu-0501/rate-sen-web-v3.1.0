import { afterEach, describe, expect, it, vi } from "vitest";
import { commitStaticTournament, publishStaticMaster } from "../staticPublicationClient";
import type { ScopedMasterPublicationRequest, StaticTournamentCommitRequest } from "../types";

const base = "https://static.example.com";
const token = "test-token";
const draft = "00000000-0000-4000-8000-000000000001";
const master: ScopedMasterPublicationRequest = { kind: "notice-update", "expected-revision": 7,
  "draft-token": draft, "notice-id": "demo", notice: null };
const tournament = { proposal: { "expected-revision": 7 }, commit: {} } as StaticTournamentCommitRequest;
const fetchWith = (response: Response) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
describe("管理画面の公開結果の確認", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("従来の公開完了応答をそれぞれ受理する", async () => {
    fetchWith(Response.json({ revision: 8, status: "published" }));
    await expect(publishStaticMaster(base, token, master)).resolves.toEqual({
      revision: 8, status: "published", "published-revision": 8,
    });
    fetchWith(Response.json({ revision: 8, status: "published", "published-revision": 8 }));
    await expect(commitStaticTournament(base, token, tournament)).resolves.toEqual({
      revision: 8, status: "published", "published-revision": 8,
    });
  });

  it("マスターの確定結果がnullでも、公開状態の確認を案内して再送しない", async () => {
    const fetcher = fetchWith(Response.json(null));
    await expect(publishStaticMaster(base, token, master)).rejects.toThrow("公開完了を確認できません。最新の公開状態を確認してください。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("確定時の応答がJSONでなければ、公開状態の確認を案内して再送しない", async () => {
    const fetcher = fetchWith(new Response("<html>Unavailable</html>"));
    await expect(commitStaticTournament(base, token, tournament)).rejects.toThrow("公開APIの応答を読み取れません。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("大会は確定版番号の不一致を成功にせず、別経路にも送らない", async () => {
    const fetcher = fetchWith(Response.json({ revision: 8, status: "published", "published-revision": 7 }));
    await expect(commitStaticTournament(base, token, tournament)).rejects.toThrow("公開完了を確認できません。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("競合は従来どおり識別し、公開処理を繰り返さない", async () => {
    const fetcher = fetchWith(new Response("conflict", { status: 409 }));
    await expect(publishStaticMaster(base, token, master)).rejects.toThrow("公開処理が競合しています。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
