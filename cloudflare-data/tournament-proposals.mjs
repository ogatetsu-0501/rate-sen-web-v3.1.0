import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { validateSnapshot } from "./validate.mjs";
import { readSnapshotCatalog, snapshotCatalogEntry } from "./snapshot-catalog.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { readPublicationHead, readDomainRevisions, readPartsCalculationRevision, readPlayersCalculationRevision, assertPublicationReservation, PublicationConflictError } from "./publication-store.mjs";

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROPOSAL_PREFIX = "preview/tournament-proposals/";
const OWNERSHIP_FIELDS = ["created-by-uid", "owner-uid", "manager-uids"];

// 選手とパーツの表示系統版は計算依存版と区別します。
const CALCULATION_DOMAINS = ["tournament-rating", "players", "parts"];

/** サーバーが申請時に記録した依存版だけを照合します。旧申請は従来の全体番号で照合します。 */
export function assertTournamentProposalBase(head, proposal) {
  const expected = proposal["expected-revision"];
  const base = proposal["calculation-domain-revisions"];
  const isPublished = head.status === "published" && head.record?.["published-revision"] === head.revision;
  if (!isPublished || !Number.isSafeInteger(expected) || expected < 1 || head.revision < expected) {
    throw new PublicationConflictError();
  }
  if (!base) {
    if (head.revision !== expected) throw new PublicationConflictError();
    return;
  }
  const current = readDomainRevisions(head);
  const partsCalculationBase = proposal["parts-calculation-revision"];
  const playersCalculationBase = proposal["players-calculation-revision"];
  const hasMatchingBase = CALCULATION_DOMAINS.every(domain => {
    const revision = base[domain];
    const isValidRevision = Number.isSafeInteger(revision) && revision >= 0 && revision <= expected;
    if (!isValidRevision) return false;
    // 申請時に全参照パーツが登録済みだった場合のみ、追加による版の進行を許容します。
    if (domain === "parts" && partsCalculationBase !== undefined) {
      return Number.isSafeInteger(partsCalculationBase) && partsCalculationBase >= 0
        && partsCalculationBase <= revision && current.parts >= revision
        && readPartsCalculationRevision(head) === partsCalculationBase;
    }
    if (domain === "players" && playersCalculationBase !== undefined) {
      return Number.isSafeInteger(playersCalculationBase) && playersCalculationBase >= 0
        && playersCalculationBase <= revision && current.players >= revision
        && readPlayersCalculationRevision(head) === playersCalculationBase;
    }
    return revision === current[domain];
  });
  if (!hasMatchingBase) throw new PublicationConflictError();
}

/** 復旧時は有効な本人予約を必須にし、最新基準から再計算する場合だけ旧依存版を許容します。 */
export function assertTournamentRecoveryBase(head, proposal, admin, reservationToken) {
  if (typeof reservationToken !== "string" || !UUID_PATTERN.test(reservationToken)) {
    throw new PublicationRequestError("復旧用の公開予約が不正です。");
  }
  assertPublicationReservation(head, admin.uid, reservationToken);
  const expected = proposal["expected-revision"];
  const isPublished = head.status === "published" && head.record?.["published-revision"] === head.revision;
  if (!isPublished || !Number.isSafeInteger(expected) || expected < 1 || head.revision < expected) {
    throw new PublicationConflictError();
  }
  // 対象大会の版・編集権限はmergeProposalで改めて検証します。
}

/** 主担当と共同管理者を確定済み原本から判断します。 */
function canEditTournament(admin, tournament) {
  const isSuperAdmin = admin.role === "super-admin";
  const ownerUid = tournament["owner-uid"] || tournament["created-by-uid"];
  const managers = tournament["manager-uids"];
  const isOwner = !!ownerUid && ownerUid === admin.uid;
  const isCoManager = Array.isArray(managers) && managers.includes(admin.uid);
  return isSuperAdmin || isOwner || isCoManager;
}

/** 確定済み候補に紐づく原本を取得します。欠落時は新規扱いにしません。 */
async function loadProposalBase(bucket, head, tournamentId) {
  const object = await bucket.get(head.candidateKey);
  if (!object) {
    throw new PublicationRequestError("基準公開候補が見つかりません。", 503);
  }
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  const index = JSON.parse(candidate.files["/data/tournaments/index.json"]);
  const partsText = candidate.files["/data/parts.json"];
  const parts = partsText ? JSON.parse(partsText) : undefined;
  const entry = index.tournaments.find(item => item["tournament-id"] === tournamentId);
  if (!entry) {
    return { tournament: null, parts };
  }
  const ids = candidate["snapshot-ids"];
  if (!Array.isArray(ids) || !ids.length) {
    throw new PublicationRequestError("基準大会原本の参照が不足しています。", 503);
  }
  // 新形式では対象大会の原本だけを取得します。旧形式は従来の探索を維持します。
  const catalog = readSnapshotCatalog(candidate, index);
  const summary = catalog?.find(item => item.tournament["tournament-id"] === tournamentId);
  if (catalog && !summary) throw new PublicationRequestError("基準大会原本が見つかりません。", 503);
  for (const id of summary ? [summary.id] : ids) {
    if (typeof id !== "string" || !UUID_PATTERN.test(id)) {
      throw new PublicationRequestError("基準大会原本の参照が不正です。", 503);
    }
    const snapshotObject = await bucket.get("preview/snapshots/" + id + ".json");
    if (!snapshotObject) {
      throw new PublicationRequestError("基準大会原本が見つかりません。", 503);
    }
    const record = await snapshotObject.json();
    const tournament = record.snapshot?.tournament;
    if (tournament?.["tournament-id"] === tournamentId) {
      const asset = JSON.parse(candidate.files[entry["asset-path"]]);
      const matchesSummary = !summary || JSON.stringify(snapshotCatalogEntry(id, tournament)) === JSON.stringify(summary);
      if (asset.revision !== tournament.revision || !matchesSummary) {
        throw new PublicationRequestError("基準大会のリビジョンが一致しません。", 503);
      }
      return { tournament, parts };
    }
  }
  throw new PublicationRequestError("基準大会原本が見つかりません。", 503);
}

/** 大会申請内の全パーツIDが、申請時の確定マスターに存在するか確認します。 */
function hasRegisteredParts(tournament, parts) {
  if (!Array.isArray(parts?.parts)) return false;
  const ids = new Set(parts.parts.map(part => part["part-id"]));
  const entries = tournament["bey-entries"] ?? {};
  if (typeof entries !== "object" || Array.isArray(entries)) return false;
  return Object.values(entries).every(beys => Array.isArray(beys)
    && beys.every(bey => Array.isArray(bey?.parts) && bey.parts.every(id => ids.has(id))));
}

/**
 * 担当大会の変更申請を不変オブジェクトとして保存します。
 * 全体レート・統計や公開候補の参照先は変更しません。
 * スーパー管理者による全体再計算・確定前の非公開データです。
 */
export async function saveTournamentProposal(bucket, admin, payload) {
  const expectedRevision = payload?.["expected-revision"];
  const expectedTournamentRevision = payload?.["expected-tournament-revision"];
  const tournament = payload?.tournament;
  const matches = payload?.matches;
  const tournamentId = tournament?.["tournament-id"];
  const hasValidBase = Number.isSafeInteger(expectedRevision) && expectedRevision >= 1
    && Number.isSafeInteger(expectedTournamentRevision) && expectedTournamentRevision >= 0;
  const hasValidId = typeof tournamentId === "string" && ID_PATTERN.test(tournamentId);
  if (!hasValidBase || !hasValidId) {
    throw new PublicationRequestError("基準リビジョンまたは大会IDが不正です。");
  }

  // 全体の初回移行が済むまでは、旧大会と新規大会を区別できないため拒否します。
  const head = await readPublicationHead(bucket);
  assertPublicationReservation(head, admin.uid, payload["reservation-token"]);
  if (head.revision !== expectedRevision) {
    throw new PublicationConflictError();
  }
  if (!head.candidateKey) {
    throw new PublicationRequestError("初回の全体公開候補を確定してください。", 409);
  }
  const { tournament: trusted, parts } = await loadProposalBase(bucket, head, tournamentId);
  if (trusted && !canEditTournament(admin, trusted)) {
    throw new PublicationRequestError("この大会の編集権限がありません。", 403);
  }

  const baseTournamentRevision = trusted?.revision ?? 0;
  if (expectedTournamentRevision !== baseTournamentRevision) {
    throw new PublicationConflictError();
  }

  // 所有者・作成者・共同管理者は申請本文から採用しません。
  // 新規大会は認証UID、既存大会は確定済み原本を使用します。
  const proposed = { ...tournament, revision: baseTournamentRevision + 1 };
  for (const field of OWNERSHIP_FIELDS) {
    delete proposed[field];
    if (trusted && Object.hasOwn(trusted, field)) {
      proposed[field] = trusted[field];
    }
  }
  if (!trusted) {
    proposed["created-by-uid"] = admin.uid;
    proposed["owner-uid"] = admin.uid;
    proposed["manager-uids"] = [];
  }

  // 派生した公開レートは承認時に再計算します。
  delete proposed["public-ratings"];
  // 現行の大会・試合スキーマの検証を再利用します。
  try {
    validateSnapshot({
      version: 1, tournament: proposed, matches,
      "rating-state": { players: {} },
      statistics: { tournaments: [], months: [], cumulative: {} },
    });
  } catch {
    throw new PublicationRequestError("確定済み大会または試合データの形式が不正です。");
  }

  const draftToken = payload["draft-token"];
  if (draftToken !== undefined && (typeof draftToken !== "string" || !UUID_PATTERN.test(draftToken))) throw new PublicationRequestError("一時保存トークンが不正です。");
  // 申請時に未登録IDを使用していた場合は、後からそのIDが追加されると統計が変わるため
  // 従来どおりパーツ系統の版が完全一致する場合に限ります。
  const canReuseAfterPartAddition = hasRegisteredParts(proposed, parts);
  const id = crypto.randomUUID();
  const record = {
    version: 1,
    id,
    status: "submitted",
    "submitted-by-uid": admin.uid,
    "draft-token": draftToken,
    "submitted-at": new Date().toISOString(),
    "expected-revision": expectedRevision,
    // クライアント指定の版ではなく、実際に参照した確定候補の版を固定します。
    "calculation-domain-revisions": Object.fromEntries(CALCULATION_DOMAINS.map(domain =>
      [domain, readDomainRevisions(head)[domain]])),
    "players-calculation-revision": readPlayersCalculationRevision(head),
    ...(canReuseAfterPartAddition ? { "parts-calculation-revision": readPartsCalculationRevision(head) } : {}),
    "expected-tournament-revision": expectedTournamentRevision,
    tournament: proposed,
    matches,
  };
  // 競合した申請も公開されることはなく、承認時に基準リビジョンを再照合します。
  await bucket.put(PROPOSAL_PREFIX + id + ".json", JSON.stringify(record), {
    httpMetadata: { contentType: "application/json" },
  });
  return { id, status: record.status, "tournament-id": tournamentId, "tournament-revision": proposed.revision };
}

/** 申請者本人またはスーパー管理者だけが非公開の申請を取得できます。 */
export async function readTournamentProposal(bucket, admin, id) {
  if (!UUID_PATTERN.test(id)) {
    throw new PublicationRequestError("申請IDが不正です。");
  }
  const object = await bucket.get(PROPOSAL_PREFIX + id + ".json");
  if (!object) {
    throw new PublicationRequestError("大会変更申請が見つかりません。", 404);
  }
  const record = await object.json();
  const canRead = admin.role === "super-admin" || record["submitted-by-uid"] === admin.uid;
  if (!canRead) {
    throw new PublicationRequestError("大会変更申請の閲覧権限がありません。", 403);
  }
  return record;
}
