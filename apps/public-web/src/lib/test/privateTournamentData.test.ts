import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
import { loadDecryptedTournamentData } from "../privateTournamentData";

const services = vi.hoisted(() => ({
  decrypt: vi.fn(), loadMonth: vi.fn(), loadAsset: vi.fn(),
}));
vi.mock("@shared/crypto", () => ({ decryptJson: services.decrypt }));
vi.mock("../publicData", () => ({
  loadMonthlyTournamentData: services.loadMonth,
  loadTournamentAssetV2: services.loadAsset,
}));

const legacy: PublicTournamentIndexEntry = {
  "tournament-id": "old", "tournament-name": "旧形式", "held-on": "2026-11-10",
  month: "2026-11", "participant-ids": [], "top-four": [],
};
const current: PublicTournamentIndexEntry = {
  ...legacy, "tournament-id": "new", "tournament-name": "個別形式", "asset-path": "/data/tournaments/2026-11/new.json",
};
const envelope = { "key-id": "fixture-key", iv: "", ciphertext: "fixture" };
const keys: PrivateDataKeyDocument = { "active-key-id": "fixture-key", "updated-at": "", keys: { "fixture-key": "synthetic" } };

describe("本人大会の復号済みデータ", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    services.loadMonth.mockResolvedValue({ month: legacy.month, tournaments: { old: {} }, "private-data": envelope });
    services.loadAsset.mockResolvedValue({ "public-data": {}, "private-data": envelope });
  });

  it("月別結果が壊れていたらキャッシュせず、再読込で旧形式も復元できる", async () => {
    services.decrypt.mockResolvedValueOnce({ tournaments: [] }).mockResolvedValueOnce({
      tournaments: { old: { results: { playable: [0, 4], pending: [null, 0] }, "bey-entries": {} } },
    });
    await expect(loadDecryptedTournamentData([legacy], keys)).rejects.toThrow("非公開データの形式が不正");
    const [loaded] = await loadDecryptedTournamentData([legacy], keys);
    expect(loaded.privateData.results).toStrictEqual({ playable: [0, 4] });
    expect(services.decrypt).toHaveBeenCalledTimes(2);
  });

  it.each([
    { results: { m: ["4", 2] }, "bey-entries": {} },
    { results: { m: [4, 2] }, "bey-entries": [] },
  ])("個別結果の不正なスコアやベイ構成を表示へ渡さない (%#)", async entry => {
    services.decrypt.mockResolvedValue(entry);
    await expect(loadDecryptedTournamentData([current], keys)).rejects.toThrow(/形式が不正|詳細データが不正/);
  });

  it("個別形式でも0点は表示用の結果に残る", async () => {
    services.decrypt.mockResolvedValue({ results: { m: [4, 0] }, "bey-entries": {} });
    const [loaded] = await loadDecryptedTournamentData([current], keys);
    expect(loaded.privateData.results).toStrictEqual({ m: [4, 0] });
  });
});
