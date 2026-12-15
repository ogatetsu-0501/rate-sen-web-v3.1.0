# APIの型と実行時検証の棚卸し（No.68、一部No.69）

基準: Draft PR #38 `585654c60b8b5930eab303444d97172e8fa1a121`。アプリからHTTPで読む主要経路と送信型を確認した。型定義があることと、受信したJSONの検証が済んでいることは別。実配備へのリクエストは実行していない。

| 経路 | 現在の境界 | 次の作業 |
| --- | --- | --- |
| 新方式の大会・マスター公開 | [管理クライアント](../apps/workspace-web/src/features/publish/staticPublicationClient.ts)はJSONを `unknown` で受け取り、確定時は次の公開番号と `published` を確認。大会のみ `published-revision` も照合する。マスターの返却項目が少ないのは[生成側の仕様](../cloudflare-data/publication/static-update.mjs)。 | [大会計算](../apps/workspace-web/src/features/publish/scopedTournamentCalculation.ts)にすでにある行・範囲の検証を活かし、クライアントの広い計算入力アサーションで保証していない項目を分離する。再送や公開可否の条件は変えない。 |
| 管理の公開済みデータ・状態 | [プロトコル](../apps/workspace-web/src/features/publish/cloudflarePublicationProtocol.ts)と管理クライアントが、公開版、一覧・履歴・大会原本、状態を照合。認可された大会の差し替えと取得の範囲は別の責務。 | 大会原本の互換項目は既存形式と照合し、必須にできる項目を個別に判断する。照会の「要照合」を確定成功型に混ぜない。 |
| 選手の認証設定 | [専用クライアント](../apps/workspace-web/src/features/players/playerAuthClient.ts)は対象選手と公開版を照合。GETは未登録の `auth: null` を許し、`changed` があれば拒否する。POSTは入力のログインID・有効設定と一致する認証情報と、真偽値の `changed` が必須。 | [既存テスト](../apps/workspace-web/src/features/players/test/playerAuthClient.test.ts)で呼び出し側の型を区別し、「未登録の読取と変更なしの確定を区別する」で応答を検証。今後の契約変更時もこの区別を維持し、認可や取得範囲は変えない。 |
| 公開側の個人戦績・詳細対戦 | [個人戦績](../apps/public-web/src/lib/personalScope.ts)は公開版と参照先を確認し、[詳細対戦](../apps/public-web/src/features/battle-analysis/battleAnalysisStore.ts)は投稿応答と静的アーカイブを検証。 | 投稿再送用に端末に保存した値の型は別に扱う。同じ投稿IDを維持する必要があるため、不正な保存値を自動削除して新規投稿にはしない。 |
| 公開データファイル | [公開側](../apps/public-web/src/lib/publicData.ts)と[管理側](../apps/workspace-web/src/lib/publishedWorkspace.ts)でJSONを検査し、それぞれの用途に合わせて読み込む。 | APIのHTTP応答型とは区別して、共有できるJSON検証と環境別のフォールバックを棚卸しする（No.69）。 |
| 旧公開経路 | [旧R2クライアント](../apps/workspace-web/legacy/cloudflarePreviewPublisher.ts)は現行アプリから分離されている。管理には別の[Firebase Hostingクライアント](../apps/workspace-web/src/features/legacy-hosting/hostingPublisher.ts)があり、汎用の型指定だけで解釈するJSON応答が残る。 | 旧経路を停止できる証拠とはしない。配備との照合（No.01/02等）までは分離して維持し、現行の新経路に旧形式を再導入しない。 |

優先順は「公開・復元で使う確定データの応答型」「認証設定等の操作ごとの応答型」「外部サービス・旧版の型」。受信チェックを型アサーションで置き換えない。この棚卸しでNo.68を完了にはしない。

## 個人戦績・統計の正常応答（No.68、部分）

[Workerの生成元](../cloudflare-data/players/static-personal-scope.mjs)が返すのは
`revision`、`role`、`players`、`tournament-ids` の4項目。一般利用者の役割は
`null`、選手行は `management-id` と `player-name` の2項目だけ。
[正常応答の合成テスト](../apps/public-web/src/lib/test/personalScope.test.ts)は
[StaticPersonalScopeResponse](../apps/public-web/src/lib/personalScopeTypes.ts) と型を照合する。

[受信側](../apps/public-web/src/lib/personalScope.ts)は引き続き `unknown` から検証し、
公開版と対象を照合して、画面用の `visiblePlayers` と公開一覧順の `managedTournaments` に変換する。
合成テストの型照合は実際の応答検証を代替しない。
