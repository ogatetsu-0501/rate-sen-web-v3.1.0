import { afterEach, expect, it, vi } from "vitest";
import { withReadDeadline } from "../readDeadline";
import { deferred } from "./fixtures/deferred";

afterEach(() => { vi.useRealTimers(); });

it.each(["success", "failure"])("中断を処理しない読取も期限で終了し、遅い%sで結果を上書きしない", async (lateResult) => {
  vi.useFakeTimers();
  const late = deferred<string>();
  const read = vi.fn((_signal: AbortSignal) => late.promise);
  const result = withReadDeadline("合成結果", read);
  const rejected = expect(result).rejects.toThrow("合成結果の読み込みがタイムアウトしました。再試行してください。");
  const signal = read.mock.calls[0][0];
  let settled = false;
  const markSettled = () => { settled = true; };
  void result.then(markSettled, markSettled);

  await vi.advanceTimersByTimeAsync(29_999);
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(signal.aborted).toBe(true);
  expect(settled).toBe(true);
  // ここで応答を確定させる。期限で拒否されていなければ成功か元エラーになり、期待と一致しない。
  if (lateResult === "success") late.resolve("遅い旧結果");
  else late.reject(new Error("遅い旧エラー"));
  await rejected;
  await expect(withReadDeadline("次の読取", async () => "新結果")).resolves.toBe("新結果");
  expect(vi.getTimerCount()).toBe(0);
});

it("期限前に失敗した読取は元のエラーを返し、タイマーを残さない", async () => {
  vi.useFakeTimers();
  const error = new Error("合成通信エラー");
  const read = vi.fn(async (_signal: AbortSignal) => { throw error; });
  await expect(withReadDeadline("合成結果", read)).rejects.toBe(error);
  expect(read.mock.calls[0][0].aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
