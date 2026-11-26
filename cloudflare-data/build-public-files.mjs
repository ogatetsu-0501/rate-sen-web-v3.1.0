import { validateSnapshot } from "./validate.mjs";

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

/**
 * 複数の確定済み大会から、公開する静的JSONをまとめて構築します。
 * 大会ごとのファイルと一覧は同じ入力から作成し、不一致を防ぎます。
 *
 * ここではレートや統計の再計算を行いません。最新の確定済み
 * 公開リビジョンに明示された計算結果をそのまま利用します。
 */
export async function buildPreviewPublicCatalog(snapshots, keyDocument, masters, publication) {
  const hasMasters = Array.isArray(masters?.players?.players)
    && Array.isArray(masters?.parts?.parts)
    && Array.isArray(masters?.notices?.notices);
  if (!hasMasters) {
    throw new Error("公開選手・パーツ・お知らせのマスターが不足しています。");
  }

  const hasSnapshots = Array.isArray(snapshots) && !!snapshots.length;
  if (!hasSnapshots) {
    throw new Error("公開対象の確定済み大会がありません。");
  }

  // 公開リビジョンに含める大会を開催日・大会IDの順に確定します。
  // 同一大会IDが複数ある場合は勝手に採用せず、入力側へ修正を求めます。
  const ordered = snapshots.map((snapshot) => {
    validateSnapshot(snapshot);
    return snapshot;
  }).sort((left, right) => {
    return right.tournament["held-on"].localeCompare(left.tournament["held-on"])
      || right.tournament["tournament-id"].localeCompare(left.tournament["tournament-id"]);
  });
  const seenIds = new Set();
  const files = {
    "/data/players.json": JSON.stringify(masters.players),
    "/data/parts.json": JSON.stringify(masters.parts),
    "/data/notices.json": JSON.stringify(masters.notices),
  };
  const indexEntries = [];

  for (const snapshot of ordered) {
    const tournament = snapshot.tournament;
    const tournamentId = tournament["tournament-id"];
    if (seenIds.has(tournamentId)) {
      throw new Error(`大会IDが重複しています: ${tournamentId}`);
    }
    seenIds.add(tournamentId);

    // 非公開情報は各大会ファイル内のprivate-dataだけに格納します。
    const asset = await buildTournamentAsset(snapshot, keyDocument);
    if (Object.hasOwn(files, asset.path)) {
      throw new Error(`大会JSONの保存パスが重複しています: ${asset.path}`);
    }
    files[asset.path] = JSON.stringify(asset.data);
    indexEntries.push(buildTournamentIndexEntry(tournament, asset.path));
  }

  // 全体レートと統計は大会の開催日ではなく、同じ公開リビジョンの計算結果を使います。
  const hasRevision = Number.isSafeInteger(publication?.revision) && publication.revision >= 1;
  const hasGeneratedAt = typeof publication?.["generated-at"] === "string"
    && Number.isFinite(Date.parse(publication["generated-at"]));
  if (!hasRevision || !hasGeneratedAt) {
    throw new Error("全体の公開リビジョン・生成日時が不足しています。");
  }

  // 既存のスキーマ検証を利用し、全体計算結果の構造も確認します。
  validateSnapshot({
    ...ordered[0],
    "rating-state": publication["rating-state"],
    statistics: publication.statistics,
  });

  files["/data/rating-state.json"] = JSON.stringify(publication["rating-state"]);
  files["/data/statistics.json"] = JSON.stringify(publication.statistics);
  files["/data/tournaments/index.json"] = JSON.stringify({
    version: 2,
    "publish-revision": publication.revision,
    "generated-at": publication["generated-at"],
    tournaments: indexEntries,
  });
  return files;
}

/**
 * 既存の単体大会プレビューテスト向けAPIも維持します。
 * データ構築の実装は複数大会用に一本化しています。
 */
export async function buildPreviewPublicFiles(snapshot, keyDocument, masters) {
  return buildPreviewPublicCatalog([snapshot], keyDocument, masters, {
    revision: 1,
    "generated-at": snapshot.tournament["updated-at"] ?? snapshot.tournament["finalized-at"],
    "rating-state": snapshot["rating-state"],
    statistics: snapshot.statistics,
  });
}
