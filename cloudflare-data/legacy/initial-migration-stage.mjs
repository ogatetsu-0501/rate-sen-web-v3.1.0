import { validateRatingHistory } from "../rating/rating-history-validation.mjs";
import { validateSnapshot } from "../tournaments/validate.mjs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREVIEW_HOST_PATTERN = /^https:\/\/beyrate-data-preview\.[a-z0-9-]+\.workers\.dev$/;

/** 初回移行だけに使う接続処理です。通常の保存APIへ渡し、配信APIは呼びません。 */
export async function stageInitialMigration(input, apiBaseUrl, idToken, fetcher = fetch) {
  const base = apiBaseUrl?.trim().replace(/\/$/, "");
  const isPreview = typeof base === "string" && PREVIEW_HOST_PATTERN.test(base);
  const hasToken = typeof idToken === "string" && !!idToken.trim();
  if (!isPreview || !hasToken) throw new Error("専用プレビューWorkerのURLと認証済みIDトークンが必要です。");

  // 送信前に全大会を検証し、不正な入力で一部だけ保存しないようにします。
  const snapshots = input?.snapshots;
  const hasInitialInput = input?.["expected-revision"] === 0 && Array.isArray(snapshots) && !!snapshots.length;
  if (!hasInitialInput) throw new Error("初回移行用の入力が不正です。");
  validateRatingHistory(input["rating-replay-history"], snapshots);
  const serialized = snapshots.map(snapshot => validateSnapshot(snapshot));

  // 認証情報を他のホストへ転送しないため、リダイレクトは禁止します。
  const headers = { authorization: "Bearer " + idToken, "content-type": "application/json" };
  const request = async (path, options = {}) => {
    const response = await fetcher(base + path, { ...options, headers, redirect: "error", cache: "no-store" });
    if (!response.ok) throw new Error("移行保存APIに失敗しました (HTTP " + response.status + ")。公開状態を確認してください。");
    return response.json();
  };

  // 候補が既に存在する環境では、勝手に上書き・再実行しません。
  const endpoint = "/api/preview/publications";
  const head = await request(endpoint);
  const isEmpty = head.revision === 0 && head["published-revision"] === 0 && head.status === "empty";
  if (!isEmpty) throw new Error("初回移行先が空ではありません。既存候補を確認してください。");

  // 大会原本を通常の不変スナップショットとして保存します。
  const ids = [];
  for (const [index, body] of serialized.entries()) {
    const result = await request("/api/preview/snapshots", { method: "POST", body });
    const tournament = snapshots[index].tournament;
    const isMatching = typeof result.id === "string" && UUID_PATTERN.test(result.id)
      && result["object-key"] === "preview/snapshots/" + result.id + ".json"
      && result["tournament-id"] === tournament["tournament-id"]
      && result["tournament-revision"] === tournament.revision && !ids.includes(result.id);
    if (!isMatching) throw new Error("大会保存APIの応答が一致しません。");
    ids.push(result.id);
  }

  // 既存APIの楽観的競合制御でrevision 1を作成します。配信済みrevisionは0のままです。
  const result = await request(endpoint, {
    method: "POST",
    body: JSON.stringify({
      "expected-revision": 0,
      "snapshot-ids": ids,
      masters: input.masters,
      "rating-replay-history": input["rating-replay-history"],
    }),
  });
  const key = result["candidate-key"];
  const prefix = "preview/publications/candidates/";
  const isCandidate = result.revision === 1 && result.status === "staged"
    && typeof key === "string" && key.startsWith(prefix) && key.endsWith(".json")
    && UUID_PATTERN.test(key.slice(prefix.length, -5));
  if (!isCandidate) throw new Error("初回公開候補の応答が不正です。再試行前に公開状態を確認してください。");
  return result;
}
