import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
let loadDecryptedTournamentData: typeof import("../privateTournamentData").loadDecryptedTournamentData;

const services = vi.hoisted(() => ({
  decrypt: vi.fn(), loadAsset: vi.fn(),
}));
vi.mock("@shared/crypto", () => ({ decryptJson: services.decrypt }));
vi.mock("../publicData", () => ({
  loadTournamentAssetV2: services.loadAsset,
}));

const current: PublicTournamentIndexEntry = {
  "tournament-id": "new", "tournament-name": "個別形式", "held-on": "2026-11-10",
  month: "2026-11", "participant-ids": [], "top-four": [], "asset-path": "/data/tournaments/2026-11/new.json",
};
const envelope = { "key-id": "fixture-key", iv: "", ciphertext: "fixture" };
const keys: PrivateDataKeyDocument = { "active-key-id": "fixture-key", "updated-at": "", keys: { "fixture-key": "synthetic" } };

describe("本人大会の復号済みデータ", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.resetModules();
    ({ loadDecryptedTournamentData } = await import("../privateTournamentData"));
    services.loadAsset.mockResolvedValue({ "public-data": {}, "private-data": envelope });
  });

  it("個別大会アセットを一覧順に復号する", async () => {
    const second = { ...current, "tournament-id": "second", "asset-path": "/data/tournaments/2026-11/second.json" };
    services.decrypt.mockResolvedValue({ results: { m: [4, 0], pending: [null, 0] }, "bey-entries": {} });
    const loaded = await loadDecryptedTournamentData([current, second], keys);
    expect(services.loadAsset.mock.calls).toEqual([[current], [second]]);
    expect(loaded.map(entry => entry.index["tournament-id"])).toEqual(["new", "second"]);
    expect(loaded[0].privateData.results).toEqual({ m: [4, 0] });
  });

  it.each([
    { results: { m: ["4", 2] }, "bey-entries": {} },
    { results: { m: [4, 2] }, "bey-entries": [] },
  ])("個別結果の不正なスコアやベイ構成を表示へ渡さない (%#)", async entry => {
    services.decrypt.mockResolvedValue(entry);
    await expect(loadDecryptedTournamentData([current], keys)).rejects.toThrow(/形式が不正|詳細データが不正/);
  });

  it("個別の復号エラーだけ固定案内にし、再読み込みで0点を復元できる", async () => {
    services.decrypt.mockRejectedValueOnce(new DOMException("synthetic decrypt detail", "OperationError"))
      .mockResolvedValueOnce({ results: { m: [4, 0] }, "bey-entries": {} });
    await expect(loadDecryptedTournamentData([current], keys)).rejects.toThrow(
      /^大会の詳細データを開けませんでした。公開情報を再読み込みしてください。$/,
    );
    expect(services.decrypt).toHaveBeenCalledTimes(1);
    const [loaded] = await loadDecryptedTournamentData([current], keys);
    expect(loaded.privateData.results).toStrictEqual({ m: [4, 0] });
  });

  it("個別の鍵不在は既存の案内を維持し、復号は試さない", async () => {
    await expect(loadDecryptedTournamentData([current], { ...keys, keys: {} }))
      .rejects.toThrow("大会 new の復号鍵が見つかりません。");
    expect(services.decrypt).not.toHaveBeenCalled();
  });

  it("個別形式でも0点は表示用の結果に残る", async () => {
    services.decrypt.mockResolvedValue({ results: { m: [4, 0] }, "bey-entries": {} });
    const [loaded] = await loadDecryptedTournamentData([current], keys);
    expect(loaded.privateData.results).toStrictEqual({ m: [4, 0] });
  });
});
