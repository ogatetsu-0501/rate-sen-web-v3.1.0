import { validateSnapshot } from "./validate.mjs";

/**
 * 公開可能な大会設定だけを列挙します。
 * 管理者UIDなどの運営情報はR2のマスターにのみ保存し、公開JSONには出しません。
 */
const PUBLIC_TOURNAMENT_FIELDS = [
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
];

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * 既存のログインユーザー向けAES-256-GCM形式で非公開部分だけを暗号化します。
 * 復号鍵はFirestoreで配布する既存の鍵を想定しています。
 */
async function encryptJson(value, keyDocument) {
  const keyId = keyDocument?.["active-key-id"];
  const keyBase64 = keyDocument?.keys?.[keyId];
  if (!keyId || !keyBase64) {
    throw new Error("暗号鍵が指定されていません。");
  }

  const decoded = atob(keyBase64);
  const rawKey = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  const isValidKey = rawKey.byteLength === 32;
  if (!isValidKey) {
    throw new Error("暗号鍵はAES-256用の32バイトが必要です。");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plain,
  );
  return {
    "key-id": keyId,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/** 不正な大会IDをパスに利用しないよう検証します。 */
function tournamentFilePath(tournament) {
  const id = tournament["tournament-id"];
  const hasSafeId = typeof id === "string"
    && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
  if (!hasSafeId) {
    throw new Error("大会IDに使用できない文字が含まれています。");
  }
  const month = tournament["held-on"].slice(0, 7);
  return `/data/tournaments/${month}/${id}.json`;
}

/**
 * 試合結果の公開部分には選手IDと対戦順のみを残します。
 * スコアはprivate-dataに保存し、採用ベイも平文には出しません。
 */
function buildPublicData(snapshot) {
  const tournament = snapshot.tournament;
  const data = {};

  for (const field of PUBLIC_TOURNAMENT_FIELDS) {
    if (Object.hasOwn(tournament, field)) {
      data[field] = tournament[field];
    }
  }

  data.matches = snapshot.matches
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
  data.ratings = tournament["public-ratings"] ?? [];
  return data;
}

/** ログイン後の詳細表示や個人分析で使用するデータをまとめます。 */
function buildPrivateData(snapshot) {
  const results = {};
  for (const match of snapshot.matches) {
    const isCompleted = match.status === "completed";
    const hasScores = typeof match["player-1-score"] === "number"
      && typeof match["player-2-score"] === "number";
    if (!isCompleted || !hasScores) {
      continue;
    }
    results[match["match-id"]] = [
      match["player-1-score"],
      match["player-2-score"],
    ];
  }

  return {
    results,
    "bey-entries": snapshot.tournament["collect-bey-data"] === false
      ? {}
      : (snapshot.tournament["bey-entries"] ?? {}),
    "rating-changes-by-match": snapshot["rating-changes-by-match"] ?? {},
    "grants-next-placement-rating-protection":
      !!snapshot.tournament["grants-next-placement-rating-protection"],
  };
}

/**
 * 管理者端末で計算・確定した1大会を、1つの公開用JSONへ変換します。
 * 公開部分と暗号化部分の両方を同じ大会リビジョンへ紐付けます。
 */
export async function buildTournamentAsset(snapshot, keyDocument) {
  validateSnapshot(snapshot);
  const tournament = snapshot.tournament;
  const path = tournamentFilePath(tournament);
  const data = {
    version: 2,
    "tournament-id": tournament["tournament-id"],
    "tournament-name": tournament["tournament-name"],
    "held-on": tournament["held-on"],
    revision: tournament.revision,
    "public-data": buildPublicData(snapshot),
    "private-data": await encryptJson(buildPrivateData(snapshot), keyDocument),
  };

  return { path, data };
}

/**
 * 公開用マスターも含めたテスト用の静的JSON集合を組み立てます。
 * 本実装では複数大会の一覧を統合し、他大会のアセットを保持します。
 */
export async function buildPreviewPublicFiles(snapshot, keyDocument, masters) {
  const hasMasters = Array.isArray(masters?.players?.players)
    && Array.isArray(masters?.parts?.parts)
    && Array.isArray(masters?.notices?.notices);
  if (!hasMasters) {
    throw new Error("公開選手・パーツ・お知らせのマスターが不足しています。");
  }

  const asset = await buildTournamentAsset(snapshot, keyDocument);
  const tournament = snapshot.tournament;
  const generatedAt = tournament["updated-at"] ?? tournament["finalized-at"];

  const index = {
    version: 2,
    "generated-at": generatedAt,
    tournaments: [{
      "tournament-id": tournament["tournament-id"],
      "tournament-name": tournament["tournament-name"],
      "held-on": tournament["held-on"],
      month: tournament["held-on"].slice(0, 7),
      "asset-path": asset.path,
      "participant-ids": tournament["participant-ids"],
      "top-four": tournament["placement-player-ids"] ?? [],
    }],
  };

  return {
    "/data/players.json": JSON.stringify(masters.players),
    "/data/parts.json": JSON.stringify(masters.parts),
    "/data/rating-state.json": JSON.stringify(snapshot["rating-state"]),
    "/data/notices.json": JSON.stringify(masters.notices),
    "/data/statistics.json": JSON.stringify(snapshot.statistics),
    "/data/tournaments/index.json": JSON.stringify(index),
    [asset.path]: JSON.stringify(asset.data),
  };
}
