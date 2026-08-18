import type { EncryptedPayload } from "./types";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** Web Cryptoへ渡すバイト列を、SharedArrayBufferを含まない通常のArrayBufferへ正規化します。 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

/** AES-GCM用の256bit鍵を生成し、Firestoreへ保存できるBase64文字列へ変換します。 */
export async function generateAesKeyBase64(): Promise<string> {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const rawKey = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64(new Uint8Array(rawKey));
}

async function importAesKey(keyBase64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(base64ToBytes(keyBase64)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

/** JSON化できる値をAES-GCMで暗号化します。IVは暗号化ごとに新しく生成します。 */
export async function encryptJson(
  value: unknown,
  keyId: string,
  keyBase64: string,
): Promise<EncryptedPayload> {
  const key = await importAesKey(keyBase64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plainBytes),
  );
  return {
    "key-id": keyId,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/** AES-GCMで暗号化されたJSONを復号します。 */
export async function decryptJson<T>(
  payload: EncryptedPayload,
  keyBase64: string,
): Promise<T> {
  const key = await importAesKey(keyBase64);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(base64ToBytes(payload.iv)) },
    key,
    toArrayBuffer(base64ToBytes(payload.ciphertext)),
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}
