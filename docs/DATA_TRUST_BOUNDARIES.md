# BEYRate 外部データの信頼境界

以下はソース上の境界です。稼働中の設定や全入力パターンの検証結果とは区別します。サーバーから返ったJSON、端末の保存値、認証済みユーザーが送った値も、型注釈だけでは信頼しません。

| 入り口 | 信頼してよいもの・照合すべきもの | 主な実装 |
| --- | --- | --- |
| 公開JSON → 公開画面 | HTTP成功だけでは形式を保証しない。主要文書の構造を先に検証し、個別大会は一覧と対象・日付を照合。壊れた必須文書を確定データとして保存しない。任意の統計が使えない場合は統計だけを空にする | [publicData.ts](../apps/public-web/src/lib/publicData.ts)、[合成テスト](../apps/public-web/src/lib/test/publicData.test.ts) |
| 公開レートJSON → 管理画面 | 単独読込・初期読込のどちらも、版と選手ごとのレート・RD・ボラティリティを検証してから適用。最終参加日のない旧データと、両ファイルが未公開の初期状態は維持する | [レートJSONの検証](../apps/workspace-web/src/features/rating/parsePublishedRatingState.ts)、[管理側の合成テスト](../apps/workspace-web/src/lib/test/publishedWorkspace.test.ts) |
| お知らせJSON → 公開・管理画面 | 同じ検証関数で版・生成時刻と一覧の各項目を照合する。管理側は404だけを未公開のお知らせとして扱う | [共通の検証](../packages/shared/src/publishedNoticesValidation.ts) |
| 大会一覧JSON → 公開・管理画面 | 大会ID・開催日・参加者一覧等の行の形式は共通で検証。管理ではv1/v2を読み、v2の公開資産パスは個別取得前に照合する | [一覧行の検証](../packages/shared/src/publishedTournamentIndexValidation.ts)、[管理側の復元](../apps/workspace-web/src/lib/publishedWorkspace.ts) |
| 大会別v2 JSON → 管理画面 | 既存の公開側と同じ照合を使い、対象・開催日・版・公開行・暗号化容器の必須構造が不正なら復号へ進まない | [v2共通検証](../packages/shared/src/publishedTournamentAssetValidation.ts) |
| 月別JSON → 公開・管理画面 | 要求月と文書中の月・ヘッダー・暗号化容器を一致させる。管理の旧月別復元も、参照された大会の公開行を復号前に確認する | [月別の共通検証](../packages/shared/src/publishedTournamentAssetValidation.ts) |
| 復号後の大会原本 → 管理画面 | 月別・大会別のどちらも、復元対象の試合結果・ベイ構成と任意のレート履歴の構造を検証する。旧スコアの未記録値は0にしない | [復号後の共通検証](../packages/shared/src/privateTournamentValidation.ts) |
| 公開パーツJSON → 管理画面 | 公開側と同じ検証で分類・パーツ各行を確認してから採番を補う。不正な公開応答で端末下書きは置き換えない | [共通の検証](../packages/shared/src/publishedPartsValidation.ts) |
| 詳細対戦の静的JSON → 公開画面 | 一覧の版・ID・個別パスを照合し、個別JSONと旧アーカイブの暗号化容器を復号前に確認する。旧アーカイブの404だけを未公開として扱う | [読取と検証](../apps/public-web/src/features/battle-analysis/battleAnalysisStore.ts) |
| 端末キャッシュ → 公開画面 | 保存時刻と主要な配列・レコードを確認し、壊れた保存値は無視する。端末値はログインや公開リビジョンの根拠にしない | [公開データのキャッシュ](../apps/public-web/src/lib/publicData.ts) |
| 管理画面 → Firestore | UIでの操作可否に加え、RulesのUID・権限と下書きの対象・版・トークンを照合。別端末で更新したものの上書きや破棄を前提にしない | [Rules](../firestore.rules)、[下書きのトランザクション](../apps/workspace-web/src/features/workspace-drafts/firestoreDrafts.ts) |
| 管理・本人API → Worker | 認証済みトークンの本人性と、操作対象に対する権限は別に確認。エンドポイントごとに入力形式とサイズ、公開版／固定申請を検証する。画面のロールや申請IDだけを認可に使わない | [Worker入口](../cloudflare-data/static-worker.mjs)、[共通HTTP処理](../cloudflare-data/routes/worker-http.mjs) |
| 管理者の計算結果 → 確定データ | 計算クライアントの出力は確定原本ではない。Workerで現在の版と固定申請を照合し、排他制御後に配信。応答不明は再送前に配信記録を照合 | [構成とデータの流れ](ARCHITECTURE.md)、[障害時の確認](WORKER_RECOVERY.md) |
| CLI・運用端末 → Worker | コード更新や運用専用処理は承認済み端末と署名付き経路だけを使用。入力ファイル・基準版の照合と、配信後の確認を省かない | [通常運用手順](../cloudflare-data/README.md) |

公開用JSONには公開する項目だけを含めます。本人向けや管理用の原本、未確定の下書き、暗号鍵を同じ公開型・保管先として扱いません。古い形式との互換は、信頼境界で形式を見分けたうえで維持します。

現時点で、公開統計と大会詳細の一部は主要構造を確認する段階です。入れ子の全数値、全ルートの契約、実配信データとの照合まで済んでいるわけではありません。入力検証を追加するときは、正常な旧形式と不正な新入力の両方を合成テストで確認してください。

本人結果・統計も復号後に原本の形を検証する。旧スコアの未記録の試合は表示用集計から除き、0点は数値として残す。

## 外部JSONの検証範囲（通常の画面）

| 分類 | この改修で確認した範囲 | 次に確認する範囲 |
| --- | --- | --- |
| 公開ファイル | 公開・管理で共用する大会一覧行、お知らせ、パーツ、大会別・月別の入れ物と公開行。管理ではレートと復元用大会属性、復号結果も検証する | 公開キャッシュの互換や未検査の入れ子の項目 |
| ログイン後のJSON | 本人向け照会では公開版・選手行・対象大会一覧を検証。管理の確定配信照合と選手ログイン設定の対象・版・保存応答にも個別検証がある | 詳細対戦では一覧・個別・旧アーカイブを検証済み。各ルートの版照合・全レスポンスの棚卸しは別途 |
| 端末保存・Firestore下書き／運用CLI | 外部HTTPの戻り値とは別の信頼境界。公開ファイルの検証結果で代用しない | 各経路の形式・復旧・互換を別途検証 |
