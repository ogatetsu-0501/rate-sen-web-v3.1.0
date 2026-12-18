import type { PublicDataBundle } from "../../publicDataTypes";

interface PublicDocumentFixtures {
  "/data/players.json": PublicDataBundle["players"];
  "/data/rating-state.json": PublicDataBundle["rating-state"];
  "/data/parts.json": PublicDataBundle["parts"];
  "/data/tournaments/index.json": PublicDataBundle["tournaments"];
  "/data/notices.json": PublicDataBundle["notices"];
}

/** 公開の必須JSONだけ。統計や大会詳細はシナリオごとに追加する。 */
export function makePublicDocumentFixtures(playersGeneratedAt = ""): PublicDocumentFixtures & Record<string, object | undefined> {
  return {
    "/data/players.json": { version: 1, "generated-at": playersGeneratedAt, players: [] },
    "/data/rating-state.json": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
    "/data/parts.json": { version: 1, "updated-at": "", categories: [], parts: [] },
    "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [] },
    "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
  };
}

/** 同じ公開JSON群を、合成fetchの成功応答または未配信404に変換する。 */
export function publicDocumentResponse(documents: Record<string, object | undefined>, path: string): Response {
  const body = documents[path];
  return body ? Response.json(body) : new Response(null, { status: 404 });
}
