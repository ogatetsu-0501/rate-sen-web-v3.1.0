// 公開ファイルを内容ハッシュで識別し、変更のないファイルを再保存しません。
const PREFIX = "preview/publications/objects/";
const HASH = /^[a-f0-9]{64}$/;

/** UTF-8の内容から不変オブジェクトの識別子を生成します。 */
async function digest(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** 既存候補の参照を再利用し、変更された内容だけを保存します。 */
export async function storeCandidateFiles(bucket, files, previousReferences = {}) {
  const references = {};
  for (const [path, content] of Object.entries(files)) {
    if (typeof content !== "string") throw new Error("公開ファイルの形式が不正です。");
    const hash = await digest(content);
    if (previousReferences[path] !== hash) {
      await bucket.put(PREFIX + hash + ".json", content, {
        httpMetadata: { contentType: "application/json" },
      });
    }
    references[path] = hash;
  }
  return references;
}

/** 旧形式と参照形式を同じ候補データとして読み込みます。 */
export async function hydrateCandidate(bucket, candidate) {
  if (candidate.files) return candidate;
  const references = candidate["file-references"];
  if (!references || typeof references !== "object" || Array.isArray(references)) {
    throw new Error("公開候補のファイル参照が不正です。");
  }
  const files = {};
  for (const [path, hash] of Object.entries(references)) {
    if (typeof hash !== "string" || !HASH.test(hash)) throw new Error("公開ファイル参照が不正です。");
    const object = await bucket.get(PREFIX + hash + ".json");
    if (!object) throw new Error("公開ファイル原本がありません。");
    const content = await object.text();
    if (await digest(content) !== hash) throw new Error("公開ファイル原本が一致しません。");
    Object.defineProperty(files, path, { value: content, enumerable: true });
  }
  return { ...candidate, files };
}
