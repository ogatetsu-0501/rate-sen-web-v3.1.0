/**
 * プレビュー用に受け取る確定データの形を検証します。
 * 大会の順位・レート・統計は管理者端末で計算済みであることが前提です。
 */
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isString(value) {
  return typeof value === "string" && !!value.trim();
}

/**
 * 登録内容を表示専用の計算結果へ変換せず、必要な構造だけ確認します。
 * 不正なデータをR2に確定しないための最初の境界です。
 */
export function validateSnapshot(value) {
  if (!isRecord(value)) {
    throw new Error("スナップショットはJSONオブジェクトで指定してください。");
  }

  const isValidVersion = value.version === 1;
  const hasTournament = isRecord(value.tournament);
  const hasMatches = Array.isArray(value.matches);
  const hasRatings = isRecord(value["rating-state"]);
  const hasStatistics = isRecord(value.statistics);

  if (!isValidVersion || !hasTournament || !hasMatches || !hasRatings || !hasStatistics) {
    throw new Error("version/tournament/matches/rating-state/statisticsが不足しています。");
  }

  const tournament = value.tournament;
  const hasId = isString(tournament["tournament-id"]);
  const hasName = isString(tournament["tournament-name"]);
  const hasDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(tournament["held-on"] ?? "");
  const hasParticipants = Array.isArray(tournament["participant-ids"]);
  const isFinalized = isString(tournament["finalized-at"]);
  const isValidRevision = Number.isSafeInteger(tournament.revision) && tournament.revision >= 1;

  if (!hasId || !hasName || !hasDate || !hasParticipants || !isFinalized || !isValidRevision) {
    throw new Error("確定済み大会のID・名称・日付・参加者・リビジョンを確認してください。");
  }

  const hasPlayerStates = isRecord(value["rating-state"].players);
  const hasStatPeriods = Array.isArray(value.statistics.tournaments)
    && Array.isArray(value.statistics.months)
    && isRecord(value.statistics.cumulative);
  if (!hasPlayerStates || !hasStatPeriods) {
    throw new Error("管理者端末の計算済みレート・統計が不足しています。");
  }

  const participantIds = new Set(tournament["participant-ids"]);
  const hasInvalidMatch = value.matches.some((match) => {
    if (!isRecord(match)) {
      return true;
    }
    const hasMatchId = isString(match["match-id"]);
    const hasPlayers = participantIds.has(match["player-1-management-id"])
      && participantIds.has(match["player-2-management-id"]);
    return !hasMatchId || !hasPlayers;
  });
  if (hasInvalidMatch) {
    throw new Error("大会の参加者に存在しない対戦者が含まれています。");
  }

  const text = JSON.stringify(value);
  const isWithinLimit = new TextEncoder().encode(text).byteLength <= MAX_SNAPSHOT_BYTES;
  if (!isWithinLimit) {
    throw new Error("スナップショットが2MiBを超えています。");
  }
  return text;
}

/** 公開データにはR2の管理用情報を混入させません。 */
export function buildPreviewStatistics(snapshot) {
  const parsed = typeof snapshot === "string" ? JSON.parse(snapshot) : snapshot;
  validateSnapshot(parsed);
  return JSON.stringify(parsed.statistics);
}
