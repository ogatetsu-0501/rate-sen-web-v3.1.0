import { describe, expect, it } from "vitest";
import { assessPublicationRecovery } from "../publicationRecovery";
import type { PublicationRecoveryCheck } from "../types/publicationType";

/** Hostingへ切替済みの操作を、安全に確定できる正常系の入力です。 */
const ready: PublicationRecoveryCheck = {
  requestedOperationId: "operation-1",
  lockedOperationId: "operation-1",
  recordedOperationId: "operation-1",
  operationStatus: "releasing",
  expectedVersion: "sites/data/versions/version-2",
  liveVersion: "sites/data/versions/version-2",
  expectedRevision: 3,
  savedRevision: 3,
};

describe("公開リリース中断時の復旧判断", () => {
  it("操作ID・公開Version・保存改訂番号が全て一致する時だけ確定する", () => {
    expect(assessPublicationRecovery(ready)).toBe("ready");
  });

  it("別の公開操作や公開準備中の操作を復旧しない", () => {
    expect(assessPublicationRecovery({ ...ready, lockedOperationId: "other" }))
      .toBe("operation-mismatch");
    expect(assessPublicationRecovery({ ...ready, recordedOperationId: "other" }))
      .toBe("operation-mismatch");
    expect(assessPublicationRecovery({ ...ready, operationStatus: "preparing" }))
      .toBe("operation-mismatch");
  });

  it("Hostingが別VersionまたはVersion不明なら確定しない", () => {
    expect(assessPublicationRecovery({ ...ready, liveVersion: "sites/data/versions/version-1" }))
      .toBe("release-mismatch");
    expect(assessPublicationRecovery({ ...ready, liveVersion: "" }))
      .toBe("release-mismatch");
  });

  it("公開後に保存内容が変化した場合や改訂番号が不正な場合は拒否する", () => {
    expect(assessPublicationRecovery({ ...ready, savedRevision: 4 }))
      .toBe("revision-mismatch");
    expect(assessPublicationRecovery({ ...ready, expectedRevision: 0, savedRevision: 0 }))
      .toBe("revision-mismatch");
  });
});
