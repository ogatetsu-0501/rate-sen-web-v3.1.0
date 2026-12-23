import { assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { updateNoticeDocument } from "./notice-update.mjs";
import { publishStaticUpdate, readStaticJson } from "../publication/static-update.mjs";

const NOTICE_PATH = "/data/notices.json";

/** スーパー管理者による単一お知らせの更新。任意パス・全体データの直接上書きは禁止。 */
export async function publishStaticNotice(env, admin, input, operations) {
  assertGlobalPublisher(admin);
  const revision = input?.["expected-revision"];
  const id = input?.["notice-id"];
  const valid = Number.isSafeInteger(revision) && revision >= 1 && Object.hasOwn(input, "notice")
    && Object.keys(input).every(key => ["expected-revision", "notice-id", "notice", "draft-token"].includes(key));
  if (!valid) throw new PublicationRequestError("お知らせの公開入力が不正です。");
  return publishStaticUpdate(env, admin.uid, input["draft-token"], revision, async catalog => {
    const previous = await readStaticJson(env.STATIC_ASSETS, catalog, NOTICE_PATH);
    const next = updateNoticeDocument(previous, id, input.notice, new Date().toISOString());
    return { changes: { [NOTICE_PATH]: JSON.stringify(next) }, value: next };
  }, operations, id);
}
