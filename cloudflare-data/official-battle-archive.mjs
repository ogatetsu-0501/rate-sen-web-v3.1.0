// 詳細対戦の過去アーカイブだけを照合する読み取り専用アダプターです。
const PREFIX = "data/battle-analysis/v3/batches/";
const ARCHIVES = new Set(["data/battle-analysis/batches.json", "data/battle-analysis/batches.v2.json", "data/battle-analysis/v3/index.json"]);
const BATCH = /^data\/battle-analysis\/v3\/batches\/[a-zA-Z0-9_-]{1,128}\.json$/;

export function createOfficialBattleArchive(config, fetcher = fetch) {
  if (!/^[a-f0-9]{32}$/i.test(config?.accountId ?? "") || !config.apiToken) throw new Error("詳細対戦アーカイブの読み取り設定が不足しています。");
  const root = "https://api.cloudflare.com/client/v4/accounts/" + config.accountId + "/r2/buckets/beyrate-battle-analysis/objects";
  const options = { method: "GET", headers: { authorization: "Bearer " + config.apiToken }, redirect: "error", cache: "no-store" };
  return {
    async get(key) {
      if (!ARCHIVES.has(key) && !BATCH.test(key)) throw new Error("詳細対戦アーカイブの参照が不正です。");
      const response = await fetcher(root + "/" + key, options);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("詳細対戦アーカイブの取得に失敗しました。");
      return { json: () => response.json() };
    },
    async list({ prefix, cursor }) {
      if (prefix !== PREFIX || (cursor && typeof cursor !== "string")) throw new Error("詳細対戦アーカイブの一覧条件が不正です。");
      const query = new URLSearchParams({ prefix, per_page: "200" });
      if (cursor) query.set("cursor", cursor);
      const response = await fetcher(root + "?" + query, options);
      if (!response.ok) throw new Error("詳細対戦アーカイブの一覧を取得できません。");
      const result = await response.json();
      const info = result?.result_info;
      const valid = result?.success === true && Array.isArray(result.result) && typeof info?.is_truncated === "boolean"
        && (!info.is_truncated || (typeof info.cursor === "string" && !!info.cursor));
      if (!valid) throw new Error("詳細対戦アーカイブの一覧応答が不正です。");
      return { objects: result.result.map(item => ({ key: item.key })), truncated: info.is_truncated, cursor: info.cursor };
    },
  };
}
