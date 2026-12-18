/** 運用上の鍵未準備と、読み取り元の想定外の障害を区別する。 */
export class PrivateDataKeyNotReadyError extends Error {
  constructor() {
    super("非公開データ閲覧用の鍵がまだ準備されていません。");
  }
}
