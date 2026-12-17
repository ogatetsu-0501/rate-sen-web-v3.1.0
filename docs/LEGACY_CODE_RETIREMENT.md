# 旧方式・移行処理の整理（Issue #27）

## 判定の前提

Phase 1の品質改善ブランチから分岐した候補。稼働中のシステムや本番設定は変更しない。実配信版・端末の変更・公開データの退避は未照合のため、復旧・データ保全に関係する実装や公開APIを一律に削除しない。

## 依存を確認した対象

| 対象 | 現状 | 方針 |
| --- | --- | --- |
| workspaceのcloudflarePreviewPublisher.ts | 旧R2専用クライアント。既存のソース境界チェックで通常画面からの参照を禁止している。専用テストが存在する | src外のlegacyへ隔離。テストを保持し、通常画面からの参照禁止を維持 |
| cloudflarePublicationProtocol.ts | 新しいstaticPublicationClientが利用する共通通信検証 | 維持 |
| hostingPublisher.ts | useWorkspaceControllerから呼ばれる旧Hosting公開経路 | 未使用と断定しない。旧画面の運用終了と接続設定を確認してから整理 |
| useWorkspaceController.ts / WorkspaceShell.tsx | 明示した接続モードによる旧方式と現行方式の分岐 | 通常運用がStatic Assetsに固定されたことを確認後、旧経路の撤去へ進む |
| features/parallel-preview | 認証移行前の読取専用モード。誤設定時に編集を開始させない役割も持つ | フェイルクローズ要件を確認してから整理 |
| cloudflare-data/entry.mjs / worker.mjs / R2公開群 | 旧R2の入口。通常運用のstatic-entry.mjsからの参照を禁止するテストが存在する | 依存・運用CLI・復旧経路を確認して隔離候補とする |
| /api/preview/static-migration/verify | static-code-cli、static-backup-cli等の全静的JSON照合に使う | **維持必須**。名前が移行用でも撤去しない |
| official-bootstrap / official-resync / auth-activation / r2-retirement | 準備・移行・保守のAPIが現行static-workerに残る | 状態・復旧・CLI依存を個別確認して撤去/維持を判定 |
| static-code-cli / static-backup-cli / writer-secret-update | 現行のコード更新・全データ退避・認証Writer更新 | 維持 |
| Firebase Auth / Firestore下書き / 認証原本 | 現行システムの依存 | 維持 |

## 初回の変更

- 旧R2クライアントを `apps/workspace-web/legacy/cloudflarePreviewPublisher.ts` に移動。
- 対応テストも `legacy/test/` に移動。通常のVitest・型チェック対象に残す。
- `verify-source-boundaries.mjs` から旧クライアントの例外扱いを削除し、旧APIの再接続禁止を維持。
- dependency-cruiserに通常画面からlegacyへの禁止規則を追加。
- API名、型、公開処理、既存の動作、データ形式は変更しない。

実配信・旧経路の停止状況を確認する前に、Hosting公開経路・本番Workerルート・認証・復旧手順は削除しない。旧移行スクリプトは通常運用依存の確認後に別途隔離する。

## 静的解析で確定した不要コードの整理

Phase 1のCIで検出された未使用importを6ファイルのうち該当5ファイルから除去。GuestLeagueSheetの未使用propsは分割代入からのみ除去し、呼び出し側との型互換性は維持。大会作成用の内部関数updateCreateFormatは、既に人数と形式からリーグ数を自動決定しており、未使用だったリーグ数引数を削除して3呼び出し箇所を合わせた。編集用関数のリーグ数引数は使用中のため維持する。公開済みJSONはPrettier対象から除外。validatePlayerの外部公開引数と、Knipが検出したexportは使用箇所を確認してから別途整理する。

## 第2段階：現行照合と初回移行の分離

- `verifyConfirmedStaticAssets` を `static-asset-verification.mjs` へ抽出。実際の配信版・全静的JSON・排他予約の照合を維持し、内部関数名だけ現行用途に合わせる。
- 通常Worker、R2接続解除処理を新しい照合モジュールへ接続。外部APIパス、入力、応答、権限、検証処理は維持する。通常Workerの依存境界テストで初回移行実装への依存を禁止する。
- 認証切替済みフラグがtrueの環境では、初回登録のGET/POSTと再同期・認証有効化のPOSTを認証前に410で停止する。移行前の動作は維持。状態照合・receipt/reconcile・R2解除・通常更新は停止しない。これは再移行が不要な状態をコードで限定した防御であり、旧処理全体の削除は運用照合後に行う。
- validatePlayerの未使用選手一覧引数を削除。入力単体を検証する仕様は変更せず、共有ログインIDを双方の入力で許可するテストに更新。
- cloudflare-data/README.mdの旧直接deploy手順を現行のdry-run・署名付き更新・照合手順に置換。旧説明はGit履歴から参照できる。

## 旧Workerの入口の隔離

旧R2 Workerの実装と初回R2→Static Assets配信処理を `cloudflare-data/legacy/` に移動した。旧設定・CLI入口のパスは維持し、参照先だけ更新する。通常Workerからlegacyディレクトリを読み込まないよう境界テストを強化する。旧R2のストレージ・公開系モジュールには保守CLI等の依存が残るため、後続で参照先を確認して再編する。

Knipで検出され、ソース内で参照がないことを確認した `finalizedBundlesAscending` を削除。 `playerSyncKey` と `findTournamentDraft` は同一ファイル内の処理で利用しているため、実装を残してexportだけ除去する。

## 現行README・接続設定の整理

旧Firebase Hostingを現行として説明していたルートREADMEをCloudflareの運用候補・開発/検証・データ保全の手順へ更新。旧説明は履歴SHAへのリンクで保持する。 .env.exampleは現行共通、Cloudflare、旧互換キーに分類し、キー一覧と初期値が変わっていないことを確認。実環境の変数・Secret・設定値は変更しない。

## 旧R2の大会・マスター公開の隔離

旧R2のscoped-publication、scoped-tournament-publication、scoped-parts-publication、scoped-player-publication、scoped-notice-publication、tournament-proposals、master-publication-receiptをlegacyへ移動。旧Workerおよび既存のテストからの参照先だけ更新した。現行Static Assets版が使うtournament-commit-validation、tournament-proposal-validation、part-additions、notice-update、statistics-deltaは共通ロジックとして残す。API・データ形式・計算・公開権限を変えず、旧運用の回帰テストも維持する。

旧R2の公開予約、系統別ロック、公開系統ポリシー、デプロイ処理もlegacyに隔離。旧方式のロック・権限・回帰テストは維持。通常運用のDurable Objects・static-publication-runner・static-publication-statusは変更しない。

旧R2詳細対戦保存・移行処理をlegacyへ隔離。暗号化・復号・バリデーションは共通battle-analysis-codecを直接参照する。正式移行CLIの起動パスと既存のバックアップ読み取りは維持する。

Knipの指摘と各定義の参照を確認し、未参照のOPENING_LAYER_PATHS（派生配列）と不要なPSEUDO_EMAIL_DOMAIN再exportを削除、8件の同一ファイル内でのみ使用する定数・関数を非exportへ変更した。実装・値・テストの期待値は維持。旧詳細対戦処理の権限・エラー型は共通publication-errorsを直接参照するよう変更した。

旧R2移行のデータ変換とストレージ読み取りを分離。正式Firebase移行CLIと旧R2移行で共有するbuildStaticMigrationChangesはstatic-migration-changes.mjsに残し、R2の確定候補・ロック・原本を読むprepareR2StaticMigrationのみlegacyへ移動。レート・統計・暗号化・照合の処理本体は維持する。

旧R2保存基盤（publication-api/store/candidate-storage、rating-history、initial-staged-source、migrate-tournament-snapshots）6モジュールをlegacyへ移動。Cloudflare配下の162 mjsファイルを対象に移動前の相対参照を調査し、旧Worker・保守CLI・テストを更新した。レート履歴の純粋な検証関数はrating-history-validationを直接参照し、R2読み取りと分離。保守CLIの起動パスは変更しない。

## 直接デプロイの誤操作防止

旧npm deploy:hostingを実配備なしのエラー終了へ変更し、Workerの固定dry-runコマンドbuild:workerを追加。任意オプションの転送・既存出力への上書きを拒否し、Cloudflare資格情報を子プロセスへ渡さない。モックnpmで検証する。通常運用の署名付きplan/apply/verifyは変更しない。外部CLIの直接起動そのものはリポジトリから制限できないため、実配備権限の分離は別途運用確認する。

Cloudflare専用CIに固定dry-runで実バンドルを生成する工程を追加。CIには本番資格情報を渡さず、コード更新APIや実配備は実行しない。

## 管理画面の新旧接続・Hosting公開分離

管理画面の接続判定を `lib/workspaceConnection.ts` へ集約し、旧Hosting・閲覧専用・Static Assets編集の3モードを明示。従来の正常な設定値の挙動は維持し、空白だけのAPI設定は閲覧専用にして誤った旧Hosting編集開始を防ぐ。旧Hosting公開の共通工程をfeatures/legacy-hostingに抽出、OAuth・公開処理は旧経路でだけ動的にロード。現行接続が設定されている場合には旧Hosting書き込み・OAuthを拒否する。互換モード自体は実配信照合まで残す。

アプリ入口で読んだ編集用の接続情報を、シェルと編集コントローラーで使い回す。入口・画面・コントローラーで別々に読んでいた設定は1回に集約し、閲覧専用モードを編集側の型から分ける。旧Hostingの公開直前ガードと閲覧専用のデータ読み取りは維持する。空白のAPI接続先・認証切替前は従来どおり閲覧専用で、接続先が未設定なら旧Hosting互換とする。

選手・パーツ・お知らせの一時保存の一覧／復元は、機能ごとの名前と保存先を一つの表示関数にまとめた。現行の編集モードだけに表示し、旧Hostingの画面は従来どおり。閲覧専用ではアプリ入口で編集コントローラーを起動しない。合成の画面テストで3種類の保存先、取消・確認後の復元、タブ切替、処理中の無効化と、旧版・閲覧専用で表示されないことを確認した。接続設定・権限・通信・旧経路は変更しない。

## 初回移行専用のローカル処理

正式移行CLIが旧R2へのステージ保存CLIから検証関数を読み込んでいたため、共通の検証・選手マスター突合・復号処理をmigration/verify-initial-migration.mjsへ抽出。初回変換、公開元照合、旧レート履歴変換をmigration/へ移動。旧R2へのステージ保存だけlegacy/へ移動。CLIの起動パスと引数、原本照合条件、暗号化、エラーを維持し、通常Workerからmigration/への依存も禁止する。初回移行用の名称でも現行バックアップやコード更新で使用するinitial-migration-authは維持する。

## 旧公開・統計画面の整理

WorkspaceShellでは旧Hostingモードに限り独立公開画面と手動統計画面を表示していることを確認。旧公開画面内の到達不能なCloudflare公開分岐を削除し、HostingPublishViewとStatisticsAdminViewをlegacy-hostingへ集約。旧公開画面でしか参照していない汎用再試行ハンドラーを削除し、現行の大会固定申請再試行・マスター再試行・状態照合は維持する。旧画面のテストを実際の旧モードでの操作・現行モードでの非表示検証へ変更する。現行の大会保存・公開・復旧ガードはWorkspaceShellの既存テストで維持する。

静的解析の候補から、旧権限判定の薄い未参照ラッパー2件、旧下書きコレクション参照生成関数1件を削除。実際に使用する認可・固定ドキュメント参照は維持する。内部利用関数4件を非export化し、旧クライアントの不要な再export2件を削除。Knip結果はCIログにも全件残す。

認証原本の初回移行計画・適用・完了/復元ロジックをmigration/へ移動。CLI起動パスと確認文字列、暗号化バックアップ、復元手順は維持する。現行認証Writer、認証レコード検証、署名付き認証設定変更、汎用暗号化バックアップは残す。

Knipで未使用と判定された旧ブラウザ直書きのcommitPlayerMasterDraftと専用引数型を削除。現行controllerはpublishStaticMasterでWorkerへ確定要求を送り、Worker側でpublishStaticPlayerを実行することを確認。旧Hosting互換のapplyPlayersToFirebase、既存の検証・認証・下書き・復旧処理は維持する。

## 一回限りの移行CLIの配置

- 初回退避・検証（`bootstrap-worker`、`initial-staged-backup`）、移行（`initial-migration`、`official-static-migration`、`static-migration`）、初回登録（`official-bootstrap`）、選手認証移行（`player-auth-migration` の計画・適用・完了）、旧R2の切離し（`static-r2-retirement`）は、実装を `cloudflare-data/migration/` に置く。
- 従来の `cloudflare-data/*-cli.mjs` のパスと公開関数は維持する。入口をテストから読み込んでも移行処理は実行されない。
- 通常運用・復旧でも使うコード更新、バックアップ、再同期、Writer再発行、認証有効化・復旧や切替前の読み取り確認は維持する。ファイル移動は旧エンドポイントの停止や本番の作業完了を意味しない。

## 予選の未使用ヘルパー

候補コミットの全追跡ファイルを検索し、`preliminaryMatchCountForLeagueSize` は定義以外に参照がないことを確認して削除した。現行の試合日程は `packages/tournament-core/src/schedule.ts` がリーグ人数別設定を優先し、なければ旧単一設定へ戻る。人数別設定を作る `preliminaryLeagueSizeKey`、日程の挙動、公開データ形式は維持する。

自動大会構成の2関数・2型は同じファイル内でしか使わないため、実装は残して `export` だけ外した。呼び出し側が使う `automaticTournamentPlan` と参加上限は維持する。

予選の選手重複判定は日程の内部に残し、未使用の再公開だけを外した。匿名名の接頭辞とレートの初期偏差・ボラティリティの本体および型宣言は維持し、未使用の TypeScript 定数入口からの再公開を整理した。

`audit:unused` は TypeScript の未使用ローカル・引数・import を見つける。Knip の export 候補はこれと別で、CLI・Worker の入口や宣言ファイルへの指摘を含むため、参照と運用の確認なしに削除しない。

## 候補コードで止まる経路と、撤去前に残る確認（No.01/02/03/98）

| 対象 | 下書き候補 `7f99937` で確認した挙動 | 本番で撤去と判断する前の確認 |
| --- | --- | --- |
| No.01 旧Hostingの公開 | API接続先が未設定なら互換モードを維持する。接続先が空白のみ、または認証切替前は閲覧専用。現行モードでは独立したHosting公開画面と公開クライアントを使わない。 | 配信中の管理画面が現行のAPI接続・認証モードを使い、旧公開に依存する運用手順がないこと。Firebase AuthやFirestore下書きは旧Hosting公開とは別。 |
| No.02 旧R2公開 | 通常のStatic Workerは旧公開・旧移行経路に410を返す。旧入口・隔離した実装・復旧用コードは残っている。 | 稼働中Workerのコード・バインディングと退避／復旧手順の照合。410のテストは、実配信やR2上の原本削除の証明ではない。 |
| No.03/98 移行専用API | 旧レート形式移行はGET/POSTとも410。初回登録、および再同期・認証有効化の適用POSTは認証切替済みの場合に410。 | 稼働版と切替状態の照合。候補の410だけでは実配信の停止確認やルート実装の完全撤去を完了としない。 |

配信照合、再同期のreceipt/reconcile、認証の状態取得、R2解除、通常コード更新・Writer更新は保持。名前に「移行」があっても、稼働中の照合・復旧に使うものは削除候補に含めない。

通信しない合成テストで確認: `static-worker`、`static-r2-retirement`、`migration-cli-entries` のNode 10件と、接続モード・旧Hosting公開・管理画面のVitest 16件が通過。実API・実データ・配備・設定には触れていない。4項目の完了判定は運用照合まで保留。


### 現候補での再検証（2026-12-11 JST）

Draft #38 の `2346c89` から、旧R2・移行CLI・静的Worker・本番ベースラインの合成Nodeテスト15件と、旧Hosting・接続判定・管理画面の合成Vitest 29件を再実行し、すべて通過した。上の表は現候補の検証に使えるが、No.01/02/03/98の本番停止は未確認のため完了にしない。

- 旧Hosting：実配信された管理画面が現行接続を使っているかを配備履歴・設定・既存の運用記録で照合する。Firebase Authと下書きは別扱い。
- 旧R2および移行専用API：アクティブなWorker版と切替状態に加え、退避・復旧手順を照合する。停止確認のために本番の書き込みAPIを呼ばない。
- 詳細対戦の公開ワークフローは候補の定義では定期実行に条件があり、削除ワークフローは手動のみ。定義が存在することは、実運用で有効・無効のどちらの証拠にもならない。旧R2大会公開とは別に扱う。

配備元の確認方法は[本番運用ブランチの照合](PRODUCTION_BRANCH_HANDOFF.md#github上の再照合2026-12-11-jst)を参照。候補ソースと実配信の対応が取れるまでは、旧入口・退避データ・権限を変更しない。

## 未使用exportの再監査（2026-12-13 JST・No.07）

Draft #38 `b38ae82` の追跡822ファイルをGitHub treeのパス・モード・blobと照合した。Knipは未使用ファイル0件、export候補56件、型候補10件。候補は外部から参照されていない可能性を示すもので、コードや本番運用が不要とは限らない。

詳細対戦の索引検証、候補ストレージのグループ化、再同期の比較値検証、R2バインディング名と判定の計5件は、追跡ファイル中の実参照が定義と同じモジュール内に限られる。実装は残し、exportだけを外す。変更前後とも、合成の詳細対戦・候補ストレージ・再同期・静的デプロイ組み立ての35テストで検証した。

Cloudflare設定から読まれるWorker/Durable Objectの入口はJSからの参照だけでは使用を判断できないため維持する。CLIと旧互換層の公開入口、対応する `.mjs` がある型宣言、共通パッケージの型も今回の削除対象にしない。残り候補の判定、本番配備、旧経路停止、原本変更は行っていない。

## 通常のレート計算が使う接続モード（No.05の部分確認）

レート計算も、管理画面の `readWorkspaceConnection()` と同じ判定を使う。
接続先が未設定・空文字なら旧Hosting、設定されたものの空白だけ・認証未切替なら
静的な閲覧専用、設定と認証が揃えば静的な編集可能。後者2つは、確定大会に
計算履歴がない場合、旧方式へ戻って計算しない。確定大会がない場合だけ静的方式の
新しい空履歴を用意できる。既存の保存履歴を優先する規則、実際の接続・認証・本番設定は変更しない。

## 接続設定を再分散させない検査

- 管理画面で接続用の2設定を直接読むのは `lib/workspaceConnection.ts` のみ。接続先・認証設定から3モードを決める入口を一つに保つ。
- 判定の利用先は画面入口、旧Hosting画面と公開直前の再確認、閲覧専用プレビューの接続先、レート計算方式。旧Hostingの再確認は異なる操作境界のため残し、現行方式に設定されたときの拒否を省かない。
- `npm run verify:source` はテスト・型宣言を除く管理画面で、上のファイル以外から両設定キーを直接読むと失敗。ドット・ブラケット・分割代入の合成例を確認する。動的キーを含む全経路を証明する検査ではなく、実配備・認証・旧環境の停止条件は未照合。

## 本番の配備元を再照合（2026-12-16 JST）

- Cloudflare Pages の公開・管理画面は本番ブランチ `feat/cloudflare-data-worker-preview` の `42d9bad` を配信中。管理画面は現行の静的データ用 Worker へ接続する設定で、先行配備では管理データ9件の読み取り検証が通っている。これは現在の管理画面が旧Hosting公開に依存しない証拠であり、旧サイトの利用停止や外部リンク不存在の証明ではない。
- この配備は画面コードだけ。Workerコード・バインディング・Firebase Hosting・R2・原本は切り替えていない。No.02/03/98 は稼働Workerの版と、廃止するAPIごとの利用者・復旧依存を別に照合する。確認目的で本番の書き込みAPIは呼ばない。
- 次の切り分けでは、旧Hosting画面の入口・公開JSON配信・認証とFirestore下書きを別々に扱う。旧R2 Workerでは通常公開の入口と読み取り専用の退避／復旧手順を分ける。No.04/08 はプレビュー・本番の接続先と実際の使用キーを棚卸しし、旧用と判定できたものだけ環境ごとに切り離す。

### 配布済みQRの旧URLは維持する

配布済みのQRコードは旧URLを印字したまま利用されるため、入口のURLと現行サイトへのリダイレクトを撤去しない。旧データへの書き込み処理、公開API、旧URLからの転送は別の対象として扱う。旧公開処理を切り離す際には、QRが指すURLから現行サイトへ到達できることを変更前後に読み取り専用で確認する。リダイレクト先や転送ルールも、確認なしに変更しない。

2026-12-16 JST: 既知の公開旧URL `https://beyrate-prod.web.app/` は HTTP 302 で `https://beyrate.pages.dev/` に転送された。個々の印刷済みQRのURLや深いパス・クエリは、このトップページ確認の対象外。

### 本番データWorkerの無認証GET照合（2026-12-16 JST）

公開・管理画面の本番Pagesとは別に、現在のデータWorker稼働版 `2c279f8b` がトラフィックの100%を処理していることを配備履歴で確認した。API経由の公開として記録され、対応するGitのコミットは履歴から判定できない。

- 旧レート形式移行のGETは410。今回確認したのは読み取り口が利用できないことまで。
- 旧初回登録のGETは401。匿名アクセス拒否の確認であり、認証後も廃止されている証拠ではない。POSTは送らず、再同期・認証有効化・R2移行の書き込み口の停止は未判定。
- No.98の完了には公開計画・稼働版のソース対応と操作ごとの停止条件を照合する。既存QRの転送、稼働中の確認・復旧処理・設定は変更していない。

### 旧大会R2の切り離し前に、稼働Workerの中身を照合する（No.02・2026-12-17 JST）

Pages本番のソース `42d9bad` と Draft #38 の `32c65e0` を比較した。**下記2つの構成はどちらも同じWorker名を指定する。** 管理画面に表示されるサービス名だけで、どちらが実配信されているかは判定できない。また、Pagesの配信SHAはWorkerの配信SHAではない。

| 追跡設定 | Worker入口 | 大会R2 | 詳細対戦R2 |
| --- | --- | --- | --- |
| `cloudflare-data/wrangler.static.jsonc` | `static-entry.mjs` | 設定なし | 設定なし |
| `cloudflare-data/wrangler.jsonc` | `entry.mjs`（旧互換） | `TOURNAMENT_R2` | `BATTLE_ANALYSIS_R2` |

- 切り離しの前に、**同じ稼働バージョン**について配備計画・バンドルの照合結果とバインディングの有無を読み取り専用で確認する。記録するのは版と有無のみ。証拠がそろわなければ未確認のままにする。比較のための再配備や本番の書き込み呼び出しは行わない。
- 旧大会R2の通常公開だけを判定対象にし、退避・配信照合・復旧処理や原本の削除は別判断とする。詳細対戦のR2同期・削除ワークフローが手動無効でも、この大会R2の切り離しを証明しない。

### 移行APIを撤去候補と現行の照合・復旧に分ける（No.03・2026-12-17 JST）

名前に `migration` や `resync` が入っていても、まとめて削除しない。Draft #38 `440092e` の通常Workerの入口・管理ルートと運用CLIを照合した分類は次のとおり。これはソースの分類であり、稼働版の停止確認ではない。

| 操作（共通のAPI接頭辞より後ろ） | 認証切替後の候補コード | 撤去判断 |
| --- | --- | --- |
| `/static/rating-schema` | 旧形式移行は入口で終了 | 既存クライアントへの終了応答を維持。フラグに依存して再開しない。 |
| `/static-migration/official-bootstrap` の初回登録、`/static/official-resync` と `/static/auth-activation` の適用POST | 認証切替後は入口で終了。切替前の準備用経路とは条件が異なる。 | 旧移行用の候補。稼働版の切替状態と、初回セットアップ用途を保有する環境を確認するまで実装は削除しない。 |
| `POST /static-migration/verify` | 認証・運用権限を確認して配信を照合 | **維持**。コード更新の検証と静的JSONバックアップの両CLIが参照する。名前だけを理由に撤去しない。 |
| 再同期・コード更新の `receipt` と `reconcile`、コード更新の基準取得、認証状態のGET | 既存の認証・権限の境界を維持 | **維持**。応答が不明な操作を再送する代わりに結果を照合する。 |
| R2切り離しの照会と適用、Writer更新 | 通常の初回移行とは別の運用処理 | **維持**。切り離し実行や原本削除を許可するものではない。 |

次に必要な証拠は、稼働バージョンに対応する配備記録、認証切替状態、および初回セットアップがまだ必要な環境の有無。既存の読み取り記録で照合し、確認のために本番の適用操作を送らない。
