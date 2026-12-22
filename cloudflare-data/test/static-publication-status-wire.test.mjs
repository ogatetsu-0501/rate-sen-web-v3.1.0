import assert from "node:assert/strict";
import { test } from "node:test";
import { loadStaticPublicationStatus } from "../publication/static-publication-status.mjs";

test("公開状態GET用の応答は確定済みと切替結果未確定を区別する", async () => {
  for (const [reservation, responseFields] of [
    [null, { status: "published", "publication-reserved": false, "error-code": "" }],
    [{ phase: "activation" }, { status: "activation-uncertain", "publication-reserved": true, "error-code": "activation-uncertain" }],
  ]) {
    const env = { PUBLICATION_COORDINATOR: {
      idFromName: name => name,
      get: () => ({ fetch: async (_url, options) => {
        assert.deepEqual(JSON.parse(options.body), { action: "status-for-owner", input: { owner: "fixture" } });
        return Response.json({
          state: { revision: 7, "catalog-digest": "synthetic", reservation },
          receipt: { owner: "fixture", revision: 6, token: "draft-fixture", "draft-target-id": "tournament-fixture" },
        });
      } }),
    } };
    assert.deepEqual(await loadStaticPublicationStatus(env, { uid: "fixture" }), {
      revision: 7, "published-revision": 7, "updated-at": "", ...responseFields,
      "published-draft-receipt": { revision: 6, "draft-token": "draft-fixture", "draft-target-id": "tournament-fixture" },
    });
  }
});
