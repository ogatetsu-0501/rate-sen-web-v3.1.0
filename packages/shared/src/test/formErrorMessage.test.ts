import { expect, it } from "vitest";
import { formErrorMessage } from "../formErrorMessage";

const fallback = "下書きを保存できませんでした。";

it.each([null, undefined, 0, "", "  "])("Errorの理由が文字列でないか空欄なら操作別の案内を返す: %j", message => {
  const caught = Object.assign(new Error(), { message });
  expect(formErrorMessage(caught, fallback)).toBe(fallback);
});

it("例外以外を理由にせず、空欄でないErrorの理由はそのまま表示する", () => {
  expect(formErrorMessage(null, fallback)).toBe(fallback);
  expect(formErrorMessage({ message: "対象外" }, fallback)).toBe(fallback);
  expect(formErrorMessage(new Error("  再試行してください。  "), fallback)).toBe("  再試行してください。  ");
});
