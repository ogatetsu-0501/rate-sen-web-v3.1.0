const READ_TIMEOUT_MS = 30_000;

/** ヘッダーだけでなくJSON本文までを一つの読取り期限で扱う。 */
export async function withReadDeadline<T>(label: string, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      const error = new Error(`${label}の読み込みがタイムアウトしました。再試行してください。`);
      // 読み取りの中断を要求し、通信側が応じなくても呼び出し側の待機は期限で終えます。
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
