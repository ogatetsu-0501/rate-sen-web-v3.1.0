import { describe, expect, it } from "vitest";
import { createWorkspaceRefreshGate } from "../workspaceRefreshGate";

describe("管理画面で重なった再読込の結果", () => {
  it("新しい結果の後で古い要求が成功または失敗しても、古い表示やエラーを適用しない", async () => {
    const gate = createWorkspaceRefreshGate();
    let releaseOld!: () => void;
    const oldReady = new Promise<void>(resolve => { releaseOld = resolve; });
    const old = gate.begin();
    const displayed: string[] = [];
    const slow = oldReady.then(() => { if (old()) displayed.push("old"); });
    const latest = gate.begin();
    if (latest()) displayed.push("latest");
    releaseOld();
    await slow;
    expect(displayed).toEqual(["latest"]);
    expect(old()).toBe(false);
  });

  it("現在の読込を妨げずに処理を追い、新しい読込と画面の終了で無効にする", () => {
    const gate = createWorkspaceRefreshGate();
    const reading = gate.begin();
    const calculation = gate.capture();
    expect(reading()).toBe(true);
    expect(calculation()).toBe(true);

    const reloading = gate.begin();
    expect(calculation()).toBe(false);
    const otherCalculation = gate.capture();
    expect(reloading()).toBe(true);
    expect(otherCalculation()).toBe(true);
    gate.invalidate();
    expect(otherCalculation()).toBe(false);
  });

  it("画面を閉じた後の結果を無効にし、後で開始する読込は使える", () => {
    const gate = createWorkspaceRefreshGate();
    const current = gate.begin();
    gate.invalidate();
    expect(current()).toBe(false);
    expect(gate.begin()()).toBe(true);
  });
});
