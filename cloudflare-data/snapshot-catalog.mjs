// 確定済みの原本IDと、再計算範囲・権限判定に必要な最小限の大会情報です。
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const FIELDS = ["tournament-id", "held-on", "created-at", "revision", "participant-ids", "created-by-uid", "owner-uid", "manager-uids"];

/** Workerが検証した大会からのみ生成します。 */
export function snapshotCatalogEntry(id, tournament) {
  return { id, tournament: Object.fromEntries(FIELDS.filter(field => Object.hasOwn(tournament, field))
    .map(field => [field, tournament[field]])) };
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
        && tournament["participant-ids"].every(value => typeof value === "string");
      if (matches) seen.add(id);
      return matches;
    });
  if (!valid) throw new Error("確定済み大会の原本一覧が不正です。");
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
