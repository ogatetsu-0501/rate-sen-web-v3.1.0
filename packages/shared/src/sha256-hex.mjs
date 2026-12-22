/** 呼出元で確定したバイト列を対象に、SHA-256の小文字16進値を返します。
 * @param {BufferSource} bytes
 */
export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
