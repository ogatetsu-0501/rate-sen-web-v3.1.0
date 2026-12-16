import { afterEach, expect, it, vi } from "vitest";
import { PublicationReflectionPending, readWhilePublicationReflects } from "../publicationReflection";

afterEach(() => vi.useRealTimers());

it("公開成功直後の古い版を破棄し、読取だけを有限回やり直す", async () => {
  vi.useFakeTimers();
  const updated = { revision: 8 };
  const read = vi.fn<() => Promise<typeof updated>>()
    .mockRejectedValueOnce(new PublicationReflectionPending())
    .mockRejectedValueOnce(new PublicationReflectionPending())
    .mockResolvedValueOnce(updated);
  const waiting = vi.fn();
  const result = readWhilePublicationReflects(read, () => true, waiting);
  await vi.advanceTimersByTimeAsync(8000);
  await expect(result).resolves.toEqual(updated);
  expect(read).toHaveBeenCalledTimes(3);
  expect(waiting).toHaveBeenCalledTimes(2);
});

it("反映が揃わない場合も4回で停止し、401やDBエラーでは再試行しない", async () => {
  vi.useFakeTimers();
  const waiting = vi.fn();
  const read = vi.fn().mockRejectedValue(new PublicationReflectionPending());
  const settled = expect(readWhilePublicationReflects(read, () => true, waiting)).rejects.toBeInstanceOf(PublicationReflectionPending);
  await vi.advanceTimersByTimeAsync(8000);
  await settled;
  expect(read).toHaveBeenCalledTimes(4);
  for (const failure of ["HTTP 401", "HTTP 403", "HTTP 409", "データ形式エラー", "DB unavailable"]) {
    const rawError = new Error(failure);
    const failed = vi.fn().mockRejectedValue(rawError);
    await expect(readWhilePublicationReflects(failed, () => true, waiting)).rejects.toBe(rawError);
    expect(failed).toHaveBeenCalledTimes(1);
  }
});

it("アンマウントや新しい読込後は再試行しない", async () => {
  vi.useFakeTimers();
  let current = true;
  const read = vi.fn().mockRejectedValue(new PublicationReflectionPending());
  const result = readWhilePublicationReflects(read, () => current, () => { current = false; });
  await vi.advanceTimersByTimeAsync(350);
  await expect(result).resolves.toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
});
