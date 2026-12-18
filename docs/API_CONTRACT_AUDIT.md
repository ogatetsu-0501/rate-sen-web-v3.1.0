# APIの型と実行時検証の棚卸し（No.68、一部No.69）

基準: Draft PR #38 `f313588`。アプリからHTTPで読む主要経路と送信型を確認した。型定義があることと、受信したJSONの検証が済んでいることは別。実配備へのリクエストは実行していない。

| 経路 | 現在の境界 | 次の作業 |
| --- | --- | --- |
| 新方式の大会・マスター公開 | [管理クライアント](../apps/workspace-web/src/features/publish/staticPublicationClient.ts)はJSONを `unknown` で受け取り、確定時は次の公開番号と `published` を確認。大会のみ `published-revision` も照合する。マスターの返却項目が少ないのは[生成側の仕様](../cloudflare-data/publication/static-update.mjs)。 | [大会計算](../apps/workspace-web/src/features/publish/scopedTournamentCalculation.ts)にすでにある行・範囲の検証を活かし、クライアントの広い計算入力アサーションで保証していない項目を分離する。再送や公開可否の条件は変えない。 |
| 管理の公開済みデータ・状態 | [プロトコル](../apps/workspace-web/src/features/publish/cloudflarePublicationProtocol.ts)と管理クライアントが、公開版、一覧・履歴・大会原本、状態を照合。認可された大会の差し替えと取得の範囲は別の責務。 | 大会原本の互換項目は既存形式と照合し、必須にできる項目を個別に判断する。照会の「要照合」を確定成功型に混ぜない。 |
| 選手の認証設定 | [専用クライアント](../apps/workspace-web/src/features/players/playerAuthClient.ts)は対象選手と公開版を照合。GETは未登録の `auth: null` を許し、`changed` があれば拒否する。POSTは入力のログインID・有効設定と一致する認証情報と、真偽値の `changed` が必須。 | [既存テスト](../apps/workspace-web/src/features/players/test/playerAuthClient.test.ts)で呼び出し側の型を区別し、「未登録の読取と変更なしの確定を区別する」で応答を検証。今後の契約変更時もこの区別を維持し、認可や取得範囲は変えない。 |
| 公開側の個人戦績・詳細対戦 | [個人戦績](../apps/public-web/src/lib/personalScope.ts)は公開版と参照先を確認し、[詳細対戦](../apps/public-web/src/features/battle-analysis/battleAnalysisStore.ts)は投稿応答と静的アーカイブを検証。 | 投稿再送用に端末に保存した値の型は別に扱う。同じ投稿IDを維持する必要があるため、不正な保存値を自動削除して新規投稿にはしない。 |
| 公開データファイル | [公開側](../apps/public-web/src/lib/publicData.ts)と[管理側](../apps/workspace-web/src/lib/publishedWorkspace.ts)でJSONを検査し、それぞれの用途に合わせて読み込む。 | APIのHTTP応答型とは区別して、共有できるJSON検証と環境別のフォールバックを棚卸しする（No.69）。 |
| 旧公開経路 | [旧R2クライアント](../apps/workspace-web/legacy/cloudflarePreviewPublisher.ts)は現行アプリから分離されている。管理には別の[Firebase Hostingクライアント](../apps/workspace-web/src/features/legacy-hosting/hostingPublisher.ts)があり、汎用の型指定だけで解釈するJSON応答が残る。 | 旧経路を停止できる証拠とはしない。配備との照合（No.01/02等）までは分離して維持し、現行の新経路に旧形式を再導入しない。 |

優先順は「公開・復元で使う確定データの応答型」「認証設定等の操作ごとの応答型」「外部サービス・旧版の型」。受信チェックを型アサーションで置き換えない。同じ現行契約は共通型に寄せ、用途や互換の要件が違う契約は分ける。

## 現行製品の読み取りAPI（No.68）

現行Workerの GET のみを対象にする。共有型の有無と受信時に検証する内容は別。更新POSTは次節、旧移行と手動運用APIは維持対象として別に扱う。

| 経路（/api/preview/static 配下） | 分類 | 実装上の根拠 |
| --- | --- | --- |
| `editable-tournaments` | 共有型あり | 順序付き大会ID列と基準版。受信側が重複と公開一覧への所属を照合した後、個別原本を取得する。 |
| `players` | 共有型あり | 基準版と選手行。認証属性がある行／ない行を区別し、受信後に画面用の空欄へ変換する。 |
| `rating-history` | 共有型あり | 基準版と `RatingReplayHistory`。受信側が版・リセット・チェックポイント行を確認する。 |
| `status` | 共有型あり、旧応答の読取は別契約 | 現行は `published` と `activation-uncertain` を明示的に区別し、受信時も別状態。古い補助項目や旧状態を受ける互換型は現行wire型で狭めない。照会が成功しても公開確定とは限らない。 |
| `tournaments/:id` | 既存decoderのみ | Workerから復号済みv2原本を返し、受信側が大会ID・版・試合の参加者を照合。旧スコア欠落、`null`、`0` を区別する合成回帰あり。旧来の任意派生項目もそのまま保持する。保存済みの旧値を画面用の型で過剰に保証しないため、現行の受信検証を維持する。 |
| `players/:id/auth` | 受信検証と操作別の共有型 | GETは対象・基準版と `auth: null` を検証し、変更結果の `changed` を受け付けない。保存応答とは意図して別契約。 |
| `personal-scope` | 既存decoderと公開側固有型 | 公開範囲・基準版・参照先を検証し、表示用の選手・大会一覧へ変換。管理原本の型とは意図して別契約。 |

[管理の共有型](../packages/shared/src/types/static-admin-api.ts)と[管理受信の合成試験](../apps/workspace-web/src/features/publish/test/staticPublicationClient.test.ts)は、型と実行時確認の両方を追う入口。Worker側は[状態応答](../cloudflare-data/test/static-publication-status-wire.test.mjs)と[大会原本応答](../cloudflare-data/admin/test/static-admin-tournament.test.mjs)を合成データで確認。選手認証と個人範囲については上表と下節の受信境界を参照。

`GET /api/health` は運用確認であり製品データ型の対象外。公開静的JSONはHTTPの管理DTOではなくファイル契約であり、No.69の実行時検証と分ける。旧・現行の値は既存の合成テストで照合し、未検証項目まで型で保証しない。

## 現行製品の更新API（No.68）

- 大会計算→確定は同じ固定申請と確定結果の要求型を使用。現行計算応答の形式タグと公開に必要な入れ物も[共有型](../packages/shared/src/types/static-tournament-api.ts)に統一。旧データ由来の原本の中身や形式タグ省略の互換性まで狭めず、送信本文と応答を合成で照合する。
- マスター公開・照合と大会確定は[管理の共有型](../packages/shared/src/types/static-admin-api.ts)を使用し、大会確定にだけ配信済み番号を必須とする。予約・解除、選手ログイン設定の取得と変更はそれぞれ固有の契約を維持する。
- 対戦投稿は[確定応答型](../packages/shared/src/types/battle-submission-api.ts)を初回201と再利用200で共用。公開アーカイブや下書き型は別契約として保持する。

**判定範囲:** 現行製品の主要なリクエストと応答で同じ内容の型を共用し、旧原本・個人範囲・外部運用は無理に統合しない。合成試験の結果であり、実サービスの認証・設定・既存データの全件検査ではない。

## 個人戦績・統計の正常応答（No.68、部分）

[Workerの生成元](../cloudflare-data/players/static-personal-scope.mjs)が返すのは
`revision`、`role`、`players`、`tournament-ids` の4項目。一般利用者の役割は
`null`、選手行は `management-id` と `player-name` の2項目だけ。
[正常応答の合成テスト](../apps/public-web/src/lib/test/personalScope.test.ts)は
[StaticPersonalScopeResponse](../apps/public-web/src/lib/personalScopeTypes.ts) と型を照合する。

[受信側](../apps/public-web/src/lib/personalScope.ts)は引き続き `unknown` から検証し、
公開版と対象を照合して、画面用の `visiblePlayers` と公開一覧順の `managedTournaments` に変換する。
合成テストの型照合は実際の応答検証を代替しない。

## 空の公開一覧と未取得の区別（No.68・69、部分）

- [月別の公開大会JSON](../packages/shared/src/test/publishedTournamentAssetValidation.test.ts)は、正常な月で大会キーが一件もないデータを空の地図のまま保持する。配信エラー、版の欠落、別月のデータとして扱わない。
- [公開対戦アーカイブの一覧](../apps/public-web/src/features/battle-analysis/test/battleAnalysisStore.test.ts)は、版があり投稿が0件の場合、空配列で正常終了する。個別アーカイブ取得・旧一覧・保存は開始しない。合成した読み取り依存のみ使用し、実認証・実配信の確認ではない。

## HTTPステータスとエラー本文の区分（No.106、部分）

業務上の確定可否と HTTP の成功は別に判断する。下表はローカルの合成テストとソースの照合であり、実配信先を呼び出していない。

| 境界 | 維持する違い | 根拠 |
| --- | --- | --- |
| 現行・旧 Worker の外向き応答 | 共通変換は JSON の `{error: string}` と no-store を使う。競合は409、要求・制御例外は指定ステータスを保持。構文エラーは400。 | [共通変換テスト](../cloudflare-data/routes/test/worker-http.test.mjs) |
| 内部の状態照会 | 通常は200と状態。保存先の予期しない停止は503と固定のエラー本文。呼出側はステータスを保持し、復旧後に同じ状態を照会できる。外向きのヘッダーは内部通信の契約に含めない。 | [メモリ内の状態照会テスト](../cloudflare-data/test/static-publication-coordinator.test.mjs) |
| 管理画面の公開操作 | 409は競合を案内し、503はHTTP番号を表示する。HTTP成功でも要照合は確定成功とせず、自動再送しない。 | [管理クライアントテスト](../apps/workspace-web/src/features/publish/test/staticPublicationClient.test.ts) |
| 旧経路と現行経路 | 現行入口の廃止済みAPIは410。旧入口の公開停止409とは区別する。 | [現行入口のテスト](../cloudflare-data/test/static-worker.test.mjs)、[旧入口の判定](../cloudflare-data/legacy/worker.mjs) |
| 詳細対戦投稿 | 新規は201、同一投稿の再利用は200。返すのは投稿本体。 | [応答分岐](../cloudflare-data/routes/public-routes.mjs)、[新規・再利用の合成テスト](../cloudflare-data/test/static-update.test.mjs) |

詳細対戦の再利用判定とHTTP変換は別。新規と再利用の受理結果は、ルートが実際に使う応答変換に合成入力を渡し、HTTP 201／200と投稿本体のJSONが一致することを[HTTP構築テスト](../cloudflare-data/routes/test/worker-http.test.mjs)でも確認する。認証・認可・実配信を含む通し試験ではない。運用処理の結果不明時の個別案内も、共通変換のテストだけで検証済みとはしない。
