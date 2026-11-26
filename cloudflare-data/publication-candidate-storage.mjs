// 公開ファイルを内容ハッシュで識別し、変更のないファイルを再保存しません。
const PREFIX = "preview/publications/objects/";
const HASH = /^[a-f0-9]{64}$/;
const INDEX_PATH = "/data/tournaments/index.json";
const MASTER_DOMAINS = {
  "/data/players.json": "players",
  "/data/parts.json": "parts",
  "/data/notices.json": "notices",
};

/** 大会一覧以外の公開ファイルを所属系統へ割り当てます。 */
function fileDomain(path) {
  return Object.hasOwn(MASTER_DOMAINS, path) ? MASTER_DOMAINS[path] : "tournament-rating";
}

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
  for (const [path, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (typeof content !== "string") throw new Error("公開ファイルの形式が不正です。");
    const domain = fileDomain(path);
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
  if (typeof references !== "object" || Array.isArray(references)
    || Object.keys(references).length !== domains.length || !domains.every(domain => Object.hasOwn(references, domain))) {
    throw new Error("公開候補の系統参照が不正です。");
  }
  const restored = await hydrateCandidate(bucket, { "file-references": references });
  const files = {};
  for (const domain of domains) {
    const group = JSON.parse(restored.files[domain]);
    if (!group || typeof group !== "object" || Array.isArray(group)) throw new Error("公開系統の形式が不正です。");
    for (const [path, content] of Object.entries(group)) {
      const isValid = !Object.hasOwn(files, path) && typeof content === "string" && fileDomain(path) === domain;
      if (!isValid) throw new Error("公開系統のファイルが不正です。");
      Object.defineProperty(files, path, { value: content, enumerable: true, writable: true, configurable: true });
    }
  }
  // 新形式の一覧は全体公開番号と一緒に候補メタデータへ保存します。
  // 旧参照形式の一覧は大会系統に含まれているので、そのまま復元します。
  if (Object.hasOwn(candidate, "index-file")) {
    if (typeof candidate["index-file"] !== "string" || Object.hasOwn(files, INDEX_PATH)) {
      throw new Error("公開一覧の保存形式が不正です。");
    }
    files[INDEX_PATH] = candidate["index-file"];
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

/**
 * 大会一覧の全体公開番号は毎回更新されるため、系統から切り離します。
 * 同じ内容の系統は原本の参照を引き継ぎ、変更系統だけハッシュ計算・保存します。
 */
export async function storePublicationDomains(bucket, files, previous) {
  const { [INDEX_PATH]: indexFile, ...domainFiles } = files;
  if (typeof indexFile !== "string") throw new Error("公開一覧が不足しています。");

  const previousReferences = previous?.["index-file"] ? previous["domain-references"] : undefined;
  const groups = groupCandidateFiles(domainFiles);
  const changed = {};
  const references = {};
  const previousFiles = previous?.files ?? {};
  for (const domain of Object.keys(groups)) {
    const oldEntries = Object.entries(previousFiles).filter(([path]) => path !== INDEX_PATH && fileDomain(path) === domain);
    const newEntries = Object.entries(domainFiles).filter(([path]) => fileDomain(path) === domain);
    const sameContent = oldEntries.length === newEntries.length
      && newEntries.every(([path, content]) => previousFiles[path] === content);
    const reference = previousReferences?.[domain];
    if (sameContent && typeof reference === "string" && HASH.test(reference)) {
      references[domain] = reference;
    } else {
      changed[domain] = groups[domain];
    }
  }
  const saved = await storeCandidateFiles(bucket, changed, previousReferences);
  return { "index-file": indexFile, "domain-references": { ...references, ...saved } };
}
