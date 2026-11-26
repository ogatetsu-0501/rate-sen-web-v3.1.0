import { masterDraftContext, findMasterPublicationReceipt } from "./master-publication-receipt.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { assertGlobalPublisher, PublicationRequestError } from "./publication-api.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const NOTICE_PATH = "/data/notices.json";
const INDEX_PATH = "/data/tournaments/index.json";
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const NOTICE_FIELDS = ["published-on", "title", "url"];

/** 日付とリンクを検証し、公開可能な項目だけを取り出します。 */
function normalizeNotice(value, id, existing, timestamp) {
  const hasFields = !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === NOTICE_FIELDS.length
    && NOTICE_FIELDS.every(field => typeof value[field] === "string");
  if (!hasFields) throw new PublicationRequestError("お知らせの入力形式が不正です。");
  const date = value["published-on"];
  const title = value.title.trim();
  const url = value.url.trim();
  const parsedDate = new Date(date);
  const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
  if (!isValidDate || !title || title.length > 20000 || url.length > 4000) {
    throw new PublicationRequestError("掲載日・本文・リンクを確認してください。");
  }
  if (url) {
    let protocol;
    try { protocol = new URL(url).protocol; } catch {
      throw new PublicationRequestError("お知らせのリンクが不正です。");
    }
    if (!["http:", "https:"].includes(protocol)) throw new PublicationRequestError("お知らせのリンクが不正です。");
  }
  return {
    "notice-id": id, "published-on": date, title, url,
    "created-at": existing?.["created-at"] ?? timestamp,
    "updated-at": timestamp,
  };
}

/**
 * 指定されたお知らせ1件だけを確定します。
 * 元大会・選手・パーツ・レート・統計・暗号文は配信済み候補をそのまま引き継ぎます。
 * 未配信の候補がある間は新しい候補で置き換えません。
 */
export async function stageNoticePublication(bucket, admin, input) {
  assertGlobalPublisher(admin);
  const expected = input?.["expected-revision"];
  const id = input?.["notice-id"];
  const notice = input?.notice;
  const isValid = Number.isSafeInteger(expected) && expected >= 1
    && typeof id === "string" && ID_PATTERN.test(id)
    && Object.hasOwn(input, "notice");
  if (!isValid) throw new PublicationRequestError("お知らせIDまたは基準公開リビジョンが不正です。");
  const draftContext = masterDraftContext(input, id);
  const receipt = await findMasterPublicationReceipt(bucket, admin, input, draftContext);
  if (receipt) return receipt;
  return withPublicationDomainLock(bucket, "notice-update", admin.uid, expected, lock =>
    stageLockedNoticePublication(bucket, admin, expected, id, notice, lock, draftContext), input["reservation-token"]);
}

/** お知らせの系統だけをロックし、確定直前に基準を再確認します。 */
async function stageLockedNoticePublication(bucket, admin, expected, id, notice, lock, draftContext) {
  const head = await readPublicationHead(bucket);
  const isPublishedBase = head.status === "published" && head.record?.["published-revision"] === head.revision;
  if (!isPublishedBase || head.revision !== expected) throw new PublicationConflictError();

  const object = await bucket.get(head.candidateKey);
  if (!object) throw new PublicationRequestError("配信済み候補が不足しています。", 503);
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  const files = candidate.files;
  const index = JSON.parse(files[INDEX_PATH]);
  const previous = JSON.parse(files[NOTICE_PATH]);
  const ids = candidate["snapshot-ids"];
  const hasValidBase = candidate.revision === expected && index["publish-revision"] === expected
    && Array.isArray(previous.notices) && Array.isArray(index.tournaments)
    && Array.isArray(ids) && ids.length === index.tournaments.length
    && new Set(ids).size === ids.length;
  if (!hasValidBase) throw new PublicationRequestError("配信済み候補の形式が不正です。", 503);
  const timestamp = new Date().toISOString();
  const nextNotices = updateNoticeDocument(previous, id, notice, timestamp);

  // 一覧revisionだけは候補の番号に同期し、その他の公開ファイルはバイト単位で保持します。
  const nextFiles = {
    ...files,
    [NOTICE_PATH]: JSON.stringify(nextNotices),
    [INDEX_PATH]: JSON.stringify({ ...index, "publish-revision": expected + 1, "generated-at": timestamp }),
  };
  return stagePublication(bucket, expected, nextFiles, ids, {
    "calculation-players": candidate["calculation-players"],
    "rating-replay-history": candidate["rating-replay-history"],
    "updated-domains": ["notices"],
    "publication-lock": lock,
    "scoped-publisher-uid": admin.uid, ...draftContext,
  });
}

/** R2旧経路とStatic Assets新経路で、お知らせ1件の検証・更新を共通化します。 */
export function updateNoticeDocument(previous, id, notice, timestamp) {
  if (!Array.isArray(previous?.notices) || typeof id !== "string" || !ID_PATTERN.test(id)) {
    throw new PublicationRequestError("お知らせ一覧またはIDが不正です。");
  }
  const matches = previous.notices.filter(item => item["notice-id"] === id);
  if (matches.length > 1) throw new PublicationRequestError("お知らせIDが重複しています。", 503);
  const existing = matches.at(0);
  if (notice === null && !existing) throw new PublicationRequestError("削除対象のお知らせが見つかりません。", 404);

  const notices = previous.notices.filter(item => item["notice-id"] !== id);
  if (notice !== null) notices.push(normalizeNotice(notice, id, existing, timestamp));
  notices.sort((left, right) => right["published-on"].localeCompare(left["published-on"])
    || right["updated-at"].localeCompare(left["updated-at"])
    || left["notice-id"].localeCompare(right["notice-id"]));

  return { version: 1, "generated-at": timestamp, notices };
}
