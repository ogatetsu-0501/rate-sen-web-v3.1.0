import { readPublicationHead, PublicationConflictError } from "./publication-store.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { readTournamentProposal } from "./tournament-proposals.mjs";
import { validateSnapshot } from "./validate.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const OWNERSHIP_FIELDS = ["created-by-uid", "owner-uid", "manager-uids"];

/** 確定済み公開一覧に対応する原本だけを取り出します。 */
async function loadTrustedCatalog(bucket, head) {
  const object = await bucket.get(head.candidateKey);
  if (!object) throw new PublicationRequestError("確定済み公開候補がありません。", 503);
  const candidate = await object.json();
  const files = candidate.files;
  const ids = candidate["snapshot-ids"];
  const index = JSON.parse(files["/data/tournaments/index.json"]);
  const hasValidIndex = candidate.revision === head.revision
    && index["publish-revision"] === head.revision
    && Array.isArray(index.tournaments) && !!index.tournaments.length
    && Array.isArray(ids) && ids.length === index.tournaments.length
    && new Set(ids).size === ids.length;
  if (!hasValidIndex) throw new PublicationRequestError("公開一覧と原本参照が一致しません。", 503);

  const originals = new Map();
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  if (entries.size !== ids.length) throw new PublicationRequestError("公開大会IDが重複しています。", 503);
  for (const id of ids) {
    if (typeof id !== "string" || !UUID.test(id)) throw new PublicationRequestError("原本参照が不正です。", 503);
    const snapshotObject = await bucket.get("preview/snapshots/" + id + ".json");
    if (!snapshotObject) throw new PublicationRequestError("大会原本がありません。", 503);
    const { snapshot } = await snapshotObject.json();
    validateSnapshot(snapshot);
    const tournament = snapshot.tournament;
    const tournamentId = tournament["tournament-id"];
    const entry = entries.get(tournamentId);
    if (!entry || originals.has(tournamentId)) {
      throw new PublicationRequestError("公開一覧と大会原本が一致しません。", 503);
    }
    const asset = JSON.parse(files[entry["asset-path"]]);
    const matchesIndex = asset["tournament-id"] === tournamentId
      && asset["held-on"] === tournament["held-on"] && asset.revision === tournament.revision;
    if (!matchesIndex) throw new PublicationRequestError("公開大会のリビジョンが一致しません。", 503);
    originals.set(tournamentId, { id, snapshot });
  }

  return {
    originals,
    calculationPlayers: candidate["calculation-players"],
    masters: {
      players: JSON.parse(files["/data/players.json"]),
      parts: JSON.parse(files["/data/parts.json"]),
      notices: JSON.parse(files["/data/notices.json"]),
    },
    settings: JSON.parse(files["/data/statistics.json"]).settings,
  };
}

/** 保存済み申請でも、使用直前に現在の所有者・共同管理者を確認します。 */
function mergeProposal(originals, proposal, admin) {
  const source = proposal.tournament;
  const tournamentId = source?.["tournament-id"];
  if (typeof tournamentId !== "string" || !ID.test(tournamentId)) {
    throw new PublicationRequestError("大会IDが不正です。");
  }
  const original = originals.get(tournamentId)?.snapshot.tournament;
  const expectedRevision = original?.revision ?? 0;
  if (proposal["expected-tournament-revision"] !== expectedRevision || source.revision !== expectedRevision + 1) {
    throw new PublicationConflictError();
  }
  if (original) {
    const owner = original["owner-uid"] || original["created-by-uid"];
    const isOwner = !!owner && owner === admin.uid;
    const managers = original["manager-uids"];
    const isCoManager = Array.isArray(managers) && managers.includes(admin.uid);
    if (!isOwner && !isCoManager && admin.role !== "super-admin") {
      throw new PublicationRequestError("現在の大会編集権限がありません。", 403);
    }
  }
  const tournament = { ...source };
  delete tournament["public-ratings"];
  for (const field of OWNERSHIP_FIELDS) {
    delete tournament[field];
    if (original && Object.hasOwn(original, field)) tournament[field] = original[field];
  }
  if (original) {
    tournament["created-at"] = original["created-at"];
  } else {
    tournament["created-by-uid"] = admin.uid;
    tournament["owner-uid"] = admin.uid;
    tournament["manager-uids"] = [];
    tournament["created-at"] = proposal["submitted-at"];
  }
  tournament["updated-at"] = proposal["submitted-at"];

  const bundles = [];
  for (const { snapshot } of originals.values()) {
    if (snapshot.tournament["tournament-id"] === tournamentId) continue;
    bundles.push({ tournament: snapshot.tournament, matches: snapshot.matches });
  }
  bundles.push({ tournament, matches: proposal.matches });
  return { tournamentId, bundles };
}

/**
 * 通常管理者が自動公開するための信頼済み入力を組み立てます。
 * 端末から全体レート・統計・他大会・パーツ・お知らせを受け付けません。
 * 公開中・未配信の別候補を勝手に引き継いで公開しないよう、配信済み版に限定します。
 */
export async function loadScopedPublicationInput(bucket, admin, proposalId) {
  const proposal = await readTournamentProposal(bucket, admin, proposalId);
  if (proposal["submitted-by-uid"] !== admin.uid) {
    throw new PublicationRequestError("自分の大会変更申請だけを公開できます。", 403);
  }
  const head = await readPublicationHead(bucket);
  const hasPublishedBase = head.status === "published" && head.record?.["published-revision"] === head.revision;
  if (!hasPublishedBase || head.revision !== proposal["expected-revision"]) {
    throw new PublicationConflictError();
  }
  const { originals, masters, settings, calculationPlayers } = await loadTrustedCatalog(bucket, head);
  const merged = mergeProposal(originals, proposal, admin);
  return {
    revision: head.revision,
    proposalId,
    tournamentId: merged.tournamentId,
    bundles: merged.bundles,
    masters,
    settings,
    "calculation-players": calculationPlayers,
    "snapshot-ids-by-tournament": Object.fromEntries(
      [...originals].map(([id, entry]) => [id, entry.id]),
    ),
  };
}
