/**
 * 移行確認専用の読み取りWorkerです。認証鍵や平文データは保持しません。
 * 公開対象は、既存の公開JSONと個別AES-GCM暗号化済みアーカイブに限定します。
 */
const PUBLIC_FILE_KEYS = new Set([
  "data/players.json",
  "data/rating-state.json",
  "data/parts.json",
  "data/statistics.json",
  "data/notices.json",
  "data/tournaments/index.json",
  "data/seasons/legacy.json",
  "data/seasons/legacy-rating-snapshots.json",
]);
const MONTH_FILE_PATTERN = /^data\/tournaments\/\d{4}-(0[1-9]|1[0-2])\.json$/;
const BATTLE_ARCHIVE_KEY = "data/battle-analysis/batches.v2.json";

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS || "https://beyrate-prod.web.app")
    .split(",").map((value) => value.trim());

  const headers = new Headers({ Vary: "Origin" });
  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
  }
  return headers;
}

/** R2の読み取りだけを許可し、未公開のパスやファイル一覧を配信しません。 */
export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");

    const isReadRequest = request.method === "GET" || request.method === "HEAD";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (!isReadRequest) {
      return new Response("Method Not Allowed", { status: 405, headers });
    }

    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const isPublicFile = PUBLIC_FILE_KEYS.has(key) || MONTH_FILE_PATTERN.test(key);
    const isBattleArchive = key === BATTLE_ARCHIVE_KEY;
    if (!isPublicFile && !isBattleArchive) {
      return new Response("Not Found", { status: 404, headers });
    }

    const bucket = isBattleArchive ? env.BATTLE_ANALYSIS_BUCKET : env.BEYRATE_DATA_BUCKET;
    if (!bucket) {
      return new Response("R2 binding is missing", { status: 503, headers });
    }

    const object = request.method === "HEAD"
      ? await bucket.head(key)
      : await bucket.get(key);
    if (!object) {
      return new Response("Not Found", { status: 404, headers });
    }

    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("ETag", object.httpEtag);
    const body = request.method === "HEAD" ? null : object.body;
    return new Response(body, { status: 200, headers });
  },
};
