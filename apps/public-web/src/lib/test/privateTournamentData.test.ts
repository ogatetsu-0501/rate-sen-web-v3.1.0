import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrivateDataKeyDocument, PublicTournamentIndexEntry } from "@shared/types";
let loadDecryptedTournamentData: typeof import("../privateTournamentData").loadDecryptedTournamentData;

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

function monthlyFixture(ciphertext: string) {
  return { month: legacy.month, tournaments: { old: {} }, "private-data": { ...envelope, ciphertext } };
}

function monthlyResult(score: [number, number]) {
  return { tournaments: { old: { results: { playable: score }, "bey-entries": {} } } };
}

describe("本人大会の復号済みデータ", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.resetModules();
    ({ loadDecryptedTournamentData } = await import("../privateTournamentData"));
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

  it("同じ月・鍵IDでも、再取得された本文の試合結果を表示する", async () => {
    const previous = monthlyFixture("previous");
    const updated = monthlyFixture("updated");
    services.loadMonth.mockResolvedValueOnce(previous).mockResolvedValue(updated);
    services.decrypt.mockResolvedValueOnce(monthlyResult([0, 4])).mockResolvedValue(monthlyResult([4, 0]));

    const [first] = await loadDecryptedTournamentData([legacy], keys);
    const [second] = await loadDecryptedTournamentData([legacy], keys);
    expect(first.privateData.results).toStrictEqual({ playable: [0, 4] });
    expect(second.privateData.results).toStrictEqual({ playable: [4, 0] });
    expect(services.decrypt).toHaveBeenCalledTimes(2);
  });

  it("同じ本文・鍵文書の同時表示は復号を共有する", async () => {
    services.loadMonth.mockResolvedValue(monthlyFixture("concurrent"));
    services.decrypt.mockResolvedValue(monthlyResult([4, 1]));
    const reads = await Promise.all([
      loadDecryptedTournamentData([legacy], keys),
      loadDecryptedTournamentData([legacy], keys),
    ]);
    expect(reads.map(([result]) => result.privateData.results)).toStrictEqual([
      { playable: [4, 1] }, { playable: [4, 1] },
    ]);
    expect(services.decrypt).toHaveBeenCalledTimes(1);
  });

  it("遅れて失敗した古い本文は、新しい本文の復号結果を捨てない", async () => {
    const previous = monthlyFixture("slow");
    const updated = monthlyFixture("current");
    let rejectPrevious!: (error: Error) => void;
    const pending = new Promise<never>((_, reject) => { rejectPrevious = reject; });
    services.loadMonth.mockResolvedValueOnce(previous).mockResolvedValue(updated);
    services.decrypt.mockResolvedValue(monthlyResult([4, 1])).mockReturnValueOnce(pending);
    const reads = Promise.allSettled([
      loadDecryptedTournamentData([legacy], keys),
      loadDecryptedTournamentData([legacy], keys),
    ]);
    await vi.waitFor(() => expect(services.loadMonth).toHaveBeenCalledTimes(2));
    rejectPrevious(new Error("旧本文の読み取りが失敗"));
    const [oldRead, newRead] = await reads;
    expect(oldRead).toEqual({ status: "rejected", reason: new Error("大会の非公開データを読み取れませんでした。") });
    expect(newRead).toMatchObject({ status: "fulfilled", value: [{ privateData: { results: { playable: [4, 1] } } }] });
    await loadDecryptedTournamentData([legacy], keys);
    expect(services.decrypt).toHaveBeenCalledTimes(2);
  });

  it.each([legacy, current])("$tournament-id の復号例外だけを共通の日本語案内にする", async index => {
    services.decrypt.mockRejectedValueOnce(new Error("synthetic reader dependency detail"));
    await expect(loadDecryptedTournamentData([index], keys))
      .rejects.toThrow(/^大会の非公開データを読み取れませんでした。$/);
    if (index === legacy) services.decrypt.mockResolvedValueOnce(monthlyResult([4, 0]));
    else services.decrypt.mockResolvedValueOnce({ results: { playable: [4, 0] }, "bey-entries": {} });
    const [loaded] = await loadDecryptedTournamentData([index], keys);
    expect(loaded.privateData.results).toStrictEqual({ playable: [4, 0] });
  });

  it.each([legacy, current])("$tournament-id の鍵不足を復号エラー扱いにしない", async index => {
    await expect(loadDecryptedTournamentData([index], { ...keys, keys: {} })).rejects.toThrow(/復号鍵.*見つかりません/);
    expect(services.decrypt).not.toHaveBeenCalled();
  });

  it.each([legacy, current])("$tournament-id の既存404案内を変更しない", async index => {
    const reason = new Error("公開データを取得できませんでした (404)。");
    const load = index === legacy ? services.loadMonth : services.loadAsset;
    load.mockRejectedValueOnce(reason);
    await expect(loadDecryptedTournamentData([index], keys)).rejects.toBe(reason);
    expect(services.decrypt).not.toHaveBeenCalled();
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
