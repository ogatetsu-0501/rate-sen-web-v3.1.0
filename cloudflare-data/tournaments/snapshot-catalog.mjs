import { PublicWorkerError } from "../publication/publication-errors.mjs";
import { collectTournamentStatisticsInput, STATISTICS_REGISTERED_BEY_COUNT } from "../../packages/shared/src/statistics-input.mjs";

// 確定済みの原本IDと、再計算範囲・権限判定に必要な最小限の大会情報です。
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const FIELDS = ["tournament-id", "held-on", "created-at", "revision", "participant-ids", "created-by-uid", "owner-uid", "manager-uids"];

/** Workerが検証した大会からのみ生成します。 */
export function snapshotCatalogEntry(id, tournament, matches) {
  const entry = { id, tournament: Object.fromEntries(FIELDS.filter(field => Object.hasOwn(tournament, field))
    .map(field => [field, tournament[field]])) };
  if (Array.isArray(matches)) entry["statistics-input"] = collectTournamentStatisticsInput({ tournament, matches });
  return entry;
}

/** 読み込んだ対象原本と、確定済みの要約を比較します。旧形式の比較も維持します。 */
export function matchesSnapshotCatalog(summary, id, tournament) {
  // 確定済み集計を再計算せず、原本ID・大会版・参加者・所有者を照合します。
  const actual = snapshotCatalogEntry(id, tournament);
  return summary.id === actual.id && JSON.stringify(summary.tournament) === JSON.stringify(actual.tournament);
}

/** 新形式の集計入力の対応・型を検証します。勝敗の数値計算自体はブラウザに任せます。 */
function validStatisticsInput(input, tournament) {
  if (!input || input.version !== 1) return false;
  const isSameTournament = input["tournament-id"] === tournament["tournament-id"]
    && input.revision === tournament.revision && input["held-on"] === tournament["held-on"]
    && input["created-at"] === tournament["created-at"];
  if (!isSameTournament) return false;
  const hasDisplayFields = typeof input["tournament-name"] === "string"
    && typeof input["finalized-at"] === "string" && !!input["finalized-at"];
  if (!hasDisplayFields) return false;
  const validCount = value => Number.isSafeInteger(value) && value >= 0;
  const participants = new Set(tournament["participant-ids"].map(id => tournament["tournament-id"] + ":" + id));
  return validCount(input["participant-entry-count"]) && input["participant-entry-count"] <= participants.size
    && validCount(input["match-count"]) && Array.isArray(input.entries)
    && input.entries.length <= input["participant-entry-count"]
    && new Set(input.entries.map(entry => entry?.key)).size === input.entries.length
    && input.entries.every(entry => participants.has(entry?.key)
      && validCount(entry.result?.wins) && validCount(entry.result?.losses)
      && Array.isArray(entry.beys) && entry.beys.length === STATISTICS_REGISTERED_BEY_COUNT
      && entry.beys.every(bey => Array.isArray(bey?.parts) && !!bey.parts.length
        && bey.parts.every(part => typeof part === "string")));
}

/** ブラウザが生成した統計入力は、対象大会・元の登録ベイ・数値の範囲を検証します。 */
export function validateBrowserStatisticsInput(input, bundle) {
  const { tournament, matches } = bundle;
  if (!validStatisticsInput(input, tournament)
    || input["tournament-name"] !== tournament["tournament-name"]
    || input["finalized-at"] !== tournament["finalized-at"]
    || input["match-count"] > matches.length) return false;
  const isCollected = tournament["collect-bey-data"] !== false;
  const expectedCount = isCollected ? tournament["participant-ids"].length : 0;
  if (input["participant-entry-count"] !== expectedCount) return false;
  if (!isCollected) return !input["match-count"] && !input.entries.length;
  const entries = new Map(input.entries.map(entry => [entry.key, entry]));
  for (const id of tournament["participant-ids"]) {
    const beys = tournament["bey-entries"]?.[id];
    const complete = Array.isArray(beys) && beys.length === STATISTICS_REGISTERED_BEY_COUNT
      && beys.every(bey => !!bey.parts.length);
    const entry = entries.get(tournament["tournament-id"] + ":" + id);
    if (!complete) {
      if (entry) return false;
      continue;
    }
    if (!entry || JSON.stringify(entry.beys) !== JSON.stringify(beys)
      || entry.result.wins + entry.result.losses > input["match-count"]) return false;
  }
  return true;
}

export function hasCompleteStatisticsInputs(catalog) {
  return !!catalog?.length && catalog.every(entry => !!entry["statistics-input"]);
}

/** 旧形式は未設定のまま扱い、新形式の破損は黙って無視しません。 */
export function readSnapshotCatalog(candidate, index) {
  const catalog = candidate["snapshot-catalog"];
  if (catalog === undefined) return undefined;
  const ids = candidate["snapshot-ids"];
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  const seen = new Set();
  const valid = Array.isArray(catalog) && Array.isArray(ids)
    && catalog.length === ids.length && entries.size === ids.length
    && new Set(ids).size === ids.length
    && catalog.every((item, position) => {
      const tournament = item?.tournament;
      const id = tournament?.["tournament-id"];
      const entry = entries.get(id);
      const asset = entry && JSON.parse(candidate.files[entry["asset-path"]]);
      const matches = !!item && item.id === ids[position] && UUID.test(item.id)
        && !!entry && !seen.has(id) && asset?.["tournament-id"] === id
        && tournament["held-on"] === asset["held-on"]
        && Number.isSafeInteger(tournament.revision) && tournament.revision >= 1
        && tournament.revision === asset.revision
        && typeof tournament["created-at"] === "string" && Number.isFinite(Date.parse(tournament["created-at"]))
        && Array.isArray(tournament["participant-ids"])
        && tournament["participant-ids"].every(value => typeof value === "string")
        && (!Object.hasOwn(item, "statistics-input") || validStatisticsInput(item["statistics-input"], tournament));
      if (matches) seen.add(id);
      return matches;
    });
  if (!valid) throw new PublicWorkerError("確定済み大会の原本一覧が不正です。");
  return catalog;
}

/** 原本IDと順序が同じマスター更新では既存の一覧を引き継ぎます。 */
export function unchangedSnapshotCatalog(previous, ids) {
  const oldIds = previous?.["snapshot-ids"];
  if (!Array.isArray(oldIds) || oldIds.length !== ids.length || !ids.every((id, i) => id === oldIds[i])) {
    return undefined;
  }
  return previous["snapshot-catalog"];
}
