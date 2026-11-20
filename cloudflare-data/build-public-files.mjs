import { validateSnapshot } from "./validate.mjs";

/**
 * R2に確定保存するマスターから、現行公開サイトと互換性のあるJSONを生成します。
 * レートと統計は管理者端末で計算済みの値をそのまま利用します。
 */
const MONTHLY_PUBLIC_FIELDS = [
  "tournament-name",
  "held-on",
  "created-by-uid",
  "owner-uid",
  "manager-uids",
  "participant-ids",
  "tournament-format",
  "tournament-seed-player-ids",
  "preliminary-league-count",
  "preliminary-match-count",
  "preliminary-match-counts-by-league-size",
  "finals-advance-mode",
  "finals-advance-counts",
  "finals-third-place-match",
  "collect-bey-data",
  "preliminary-groups",
  "group-janken-orders",
  "confirmed-preliminary-rankings",
  "preliminary-finalized-at",
  "placement-player-ids",
  "finalized-at",
  "created-at",
  "updated-at",
  "revision",
];

function toBase64(bytes) {
  let binary = "";
  for (const value of bytes) {
    binary += String.fromCharCode(value);
  }
  return btoa(binary);
}

/** 公開形式を維持するため、現在と同じAES-256-GCMを使用します。 */
async function encryptPrivateData(value, keyId, keyBase64) {
  const binary = atob(keyBase64);
  const keyBytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return {
    "key-id": keyId,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/** 個人のスコアやベイを公開部分に混入させないため、フィールドを選別します。 */
function buildPublicTournamentEntry(tournament, matches) {
  const publicEntry = {};
  for (const key of MONTHLY_PUBLIC_FIELDS) {
    if (Object.hasOwn(tournament, key)) {
      publicEntry[key] = tournament[key];
    }
  }
  publicEntry.matches = matches
    .filter((match) => match.status === "completed")
    .map((match) => ({
      "match-id": match["match-id"],
      "player-1-id": match["player-1-management-id"],
      "player-2-id": match["player-2-management-id"],
      phase: match["round-name"] === "予選総当たり" ? "qualifying" : "final",
      group: match["group-name"] ?? "",
      round: match["round-name"] ?? "",
      "match-order": match["match-order"] ?? 0,
      "is-forfeit": !!match["is-forfeit"],
    }));
  publicEntry.ratings = tournament["public-ratings"] ?? [];
  return publicEntry;
}

/** スコアは確定済みのものだけ、採用ベイは大会の入力値を保存します。 */
function buildPrivateTournamentEntry(snapshot) {
  const results = {};
  for (const match of snapshot.matches) {
    const hasCompletedScore = match.status === "completed"
      && typeof match["player-1-score"] === "number"
      && typeof match["player-2-score"] === "number";
    if (hasCompletedScore) {
      results[match["match-id"]] = [
        match["player-1-score"],
        match["player-2-score"],
      ];
    }
  }
  return {
    results,
    "bey-entries": snapshot.tournament["bey-entries"] ?? {},
    "rating-changes-by-match": snapshot["rating-changes-by-match"] ?? {},
    "grants-next-placement-rating-protection":
      !!snapshot.tournament["grants-next-placement-rating-protection"],
  };
}

/**
 * 静的JSONとして必要なパスを全て返します。
 * 大会はテスト段階では1件、公開時には全大会を結合する処理が別途必要です。
 */
export async function buildPreviewPublicFiles(snapshot, keyDocument, masters) {
  validateSnapshot(snapshot);
  const keyId = keyDocument?.["active-key-id"];
  const key = keyDocument?.keys?.[keyId];
  if (!keyId || !key) {
    throw new Error("ログインユーザー向け暗号鍵が指定されていません。");
  }

  const tournament = snapshot.tournament;
  const tournamentId = tournament["tournament-id"];
  const month = tournament["held-on"].slice(0, 7);
  const generatedAt = tournament["updated-at"] ?? tournament["finalized-at"];
  const privateData = {
    tournaments: { [tournamentId]: buildPrivateTournamentEntry(snapshot) },
  };
  const encrypted = await encryptPrivateData(privateData, keyId, key);
  const monthDocument = {
    version: 1,
    month,
    "generated-at": generatedAt,
    tournaments: {
      [tournamentId]: buildPublicTournamentEntry(tournament, snapshot.matches),
    },
    "private-data": encrypted,
  };
  const index = {
    version: 1,
    "generated-at": generatedAt,
    tournaments: [{
      "tournament-id": tournamentId,
      "tournament-name": tournament["tournament-name"],
      "held-on": tournament["held-on"],
      month,
      "participant-ids": tournament["participant-ids"],
      "top-four": tournament["placement-player-ids"] ?? [],
    }],
  };

  // 選手・パーツ・お知らせの公開マスターは管理者端末が生成済みの形式で受け取ります。
  const publicPlayers = masters?.players;
  const publicParts = masters?.parts;
  const publicNotices = masters?.notices;
  const hasMasterData = Array.isArray(publicPlayers?.players)
    && Array.isArray(publicParts?.parts)
    && Array.isArray(publicNotices?.notices);
  if (!hasMasterData) {
    throw new Error("公開選手・パーツ・お知らせのマスターが不足しています。");
  }

  const files = {
    "/data/players.json": JSON.stringify(publicPlayers),
    "/data/parts.json": JSON.stringify(publicParts),
    "/data/rating-state.json": JSON.stringify(snapshot["rating-state"]),
    "/data/tournaments/index.json": JSON.stringify(index),
    [`/data/tournaments/${month}.json`]: JSON.stringify(monthDocument),
    "/data/statistics.json": JSON.stringify(snapshot.statistics),
    "/data/notices.json": JSON.stringify(publicNotices),
  };
  return files;
}
