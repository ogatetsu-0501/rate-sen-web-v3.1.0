// 詳細対戦の過去アーカイブだけを照合する読み取り専用アダプターです。
const PAGE_SIZE = 200;
const PREFIX = "data/battle-analysis/v3/batches/";
const ARCHIVES = new Set(["data/battle-analysis/batches.json", "data/battle-analysis/batches.v2.json", "data/battle-analysis/v3/index.json"]);
const BATCH = /^data\/battle-analysis\/v3\/batches\/[a-zA-Z0-9_-]{1,128}\.json$/;

/** 固定の操作種別・HTTPステータスだけを診断に使い、応答本文や認証ヘッダーを表示しません。 */
class BattleArchiveError extends Error {
  constructor(message, operation, status, cause) {
    super(message, { cause });
    this.archiveOperation = operation;
    this.httpStatus = status;
  }
}

async function requestArchive(fetcher, url, options, operation) {
  try {
    return await fetcher(url, options);
  } catch (cause) {
    throw new BattleArchiveError("詳細対戦アーカイブの通信に失敗しました。", operation, undefined, cause);
  }
}

async function readArchiveJson(response, operation) {
  try {
    return await response.json();
  } catch (cause) {
    throw new BattleArchiveError("詳細対戦アーカイブのJSON解析に失敗しました。", operation, response.status, cause);
  }
}

export function createOfficialBattleArchive(config, fetcher = fetch) {
  if (!/^[a-f0-9]{32}$/i.test(config?.accountId ?? "") || !config.apiToken) throw new Error("詳細対戦アーカイブの読み取り設定が不足しています。");
  const root = "https://api.cloudflare.com/client/v4/accounts/" + config.accountId + "/r2/buckets/beyrate-battle-analysis/objects";
  const options = { method: "GET", headers: { authorization: "Bearer " + config.apiToken }, redirect: "error", cache: "no-store" };
  return {
    async get(key) {
      if (!ARCHIVES.has(key) && !BATCH.test(key)) throw new Error("詳細対戦アーカイブの参照が不正です。");
      const response = await requestArchive(fetcher, root + "/" + key, options, "get");
      if (response.status === 404) return null;
      if (!response.ok) throw new BattleArchiveError("詳細対戦アーカイブの取得に失敗しました。", "get", response.status);
      return { json: () => readArchiveJson(response, "get") };
    },
    async list({ prefix, cursor }) {
      if (prefix !== PREFIX || (cursor && typeof cursor !== "string")) throw new Error("詳細対戦アーカイブの一覧条件が不正です。");
      const query = new URLSearchParams({ prefix, per_page: String(PAGE_SIZE) });
      if (cursor) query.set("cursor", cursor);
      const response = await requestArchive(fetcher, root + "?" + query, options, "list");
      if (!response.ok) throw new BattleArchiveError("詳細対戦アーカイブの一覧を取得できません。", "list", response.status);
      const result = await readArchiveJson(response, "list");
      // Cloudflare REST APIではresult_infoとis_truncatedは省略可能です。
      // 空の最終ページも受け入れますが、失敗応答や不正な原本パスは空扱いしません。
      const validResult = result?.success === true && Array.isArray(result.result)
        && result.result.every(item => typeof item?.key === "string" && BATCH.test(item.key));
      if (!validResult) throw new Error("詳細対戦アーカイブの一覧応答が不正です。result");
      const info = result.result_info;
      const validInfo = info == null || (typeof info === "object" && !Array.isArray(info)
        && (!Object.hasOwn(info, "is_truncated") || typeof info.is_truncated === "boolean")
        && (!Object.hasOwn(info, "cursor") || info.cursor == null || typeof info.cursor === "string"));
      if (!validInfo) throw new Error("詳細対戦アーカイブの一覧応答が不正です。pagination");
      const nextCursor = info?.cursor;
      const truncated = info?.is_truncated ?? !!nextCursor;
      // 続きがあるのにカーソルがない場合や、ページ上限に達して完了が不明な場合は停止します。
      const missingCursor = truncated && !nextCursor;
      const pageLimit = Number.isSafeInteger(info?.per_page) && info.per_page > 0 ? info.per_page : PAGE_SIZE;
      const unclearEnd = info?.is_truncated === undefined && !nextCursor && result.result.length >= pageLimit;
      if (missingCursor || unclearEnd) throw new Error("詳細対戦アーカイブの一覧応答が不正です。incomplete");
      return { objects: result.result.map(item => ({ key: item.key })), truncated, cursor: truncated ? nextCursor : undefined };
    },
  };
}
