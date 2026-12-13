import { expect, it, vi } from "vitest";
import { waitForOpeningImages } from "../waitForOpeningImages";

function openingImage({ complete = false, naturalWidth = 40 } = {}) {
  const image = document.createElement("img");
  const decode = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperties(image, {
    complete: { value: complete },
    naturalWidth: { value: naturalWidth },
    decode: { value: decode },
  });
  image.className = "top-opening__crop-image";
  return { image, decode };
}

it("読み込み対象がなければ待機せず100%にする", async () => {
  const progress = vi.fn();
  await waitForOpeningImages(document.createElement("div"), new AbortController().signal, progress);
  expect(progress.mock.calls).toEqual([[100]]);
});

it("未完了の画像を並行で待ち、正常・画像エラー・デコード失敗を進捗へ反映する", async () => {
  const stage = document.createElement("div");
  const cached = openingImage({ complete: true });
  const pending = openingImage();
  const broken = openingImage({ naturalWidth: 0 });
  // エラーやデコード非対応の画像でも既存の演出を止めない。
  pending.decode.mockRejectedValue(new Error("合成デコード失敗"));
  const otherImage = document.createElement("img");
  stage.append(cached.image, pending.image, broken.image, otherImage);
  const progress = vi.fn();
  const waiting = waitForOpeningImages(stage, new AbortController().signal, progress);
  expect(progress.mock.calls).toEqual([[0]]);
  broken.image.dispatchEvent(new Event("error"));
  pending.image.dispatchEvent(new Event("load"));
  await waiting;
  expect(progress.mock.calls).toEqual([[0], [33], [67], [100]]);
  expect(cached.decode).toHaveBeenCalledOnce();
  expect(pending.decode).toHaveBeenCalledOnce();
  expect(broken.decode).not.toHaveBeenCalled();
});

it("中止で未読込みのイベント購読を解除し、デコード完了が遅れても進捗を書かない", async () => {
  const stage = document.createElement("div");
  const pending = openingImage();
  const cached = openingImage({ complete: true });
  let finish!: () => void;
  cached.decode.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  stage.append(pending.image, cached.image);
  const removeListener = vi.spyOn(pending.image, "removeEventListener");
  const controller = new AbortController();
  const progress = vi.fn();
  const waiting = waitForOpeningImages(stage, controller.signal, progress);
  expect(cached.decode).toHaveBeenCalledOnce();
  controller.abort();
  pending.image.dispatchEvent(new Event("load"));
  finish();
  await waiting;
  expect(removeListener.mock.calls.map(([event]) => event)).toEqual(["load", "error"]);
  expect(progress.mock.calls).toEqual([[0]]);
  expect(pending.decode).not.toHaveBeenCalled();
  await waitForOpeningImages(stage, controller.signal, progress);
  expect(progress.mock.calls).toEqual([[0]]);
});
