/**
 * 公開可能な大会設定だけを列挙します。
 * 管理者UIDなどの運営情報はR2のマスターにのみ保存し、公開JSONには出しません。
 */
const PUBLIC_TOURNAMENT_FIELDS = [
  "tournament-name",
  "held-on",
  "revision",
  "participant-ids",
  "tournament-format",
  "tournament-seed-player-ids",
  "tournament-seed-slots",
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
 * 確定済み試合の公開部分には、試合ID・選手IDと、進行情報（段階・組・回戦・対戦順・不戦フラグ）を残します。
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
export function buildPrivateData(snapshot) {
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
    // 管理画面の復元に必要な権限情報は、公開部分へ出さず暗号化領域に保持します。
    "created-by-uid": snapshot.tournament["created-by-uid"],
    "owner-uid": snapshot.tournament["owner-uid"],
    "manager-uids": snapshot.tournament["manager-uids"],
    results,
    "bey-entries": snapshot.tournament["collect-bey-data"] === false
      ? {}
      : (snapshot.tournament["bey-entries"] ?? {}),
    ...(snapshot["match-rating-basis"]
      ? { "match-rating-basis": snapshot["match-rating-basis"] }
      : { "rating-changes-by-match": snapshot["rating-changes-by-match"] ?? {} }),
    "grants-next-placement-rating-protection":
      !!snapshot.tournament["grants-next-placement-rating-protection"],
  };
}

/**
 * 管理者端末で計算・確定した1大会を、1つの公開用JSONへ変換します。
 * 公開部分と暗号化部分の両方を同じ大会リビジョンへ紐付けます。
 */
export async function buildTournamentAsset(snapshot, keyDocument) {
  const encrypted = await encryptJson(buildPrivateData(snapshot), keyDocument);
  return assembleTournamentAsset(snapshot, encrypted);
}

/** Static Assets版の一般用鍵には、運営権限や管理専用フラグを含めません。
 * Firebase版・旧Cloudflare版の生成処理は移行完了まで変更しません。
 */
export function buildStaticPrivateData(snapshot) {
  const data = buildPrivateData(snapshot);
  for (const field of ["created-by-uid", "owner-uid", "manager-uids", "grants-next-placement-rating-protection"]) {
    delete data[field];
  }
  return data;
}

export async function buildStaticTournamentAsset(snapshot, keyDocument) {
  const encrypted = await encryptJson(buildStaticPrivateData(snapshot), keyDocument);
  return assembleTournamentAsset(snapshot, encrypted);
}

/** 共通の公開項目と暗号化済み詳細から大会ファイルを組み立てます。 */
export function assembleTournamentAsset(snapshot, encrypted) {
  const tournament = snapshot.tournament;
  const path = tournamentFilePath(tournament);
  const data = {
    version: 2,
    "tournament-id": tournament["tournament-id"],
    "tournament-name": tournament["tournament-name"],
    "held-on": tournament["held-on"],
    revision: tournament.revision,
    "public-data": buildPublicData(snapshot),
    "private-data": encrypted,
  };

  return { path, data };
}

/** 大会別JSONと一覧の対応を共通の形式で生成します。 */
export function buildTournamentIndexEntry(tournament, path) {
  return {
    "tournament-id": tournament["tournament-id"],
    "tournament-name": tournament["tournament-name"],
    "held-on": tournament["held-on"],
    month: tournament["held-on"].slice(0, 7),
    "asset-path": path,
    "participant-ids": tournament["participant-ids"],
    "top-four": tournament["placement-player-ids"] ?? [],
  };
}

