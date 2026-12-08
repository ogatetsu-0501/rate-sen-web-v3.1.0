import { hydrateDomainCandidate, storePublicationDomains } from "./publication-candidate-storage.mjs";
import { readPublicationHead, updatePublicationState, activePublicationDomainLocks, assertPublicationReservation, PublicationBusyError, PublicationConflictError } from "./publication-store.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "./publication-api.mjs";
import { validateRatingHistory } from "../rating/rating-history-validation.mjs";
import { snapshotCatalogEntry, readSnapshotCatalog, matchesSnapshotCatalog } from "../tournaments/snapshot-catalog.mjs";
import { toTournamentSnapshot } from "../tournaments/validate.mjs";

const SNAPSHOT_PREFIX = "preview/snapshots/";
const CANDIDATE_PREFIX = "preview/publications/candidates/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 一度だけ行う保存形式移行。公開ファイル、計算結果、公開番号を変更しません。 */
export async function migrateTournamentSnapshots(bucket, admin, input) {
  assertGlobalPublisher(admin);
  const expected = input?.["expected-revision"];
  const mode = input?.mode;
  if (!Number.isSafeInteger(expected) || expected < 1 || !["dry-run", "apply"].includes(mode)) {
    throw new PublicationRequestError("移行モードまたは基準公開リビジョンが不正です。");
  }
  const head = await readPublicationHead(bucket);
  if (head.revision !== expected) throw new PublicationConflictError();
  const isPublished = head.status === "published" && head.record["published-revision"] === expected;
  if (!isPublished || Object.keys(activePublicationDomainLocks(head)).length) throw new PublicationBusyError();
  assertPublicationReservation(head);
  const publishedKey = head.record["published-candidate-key"] ?? head.candidateKey;
  if (publishedKey !== head.candidateKey || !head.candidateKey) throw new PublicationConflictError();

  const object = await bucket.get(head.candidateKey);
  if (!object) throw new PublicationRequestError("公開候補が不足しています。", 503);
  const raw = await object.json();
  const candidate = await hydrateDomainCandidate(bucket, raw);
  const index = JSON.parse(candidate.files["/data/tournaments/index.json"]);
  const ids = candidate["snapshot-ids"];
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  const valid = candidate.revision === expected && index["publish-revision"] === expected
    && Array.isArray(ids) && !!ids.length && entries.size === ids.length
    && index.tournaments.length === ids.length && new Set(ids).size === ids.length
    && ids.every(id => typeof id === "string" && UUID.test(id));
  if (!valid) throw new PublicationRequestError("大会一覧と原本参照が一致しません。", 503);
  const catalog = readSnapshotCatalog(candidate, index);
  const seen = new Set();
  const records = [];
  let beforeBytes = 0;
  let afterBytes = 0;
  let changed = 0;
  let missingInputs = 0;
  const encoder = new TextEncoder();
  // 全件の原本と公開一覧を先に照合します。検証が済むまでは書き込みません。
  for (const [position, id] of ids.entries()) {
    const stored = await bucket.get(SNAPSHOT_PREFIX + id + ".json");
    if (!stored) throw new PublicationRequestError("大会原本が不足しています。", 503);
    const record = await stored.json();
    const snapshot = toTournamentSnapshot(record.snapshot);
    const tournament = snapshot.tournament;
    const tournamentId = tournament["tournament-id"];
    const entry = entries.get(tournamentId);
    const asset = entry && JSON.parse(candidate.files[entry["asset-path"]]);
    const summary = catalog?.[position];
    const matches = !!entry && !seen.has(tournamentId) && asset?.["tournament-id"] === tournamentId
      && asset["held-on"] === tournament["held-on"] && asset.revision === tournament.revision
      && (!summary || matchesSnapshotCatalog(summary, id, tournament));
    if (!matches) throw new PublicationRequestError("大会原本と公開一覧が一致しません。", 503);
    seen.add(tournamentId);
    const isLegacy = record.snapshot.version === 1;
    if (isLegacy) changed++;
    if (!summary?.["statistics-input"]) missingInputs++;
    beforeBytes += encoder.encode(JSON.stringify(record.snapshot)).byteLength;
    afterBytes += encoder.encode(JSON.stringify(snapshot)).byteLength;
    records.push({ id, record, snapshot, summary, isLegacy });
  }
  validateRatingHistory(candidate["rating-replay-history"], records.map(item => item.snapshot));
  if (!Array.isArray(candidate["calculation-players"])) throw new PublicationRequestError("確定済み選手属性が不足しています。", 503);
  const result = { revision: expected, "tournament-count": records.length, "converted-count": changed,
    "missing-statistics-input-count": missingInputs, "before-bytes": beforeBytes, "after-bytes": afterBytes };
  if (mode === "dry-run") return { ...result, status: "dry-run" };
  if (!changed && !missingInputs && raw["snapshot-format"] === 2 && raw["domain-references"] && raw["index-file"]) return { ...result, status: "already-migrated" };

  // 旧原本のIDは上書きしません。途中停止時は旧候補が参照されたままです。
  const nextIds = [];
  const nextCatalog = [];
  for (const item of records) {
    const id = item.isLegacy ? crypto.randomUUID() : item.id;
    if (item.isLegacy) {
      await bucket.put(SNAPSHOT_PREFIX + id + ".json", JSON.stringify({ ...item.record, snapshot: item.snapshot }), {
        httpMetadata: { contentType: "application/json" },
      });
    }
    // 保存先を再取得し、原本自体の内容も完全一致することを確認します。
    if (item.isLegacy) {
      const saved = await bucket.get(SNAPSHOT_PREFIX + id + ".json");
      if (!saved || JSON.stringify((await saved.json()).snapshot) !== JSON.stringify(item.snapshot)) {
        throw new PublicationRequestError("移行後の大会原本が一致しません。", 503);
      }
    }
    nextIds.push(id);
    // 未生成の統計入力に限り、一度だけ移行時に抽出します。
    nextCatalog.push(item.summary?.["statistics-input"]
      ? { ...item.summary, id }
      : snapshotCatalogEntry(id, item.snapshot.tournament, item.snapshot.matches));
  }
  const domains = await storePublicationDomains(bucket, candidate.files, candidate);
  const { files, "file-references": oldReferences, ...metadata } = raw;
  const key = CANDIDATE_PREFIX + crypto.randomUUID() + ".json";
  await bucket.put(key, JSON.stringify({ ...metadata, ...domains,
    "snapshot-ids": nextIds, "snapshot-catalog": nextCatalog, "snapshot-format": 2 }), { httpMetadata: { contentType: "application/json" } });
  // 新候補を再取得して、全公開ファイルがバイト単位で同一であることを確認します。
  const newObject = await bucket.get(key);
  const next = await hydrateDomainCandidate(bucket, await newObject.json());
  if (Object.keys(next.files).length !== Object.keys(candidate.files).length
    || !Object.entries(candidate.files).every(([path, content]) => next.files[path] === content)) {
    throw new PublicationRequestError("移行後の公開ファイルが一致しません。", 503);
  }
  readSnapshotCatalog(next, index);
  // CASで現在・配信済み参照を一度に切り替えます。公開番号・配信内容は変更しません。
  await updatePublicationState(bucket, head, { "candidate-key": key, "published-candidate-key": key,
    "snapshot-migration-backup-key": head.candidateKey });
  return { ...result, status: "migrated" };
}
