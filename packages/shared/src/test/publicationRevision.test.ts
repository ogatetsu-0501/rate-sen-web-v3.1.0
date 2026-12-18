import { expect, it } from "vitest";
import { isNonNegativePublicationRevision, isPublishedRevisionNumber } from "../publicationRevision.mjs";

it("公開番号の形式を照合し、初期状態の0と確定版を区別する", () => {
  for (const value of [0, -0, 1, 7, Number.MAX_SAFE_INTEGER]) {
    expect(isNonNegativePublicationRevision(value)).toBe(true);
    expect(isPublishedRevisionNumber(value)).toBe(value >= 1);
  }
  for (const value of [null, undefined, "0", "1", NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    expect(isNonNegativePublicationRevision(value)).toBe(false);
    expect(isPublishedRevisionNumber(value)).toBe(false);
  }
});
