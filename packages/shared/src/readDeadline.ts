const READ_TIMEOUT_MS = 30_000;

/** ヘッダーだけでなくJSON本文までを一つの読取り期限で扱う。 */
export async function withReadDeadline<T>(label: string, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      const error = new Error(`${label}の読み込みがタイムアウトしました。再試行してください。`);
      // 通信は止める。signalを無視するアダプターでも呼び出し側は待ち続けない。
      reject(error);
      controller.abort();
    }, READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([read(controller.signal), deadline]);
  } finally {
    clearTimeout(timeout);
  }
}
