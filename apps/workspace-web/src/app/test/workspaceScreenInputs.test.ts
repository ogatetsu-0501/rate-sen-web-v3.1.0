import { describe, expect, it, vi } from "vitest";
import { workspaceScreenInputs } from "../workspaceScreenInputs";

describe("workspace screen boundary", () => {
  it("keeps the same screen records and operations without the shell recovery or extra data", () => {
    const players: unknown[] = [];
    const tournaments: unknown[] = [];
    const notices: unknown[] = [];
    const saveMatch = vi.fn();
    const readPrivateData = vi.fn();
    const workspace = {
      data: { players, tournaments, notices, get extraData() { return readPrivateData(); } },
      partsData: {},
      isBusy: true,
      handleSaveMatch: saveMatch,
      get handleRestoreTerminalDataFromCloud() { return readPrivateData(); },
    } as unknown as Parameters<typeof workspaceScreenInputs>[0];

    const screens = workspaceScreenInputs(workspace);
    expect(Object.keys(screens.data).sort()).toEqual(["notices", "players", "tournaments"]);
    expect(screens.data.players).toBe(players);
    expect(screens.data.tournaments).toBe(tournaments);
    expect(screens.data.notices).toBe(notices);
    expect(screens.partsData).toBe(workspace.partsData);
    expect(screens.handleSaveMatch).toBe(saveMatch);
    expect(screens.isBusy).toBe(true);
    expect(screens).not.toHaveProperty("handleRestoreTerminalDataFromCloud");
    expect(readPrivateData).not.toHaveBeenCalled();
    const withFloor = workspaceScreenInputs({ data: { players, tournaments, notices, "player-id-floor": 42 }, partsData: {}, isBusy: true } as unknown as Parameters<typeof workspaceScreenInputs>[0]);
    expect(withFloor.data["player-id-floor"]).toBe(42);
  });
});
