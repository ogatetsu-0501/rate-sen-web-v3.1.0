/**
 * OPで使用する画像をすべて読み込み、ブラウザでデコードできる状態になるまで待ちます。
 * 2000px級のレイヤーが多いスマートフォンでも、後半装飾だけ未デコードのまま
 * タイムラインが進んでしまうことを防ぎます。
 */
export async function waitForOpeningImages(
  stage: HTMLElement,
  signal: AbortSignal,
  setLoadingProgress: (progress: number) => void,
): Promise<void> {
  if (signal.aborted) return;
  const images = Array.from(
    stage.querySelectorAll<HTMLImageElement>(".top-opening__crop-image"),
  );
  const totalImages = images.length;
  let completedImages = 0;

  if (!totalImages) {
    setLoadingProgress(100);
    return;
  }

  setLoadingProgress(0);

  await Promise.all(
    images.map(async (image) => {
      if (!image.complete) {
        await new Promise<void>((resolve) => {
            function finishImageWait() {
            image.removeEventListener("load", finishImageWait);
            image.removeEventListener("error", finishImageWait);
            signal.removeEventListener("abort", finishImageWait);
            resolve();
          }

          if (signal.aborted) {
            finishImageWait();
          } else {
            image.addEventListener("load", finishImageWait, { once: true });
            image.addEventListener("error", finishImageWait, { once: true });
            signal.addEventListener("abort", finishImageWait, { once: true });
          }
        });
      }

      if (signal.aborted) return;

      if (!!image.decode && image.naturalWidth > 0) {
        try {
          await image.decode();
        } catch {
          // Safari等では表示可能な画像でもdecode()が失敗することがあります。
          // 読み込み自体が完了していれば、OPを停止させず描画へ進みます。
        }
      }

      completedImages += 1;
      if (!signal.aborted) {
        setLoadingProgress(Math.round((completedImages / totalImages) * 100));
      }
    }),
  );
}
