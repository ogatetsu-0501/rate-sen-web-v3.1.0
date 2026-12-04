import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

const BACKUP_CONTEXT = "beyrate-player-auth-migration-backup-v1";

/** 運営用鍵とは別の32バイト鍵を使用し、原本は平文で書き出しません。 */
export function readBackupKey(value) {
  const encoded = typeof value === "string" ? value.trim() : "";
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error("バックアップ専用鍵の形式が不正です。");
  }
  return key;
}

export function decryptMigrationBackup(text, key, context = BACKUP_CONTEXT) {
  const envelope = JSON.parse(text);
  if (envelope?.version !== 1 || envelope.algorithm !== "aes-256-gcm") throw new Error("バックアップ形式が不正です。");
  const iv = Buffer.from(envelope.iv, "base64");
  const tag = Buffer.from(envelope.tag, "base64");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("バックアップ形式が不正です。");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(tag);
  const bytes = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
  return JSON.parse(bytes.toString("utf8"));
}

/** 新規ファイルだけ作成し、同期・復号照合が成功してから移行を許可します。 */
export async function saveMigrationBackup(path, key, original, context = BACKUP_CONTEXT) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(original), "utf8"), cipher.final()]);
  const envelope = { version: 1, algorithm: "aes-256-gcm", iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") };
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(envelope), "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  const restored = decryptMigrationBackup(await readFile(path, "utf8"), key, context);
  if (!isDeepStrictEqual(restored, original)) throw new Error("バックアップの復号照合に失敗しました。");
}
