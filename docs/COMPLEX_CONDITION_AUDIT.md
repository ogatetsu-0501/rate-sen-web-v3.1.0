# 複雑な if 条件の監査（No.51）

## 範囲と再確認方法

基準は Draft #38 の `445b7ca`。TypeScriptの構文木を使い、`apps/public-web/src`、`apps/workspace-web/src`、`packages`、`cloudflare-data`、`scripts` の実装503ファイルを確認。テスト、定義、フィクスチャ、依存、生成物を除外する。各 `IfStatement.expression` の括弧を外し、直下の論理積・論理和（`&&`・`||`）の左右を再帰的に合計する。他の式は各1項と数え、否定の内側やコールバックの条件は親の項数に含めない。

4項以上の82箇所をすべて分類した。異なる責務が混在する7箇所を分離し、単一の形式・整合性検査や、短絡評価と型の絞り込みに必要な75箇所は維持する。表の行番号は変更前。以前の監査とは調査母数が違うため、件数を直接比較しない。

| 範囲 | 実装ファイル | 分離前 | 分離 | 維持 |
| --- | ---: | ---: | ---: | ---: |
| 公開 | 114 | 4 | 2 | 2 |
| 管理 | 180 | 10 | 2 | 8 |
| 共通 | 67 | 0 | 0 | 0 |
| Worker・CLI | 122 | 61 | 3 | 58 |
| スクリプト | 20 | 7 | 0 | 7 |

## 公開

パスは `apps/public-web/src` からの相対。

| ファイル:行 | 項 | 判断 | 理由 |
| --- | ---: | --- | --- |
| `components/horizontalTabs.ts:5` | 4 | 維持 | 修飾キー付き操作をブラウザに委ねる単一判定。 |
| `lib/personalScope.ts:31` | 6 | 維持 | 公開版の応答を絞る単一の形式ガード。順序が型の絞り込みを保証。 |
| `lib/personalScope.ts:38` | 4 | 分離 | 応答内の選手・大会ID重複と、公開一覧との照合を分ける。 |
| `lib/personalScope.ts:49` | 7 | 分離 | 接続先の形式と公開版の確認を分ける。認証準備前の停止を維持。 |

## 管理

パスは `apps/workspace-web/src` からの相対。

| ファイル:行 | 項 | 判断 | 理由 |
| --- | ---: | --- | --- |
| `app/useWorkspaceController.ts:202` | 4 | 維持 | 静的モードで別下書きを占有中かの単一ガード。権限判定は別のif。 |
| `app/workspacePublicationReads.ts:42` | 4 | 分離 | 接続・管理者本人の一致と、選手公開版の有無を分ける。認証準備前の短絡を維持。 |
| `features/admin-users/adminAuthPlayers.ts:25` | 5 | 維持 | ログインIDとUIDの双方向対応が保たれるかの単一不変条件。 |
| `features/players/playerAuthClient.ts:55` | 5 | 維持 | 対象・版・nullable認証原本を絞る共通受信形。 |
| `features/players/playerAuthClient.ts:64` | 4 | 維持 | 先に分岐した更新専用の確定応答と申請内容の照合。 |
| `features/publish/cloudflarePublicationProtocol.ts:33` | 5 | 維持 | 版と状態は命名済み。残りを合わせた公開状態の単一形式。 |
| `features/publish/cloudflarePublicationProtocol.ts:82` | 4 | 維持 | 履歴v1配列の要素検査より先の単一型ガード。 |
| `features/publish/staticPublicationClient.ts:58` | 6 | 分離 | 確定予定版の形式・照合と、公開済み状態・大会固有の一覧版照合を分ける。 |
| `lib/publishedWorkspace.ts:344` | 4 | 維持 | 大会一覧v2と事前版の整合性を、キー読込前に確認。 |
| `lib/workspaceStore.ts:45` | 4 | 維持 | 任意の保存済み履歴v1の形状確認。 |

## Worker・CLI

パスは `cloudflare-data` からの相対。

| ファイル:行 | 項 | 判断 | 理由 |
| --- | ---: | --- | --- |
| `cutover-preflight-cli.mjs:50` | 5 | 保持 | 任意カタログがある時だけ版・manifestの形を確認 |
| `official-resync-cli.mjs:49` | 4 | 保持 | 検証時刻の有限性・許容期間を同じ時間窓で判定 |
| `official-resync-cli.mjs:88` | 5 | 保持 | 再同期計画一件の形式。存在確認後に各項目を読む |
| `official-resync-cli.mjs:96` | 5 | 保持 | 再同期受領書と計画の同一性を照合 |
| `official-resync-cli.mjs:137` | 5 | 保持 | 再照合前後の状態と検証結果が同じ基準か確認 |
| `player-auth-writer-provision-cli.mjs:48` | 4 | 保持 | 初回作成の前提を一括確認。既存の照合順を維持 |
| `static-auth-activation-cli.mjs:24` | 4 | 保持 | 検証結果一件の形。状態を先に確認 |
| `static-auth-activation-cli.mjs:32` | 7 | 保持 | 切替待機中の期待状態と実際の各版・モードの一致 |
| `static-auth-activation-cli.mjs:40` | 6 | 保持 | 有効化計画の形式。版を先に確認 |
| `static-auth-activation-cli.mjs:49` | 4 | 保持 | 切替前に待機状態の内部整合を照合 |
| `static-auth-activation-cli.mjs:61` | 6 | 保持 | 適用直前の計画と現在状態の一致を再確認 |
| `static-code-cli.mjs:127` | 4 | 保持 | 受領書と基準版の対応。形式を先に確認 |
| `static-code-cli.mjs:130` | 5 | 保持 | 検証済み受領書の照合。件数の整数判定を先に保持 |
| `static-code-cli.mjs:158` | 4 | 保持 | CLIモードごとの必須引数。hasBundleで条件を命名済み |
| `static-writer-secret-cli.mjs:34` | 7 | 保持 | 設定計画の形式。文字列型の確認を先に維持 |
| `auth/player-auth-transaction.mjs:49` | 5 | 保持 | 原本一件の形式。値の存在確認後にキーを調べる |
| `auth/player-auth-transaction.mjs:67` | 5 | 保持 | 管理者情報の整合。項目の存在確認を先に維持 |
| `auth/player-auth-transaction.mjs:79` | 5 | 保持 | 識別子二つの同型の書式検査 |
| `auth/player-auth-transaction.mjs:124` | 4 | 保持 | 接続引数の形式。文字列・空値を区別 |
| `legacy/migrate-tournament-snapshots.mjs:76` | 5 | 保持 | 移行済みで再作成不要な条件。変更・不足は命名済み |
| `legacy/publication-candidate-storage.mjs:78` | 4 | 保持 | 参照辞書のキー集合が対象と一致するか。形を先に確認 |
| `legacy/publication-deployment.mjs:90` | 4 | 保持 | 切替状況不明の扱い。チェックポイント等は命名済み |
| `legacy/publication-domain-locks.mjs:8` | 7 | 保持 | ロック取得引数の契約。配列判定後に走査 |
| `legacy/scoped-player-publication.mjs:138` | 4 | 保持 | 現行値と履歴の各同型レート記録を検査。配列確認後に走査 |
| `legacy/static-battle-migration.mjs:90` | 4 | 保持 | アーカイブ形式。版と存在を先に判定 |
| `legacy/static-battle-migration.mjs:124` | 4 | 保持 | 移行対象の一意なファイル名を検査 |
| `legacy/tournament-proposals.mjs:20` | 4 | 保持 | 提案の適用基準版。整数確認後に範囲比較 |
| `legacy/tournament-proposals.mjs:58` | 4 | 保持 | 再照合の適用基準版。同じ判定順を維持 |
| `masters/part-additions.mjs:55` | 4 | 保持 | 採番可能範囲。現在値と次値を個別に整数確認 |
| `masters/static-master-publication.mjs:109` | 4 | 保持 | 新規追加専用の条件。既存更新では後段を評価しない |
| `masters/static-master-publication.mjs:129` | 4 | 保持 | 現行値と履歴の同型レート記録。配列判定後に走査 |
| `migration/bootstrap-worker-assets.mjs:88` | 5 | 保持 | 初期対応可能な構成か。bindings・modulesの配列確認を先行 |
| `migration/bootstrap-worker-command.mjs:14` | 4 | 保持 | 相対パスの包含判定。OS依存の区切りを維持 |
| `migration/initial-migration-command.mjs:35` | 4 | 保持 | CLI引数のモード判定。各区分を命名済み |
| `migration/initial-staged-backup-command.mjs:75` | 4 | 保持 | 退避先の包含判定。同一・親相対・絶対の区別を維持 |
| `migration/official-bootstrap-command.mjs:58` | 4 | 保持 | 初回検証結果と報告の同一性 |
| `migration/official-static-migration-command.mjs:109` | 4 | 保持 | 移行先の包含判定。同一・親相対・絶対の区別を維持 |
| `migration/player-auth-migration-finish.mjs:68` | 4 | 保持 | 復旧前の原本一致。比較処理を不要時に実行しない |
| `migration/player-auth-migration.mjs:120` | 4 | 保持 | 移行利用者の対応。存在と有効化条件を先に確認 |
| `operations/official-resync-package.mjs:41` | 4 | 保持 | 必須JSON集合の形。存在・オブジェクト確認後に走査 |
| `operations/official-resync-package.mjs:45` | 6 | 分離 | 大会索引の版・対象・配列と詳細対戦索引の版・配列を分ける |
| `operations/official-resync-package.mjs:55` | 6 | 保持 | 大会索引一行のID・月とパスの対応 |
| `operations/official-resync-package.mjs:67` | 7 | 保持 | 対戦索引一行のIDとパスの一意な対応 |
| `operations/static-r2-retirement.mjs:46` | 4 | 保持 | 旧構成の確認結果と期待基準の一致 |
| `players/static-player-master.mjs:175` | 4 | 保持 | 選手データの配列形。確認後に要素を検査 |
| `players/static-player-master.mjs:234` | 4 | 保持 | 原本の版・行形式・一意性。検証後にID集合を生成 |
| `publication/static-asset-verification.mjs:15` | 4 | 保持 | 確認開始時の版一致と変更中でないことを一括照合 |
| `publication/static-asset-verification.mjs:22` | 4 | 保持 | 確認終了時の一致。末尾の非同期照会の先行実行を禁止 |
| `publication/static-publication-coordinator.mjs:184` | 4 | 保持 | 予約の操作可否を現在状態で照合 |
| `routes/admin-routes.mjs:18` | 4 | 保持 | 版文字列の十進表現と正整数性を一括確認 |
| `routes/admin-routes.mjs:69` | 4 | 保持 | 既に命名した更新対象とHTTPメソッドの組 |
| `routes/admin-routes.mjs:91` | 5 | 保持 | 既に命名した参照対象とHTTPメソッドの組 |
| `routes/public-routes.mjs:41` | 4 | 保持 | 版文字列の十進表現と正整数性を一括確認 |
| `storage/static-assets-deployment.mjs:60` | 4 | 保持 | 配備条件を個別に命名した後の総合判定 |
| `storage/static-assets-deployment.mjs:161` | 5 | 保持 | コード文字列の形式。型・長さを先に検査 |
| `storage/static-data-catalog.mjs:86` | 7 | 分離 | 版遷移と変更辞書・削除一覧の形式を分ける |
| `storage/static-data-catalog.mjs:95` | 4 | 保持 | 削除対象一件の妥当性と差分との非重複 |
| `tournaments/snapshot-catalog.mjs:24` | 9 | 分離 | 入力有無・版、対象大会の同一性、名称・確定時刻の型を分ける |
| `tournaments/snapshot-catalog.mjs:44` | 4 | 保持 | 既に切り出した基本検証後に対象大会の値と照合 |
| `tournaments/validate.mjs:31` | 5 | 保持 | 大会形式の条件を命名済み。方式固有の短絡を維持 |
| `tournaments/validate.mjs:48` | 6 | 保持 | 大会各属性の可否を命名済み |

## スクリプト

パスは `scripts` からの相対。

| ファイル:行 | 項 | 判断 | 理由 |
| --- | ---: | --- | --- |
| `audit-legacy-season.mjs:155` | 4 | 維持 | 必須引数3件と総引数数の照合。 |
| `audit-local-names.mjs:56` | 4 | 維持 | JSXコンポーネント名の分類。 |
| `audit-local-names.mjs:70` | 4 | 維持 | 関数系ASTノードの型と名前の有無。 |
| `audit-public-static-data.mjs:194` | 4 | 維持 | オプション1組の構文・重複チェック。 |
| `audit-source-layout.mjs:63` | 4 | 維持 | 同一アプリ内の異なる機能間の依存判定。 |
| `build-source-zip.mjs:27` | 6 | 維持 | 配布対象パスの許可判定。パス構造・除外・サンプル例外を現行順で短絡。 |
| `find-dom-existence-assertions.mjs:39` | 4 | 維持 | DOM単一要素クエリのAST型ガード。 |

## 挙動の確認

- 公開：応答・公開大会一覧の重複3条件、接続元・公開版の不備2条件。失敗時のエラーと、認証情報の取得や通信を始めない条件を維持。
- 管理：公開版の未指定／0、大会一覧の公開版の欠落／不一致。選手を取得しない条件、確定応答を拒否する条件、マスター公開の扱いを維持。
- Worker・CLI：集計入力の版・大会照合、再同期の大会／対戦索引、カタログ更新の初回／連番・不正な差分と複数の不成立を合成で確認。先に失敗すべき検査とエラー文を維持。
- 検証には合成データのみを使う。実認証、本番・公式データへの接続や書き込みは含まない。
