import { isRatingPriorityBracketSlots } from "../../packages/shared/src/tournament-seed-slots.mjs";
import { PublicWorkerError } from "../publication/publication-errors.mjs";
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
function validateSnapshotData(value, allowTournamentOnly) {
  if (!isRecord(value)) {
    throw new PublicWorkerError("スナップショットはJSONオブジェクトで指定してください。");
  }

  const isTournamentOnly = allowTournamentOnly && value.version === 2;
  const isValidVersion = value.version === 1 || isTournamentOnly;
  const hasTournament = isRecord(value.tournament);
  const hasMatches = Array.isArray(value.matches);
  const hasRatings = isRecord(value["rating-state"]);
  const hasStatistics = isRecord(value.statistics);
  const hasGlobalResults = hasRatings && hasStatistics;
  if (!isValidVersion || !hasTournament || !hasMatches || (!isTournamentOnly && !hasGlobalResults)) {
    throw new PublicWorkerError("version/tournament/matches/rating-state/statisticsが不足しています。");
  }
  // 新原本には大会固有のデータだけを保存します。全体データの再混入も拒否します。
  const tournamentFields = new Set(["version", "tournament", "matches", "match-rating-basis", "rating-changes-by-match"]);
  if (isTournamentOnly && Object.keys(value).some(key => !tournamentFields.has(key))) {
    throw new PublicWorkerError("大会原本の保存項目を確認してください。");
  }

  const tournament = value.tournament;
  const hasId = isString(tournament["tournament-id"]);
  const hasName = isString(tournament["tournament-name"]);
  const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(tournament["held-on"] ?? "");
  const hasParticipants = Array.isArray(tournament["participant-ids"]);
  const isFinalized = isString(tournament["finalized-at"]);
  const isValidRevision = Number.isSafeInteger(tournament.revision) && tournament.revision >= 1;

  if (!hasId || !hasName || !hasDate || !hasParticipants || !isFinalized || !isValidRevision) {
    throw new PublicWorkerError("確定済み大会のID・名称・日付・参加者・リビジョンを確認してください。");
  }

  if (tournament["tournament-seed-slots"] !== undefined && (
    tournament["tournament-format"] !== "tournament-only"
    || !isRatingPriorityBracketSlots(tournament["tournament-seed-slots"], tournament["participant-ids"])
  )) {
    throw new PublicWorkerError("トーナメントの試合枠が不正です。");
  }

  // 旧全体公開の入力契約は維持します。大会専用原本には全体計算結果を要求しません。
  if (!isTournamentOnly) {
    const hasPlayerStates = isRecord(value["rating-state"].players);
    const hasStatPeriods = Array.isArray(value.statistics.tournaments)
      && Array.isArray(value.statistics.months)
      && isRecord(value.statistics.cumulative);
    if (!hasPlayerStates || !hasStatPeriods) {
      throw new PublicWorkerError("管理者端末の計算済みレート・統計が不足しています。");
    }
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
    throw new PublicWorkerError("大会の参加者に存在しない対戦者が含まれています。");
  }

  const text = JSON.stringify(value);
  const isWithinLimit = new TextEncoder().encode(text).byteLength <= MAX_SNAPSHOT_BYTES;
  if (!isWithinLimit) {
    throw new PublicWorkerError("スナップショットが2MiBを超えています。");
  }
  return text;
}

/** 旧全体公開用の保存APIは従来の入力だけを受け付けます。 */
export function validateSnapshot(value) {
  return validateSnapshotData(value, false);
}

/** 通常公開の原本読み書きは旧版・大会専用版の両方を受け付けます。 */
export function validateTournamentSnapshot(value) {
  return validateSnapshotData(value, true);
}

/** 公開データにはR2の管理用情報を混入させません。 */
export function buildPreviewStatistics(snapshot) {
  const parsed = typeof snapshot === "string" ? JSON.parse(snapshot) : snapshot;
  validateSnapshot(parsed);
  return JSON.stringify(parsed.statistics);
}


/** 移行入力だけ旧形式を受け付け、大会固有の保存内容を新形式に正規化します。 */
export function toTournamentSnapshot(value) {
  validateTournamentSnapshot(value);
  const snapshot = {
    version: 2, tournament: value.tournament, matches: value.matches,
  };
  for (const key of ["match-rating-basis", "rating-changes-by-match"]) {
    if (Object.hasOwn(value, key)) snapshot[key] = value[key];
  }
  validateTournamentSnapshot(snapshot);
  return snapshot;
}
