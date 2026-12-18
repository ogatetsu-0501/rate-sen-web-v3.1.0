import { beforeEach, expect, it, vi } from "vitest";
import { loadCommittedPlayers } from "../players";

const reads = vi.hoisted(() => ({ normal: vi.fn(), server: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  getDocs: reads.normal,
  getDocsFromServer: reads.server,
}));
vi.mock("../clients", () => ({ getWorkspaceFirebaseClients: () => ({ database: {} }) }));
vi.mock("../auth", () => ({ createOrRecoverAuthUser: vi.fn() }));

beforeEach(() => { vi.resetAllMocks(); });

it.each([false, true])("旧選手の未設定と明示的な無効・空欄を区別する（サーバー指定: %s）", async fromServer => {
  const records = [
    { "management-id": "01", "user-id": "old-1" },
    { "management-id": "02", "user-id": "old-2", "login-id": null, "is-active": false },
    { "management-id": "03", "user-id": "old-3", "login-id": "", "is-active": true,
      "is-login-enabled": false, "is-rating-participant": false },
    { "management-id": "04", "user-id": "old-4", "login-id": "current", "is-active": false, "is-login-enabled": true },
  ];
  const selectedRead = fromServer ? reads.server : reads.normal;
  const unusedRead = fromServer ? reads.normal : reads.server;
  selectedRead.mockResolvedValueOnce({ docs: records.map(record => ({ data: () => record })) });

  const players = await (fromServer ? loadCommittedPlayers(true) : loadCommittedPlayers());
  expect(selectedRead).toHaveBeenCalledTimes(1);
  expect(unusedRead).not.toHaveBeenCalled();
  expect(players).toMatchObject([
    { "management-id": "01", "login-id": "old-1", "is-active": true, "is-login-enabled": true, "is-rating-participant": true },
    { "management-id": "02", "login-id": "old-2", "is-active": false, "is-login-enabled": false, "is-rating-participant": true },
    { "management-id": "03", "login-id": "", "is-active": true, "is-login-enabled": false, "is-rating-participant": false },
    { "management-id": "04", "login-id": "current", "is-active": false, "is-login-enabled": true, "is-rating-participant": true },
  ]);
});
