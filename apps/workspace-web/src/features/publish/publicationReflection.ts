/** 公開済み版の読み取り時だけ生じる、反映途中の状態です。 */
export class PublicationReflectionPending extends Error {
  constructor(message = "公開データの反映待ちです。少し待って再読み込みしてください。") {
    super(message);
    this.name = "PublicationReflectionPending";
  }
}

const READ_RETRY_DELAYS_MS = [350, 1650, 6000] as const;
const READ_RETRY_WINDOW_MS = 12000;

/** 候補スナップショットを破棄して全体を読み直します。書き込みには使用しません。 */
export async function readWhilePublicationReflects<T>(
  read: () => Promise<T>,
  isCurrent: () => boolean,
  onWaiting: () => void,
): Promise<T | undefined> {
  const retryUntil = Date.now() + READ_RETRY_WINDOW_MS;
  for (let attempt = 0; ; attempt++) {
    if (!isCurrent()) return undefined;
    try {
      return await read();
    } catch (error) {
      if (!isCurrent()) return undefined;
      const wait = READ_RETRY_DELAYS_MS[attempt];
      if (!(error instanceof PublicationReflectionPending) || wait === undefined || Date.now() + wait >= retryUntil) throw error;
      onWaiting();
      await new Promise<void>(resolve => setTimeout(resolve, wait));
    }
  }
}
