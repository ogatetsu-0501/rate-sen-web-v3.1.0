const PUBLIC_READ_TIMEOUT_MS = 30_000;

/** ヘッダーだけでなくJSON本文までを一つの読取り期限で扱う。 */
export async function withPublicReadDeadline<T>(label: string, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PUBLIC_READ_TIMEOUT_MS);
  try {
    return await read(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`${label}の読み込みがタイムアウトしました。再試行してください。`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
