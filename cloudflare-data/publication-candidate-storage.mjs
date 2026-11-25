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

/** 公開ファイルを更新系統ごとにまとめます。一覧は大会系統に含めます。 */
export function groupCandidateFiles(files) {
  const groups = { "tournament-rating": {}, players: {}, parts: {}, notices: {} };
  const masterPaths = {
    "/data/players.json": "players",
    "/data/parts.json": "parts",
    "/data/notices.json": "notices",
  };
  for (const [path, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const domain = masterPaths[path] ?? "tournament-rating";
    Object.defineProperty(groups[domain], path, { value: content, enumerable: true });
  }
  return Object.fromEntries(Object.entries(groups).map(([domain, group]) => [domain, JSON.stringify(group)]));
}

/** 4系統の内容を保存し、未変更系統の参照を再利用します。 */
export async function storeCandidateDomains(bucket, files, previousReferences = {}) {
  return storeCandidateFiles(bucket, groupCandidateFiles(files), previousReferences);
}

/** 系統別参照を復元し、従来の公開ファイル一覧に戻します。 */
export async function hydrateDomainCandidate(bucket, candidate) {
  if (!candidate["domain-references"]) return hydrateCandidate(bucket, candidate);
  const references = candidate["domain-references"];
  const domains = Object.keys(groupCandidateFiles({}));
  if (Object.keys(references).length !== domains.length || !domains.every(domain => Object.hasOwn(references, domain))) {
    throw new Error("公開候補の系統参照が不正です。");
  }
  const restored = await hydrateCandidate(bucket, { "file-references": references });
  const files = {};
  for (const domain of domains) {
    const group = JSON.parse(restored.files[domain]);
    if (!group || typeof group !== "object" || Array.isArray(group)) throw new Error("公開系統の形式が不正です。");
    for (const [path, content] of Object.entries(group)) {
      if (Object.hasOwn(files, path) || typeof content !== "string") throw new Error("公開系統のファイルが不正です。");
      Object.defineProperty(files, path, { value: content, enumerable: true });
    }
  }
  return { ...candidate, files };
}

/** 更新対象の系統だけ保存し、他系統の参照はそのまま引き継ぎます。
 * 呼び出し元で編集権限と系統ロックを確認することが前提です。
 */
export async function storeChangedCandidateDomains(bucket, changedFiles, previousReferences, updatedDomains) {
  const domains = Object.keys(groupCandidateFiles({}));
  const validDomains = Array.isArray(updatedDomains) && !!updatedDomains.length
    && updatedDomains.every(domain => domains.includes(domain));
  if (!validDomains) throw new Error("更新対象の系統が不正です。");
  const selected = new Set(updatedDomains);
  const groups = groupCandidateFiles(changedFiles);
  const changed = {};
  for (const domain of domains) {
    if (selected.has(domain)) {
      changed[domain] = groups[domain];
      continue;
    }
    if (groups[domain] !== "{}") throw new Error("更新対象外のファイルが含まれています。");
    if (!HASH.test(previousReferences?.[domain] ?? "")) throw new Error("既存系統の参照が不正です。");
  }
  const references = await storeCandidateFiles(bucket, changed, previousReferences);
  return Object.fromEntries(domains.map(domain => [domain, references[domain] ?? previousReferences[domain]]));
}
