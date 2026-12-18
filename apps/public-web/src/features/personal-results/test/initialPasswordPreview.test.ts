import { afterEach, expect, it, vi } from "vitest";
import { setInitialPasswordForLoginId } from "../initialPassword";
import { getFirebaseClients } from "@public/lib/firebase";

vi.mock("@public/lib/firebase", () => ({ getFirebaseClients: vi.fn(), userIdToEmail: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it("並行稼働中はFirebase Auth・Firestoreに接続する前に初回設定を拒否する", async () => {
  vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", "https://example.workers.dev");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
  await expect(setInitialPasswordForLoginId("sample", "password")).rejects.toThrow("正式サイト");
  expect(getFirebaseClients).not.toHaveBeenCalled();
});
