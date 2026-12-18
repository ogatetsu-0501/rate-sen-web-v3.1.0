# BEYRate Cloudflare切替手順（実行前レビュー用）

> **移行時の履歴・初回導入用手順です。** 現行運用のコード更新には [Data Workerの通常運用手順](../cloudflare-data/README.md) と [品質・データ保全基準](PRODUCT_QUALITY_BASELINE.md) を使用してください。障害の切り分けは [障害時の確認](WORKER_RECOVERY.md) から始めます。以下の初回配備・旧経路停止・認証移行を再実行しないこと。再実行が必要な障害時は確定状態を照合して別途承認を得ます。

## 最新方針：正式Firebase版から直接移行

大会用R2に存在する revision 1 / staged は過去の試験候補であり、正本ではない。以下の旧R2初回配備・移行手順は今回使用しない。正式Firebase Hostingの公開済み月別JSON・レート/統計とFirestore選手原本を使い、ローカルでStatic Assets revision 1を生成する。詳細対戦だけはFirestoreと旧R2アーカイブを照合する。R2大会候補は変更・削除しない。

```powershell
node cloudflare-data/official-static-migration-cli.mjs download <new-public-dir>
node cloudflare-data/official-static-migration-cli.mjs prepare <public-dir> <history-json> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <new-output-dir>
```

prepareは既存の検証済みレート履歴（通常のrating-replay-history形式）と最新の正式版を照合し、古い履歴や新規大会の欠落を拒否する。自動再計算はしない。一般鍵はFirestoreのprivate-configから読み取る。管理鍵は別ファイル。詳細対戦R2の読み取りにCLOUDFLARE_ACCOUNT_ID/CLOUDFLARE_API_TOKENが必要。正式版原本取得・前後照合・復号照合後、Git外の新規フォルダにassetsとreport.jsonを作成する。資格情報や平文管理原本は配信用assetsに書かない。配備直前の正式データ再照合と、初回DO登録の前提確認が必要。初回登録は固定カタログダイジェスト（STATIC_BOOTSTRAP_CATALOG_DIGEST）と旧経路停止（STATIC_MIGRATION_FREEZE=true）を持つWorkerに限る。通常運用入口は旧R2更新APIを持たないため、初回配備はwrangler.static.jsoncと生成済みassetsで行う。配備前には全旧更新経路停止・秘密設定・実配信の保全を個別確認する。

```powershell
npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.static.jsonc --assets <output-dir>/assets --var STATIC_BOOTSTRAP_CATALOG_DIGEST:<catalog-digest> --dry-run
```

上記はビルド検証のみ。実配備は別途承認し、既存設定やSecretの保持と最新データの再照合を行う。配備後はスーパー管理者の認証情報を標準入力で渡し、独立署名鍵（STATIC_CODE_UPDATE_KEY）で初回登録する。

```powershell
node cloudflare-data/official-bootstrap-cli.mjs plan <output-dir>/report.json <new-plan-json>
node cloudflare-data/official-bootstrap-cli.mjs apply <output-dir>/report.json <plan-json> <code-update-key-file> REGISTER_VERIFIED_OFFICIAL_ASSETS
node cloudflare-data/official-bootstrap-cli.mjs verify <output-dir>/report.json
```

初回登録は実配信版・全ハッシュ・管理鍵の復号と一致する場合に限り、DOの未登録状態を一度だけ確定する。登録に失敗した場合は再送せずverifyで照合する。旧R2経由手順は履歴として保持するが今回実行禁止。


対象: PR #24 / feat/cloudflare-data-worker-preview。
正式Firebaseを運用したままCloudflareを先行配備・初回登録する場合、STATIC_PLAYER_AUTH_ENABLEDを未設定のまま維持する。新Workerの通常更新・公開予約は拒否され、旧Firebaseの書込みは継続する。プレビューは閲覧・管理者読取り・署名付き配備準備に限定し、共有Firestoreへ直接書く旧新画面の更新試験は行わない。正式切替時に旧経路を停止し、最新原本と公開リビジョンを再照合してから認証移行・有効化へ進む。既にDO登録済みなら直接deployを繰り返さず、差分があれば調整・検証する。

現在はコードとモックテスト段階。**下記の書込み操作は、ユーザーが実環境切替を承認し、各段階の停止条件を満たしてから実行する。**
旧Firebase Hosting版と同一Firebaseプロジェクト（beyrate-prod）を使用するため、認証原本の置換を独立したテスト環境として実行しないこと。

## 0. 準備・凍結

- PRの最新HEADで全CI成功を確認。ローカルで npm ci / npm run build / npm test / npm run test:rules / node --test cloudflare-data/test/*.test.mjs を確認。
- 現行公開サイト、管理画面、R2の大会・詳細対戦、Firebaseのplayers/accounts/control-users/private-config、Auth紐付け、未確定下書きのバックアップ・照合を行う。管理用鍵・一般鍵・署名鍵・資格情報退避鍵・移行バックアップ鍵は別管理。Git作業ツリー外のアクセス制限されたローカル領域を使用する。
- 大会・選手・パーツ・お知らせ・詳細対戦の全旧新書込み、初回パスワード設定、Auth/IAM直接操作、ダッシュボード配信を停止する。旧画面が一般利用者からアクセス可能なままなら、停止は保証されない。メンテナンス導線・旧クライアントの無効化を先に確認。
- 旧詳細対戦の publish-battle-analysis と cleanup-battle-analysis は廃止済み。過去の版から再作成・再実行しない。
- 未確定下書き/予約/配信結果不明がある場合は先に照合する。旧配信が最新の旧R2確定原本と一致しなければ停止。
- CLIはNode 22以上。Firebase Admin SDKはリポジトリ外の管理用ディレクトリにインストール。Cloudflare認証トークン・Firebaseサービスアカウントはローカル管理に限定。
- スーパー管理者の資格情報を要求するCLIは標準入力に JSON の login-id/password を受け取る。引数、シェル履歴、リポジトリ、ログに平文を書かない。FIREBASE_WEB_API_KEY と必要なときだけ STATIC_CODE_UPDATE_KEY を安全に設定する。HTTP本文を記録するログやプロキシは無効化する。

### 読み取り専用の初回点検

`node cloudflare-data/cutover-preflight-cli.mjs` を実行する（CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN はローカル環境変数）。Cloudflareの固定プレビューWorkerバージョン、R2確定レコード、公開大会一覧・カタログをGETだけで確認する。Secret値・UID・原本は表示しない。status=blockedや終了コード2では書込み工程に進まない。legacy-status=stagedなら未配信候補の確認・旧公開の安全な確定方法を別途検討する。DO導入済みの場合は初回deployを繰り返さない。status=inspectedは点検成功であり、移行許可ではない（DO実状態、Rules、Firestore、Auth、旧書込み停止、全JSONハッシュは別途確認）。Secretの存在は値や権限を証明しない。APIがバインディングの値を返さない場合はフラグを未確認として扱う。

## 未配信の初回staged候補からの例外経路

revision=1、published-revision=0、status=staged、配信チェックポイント・既存公開候補・有効ロックなしの場合だけ利用可能。旧公開APIの配信は行わず、initial-staged-backup-cli.mjs inspect で件数確認、backup <new-encrypted-backup> <backup-key-file> で参照先全原本を暗号化退避する。鍵は32バイト乱数のBase64、Git外で別保管。旧正式Firebaseデータが追加更新されていないことを別途照合する。初回DO配備には STATIC_MIGRATION_FREEZE=true と STATIC_MIGRATION_ALLOW_INITIAL_STAGED=true を明示し、既存配信assetsを保全する。公開済み旧R2データの退避手順とは異なるため、実配備コマンドは現況確認後に個別に決定する。通常の移行CLIを使用すると候補revision 1からStatic Assets revision 2へ移行する。フラグ未設定時、過去に配信された候補、再配信待ち・予約中の候補は拒否する。既存R2原本は変更しない。現時点で実環境のバックアップ・配備は未実施。

## 1. DO導入前の退避と初回コード配備

ここは当時の記録。旧R2と配備設定は撤去済みのため再実行しない。現在の障害対応は [WORKER_RECOVERY.md](WORKER_RECOVERY.md) で確認する。

```powershell
node cloudflare-data/bootstrap-worker-cli.mjs prepare <退避先> <旧公開revision>
node cloudflare-data/bootstrap-worker-cli.mjs check <退避先> <旧公開revision> LEGACY_WRITES_STOPPED
```

必要なWorker Secret (CF_ACCOUNT_ID, CF_API_TOKEN, STATIC_ADMIN_KEYS, STATIC_CODE_UPDATE_KEY) とDO/静的assets/旧R2 bindingの保持を確認。**初回DO導入の実配備は例外的な手動操作であり、dry-runの検証結果と実配備方法を確認して別途承認を得る。** 既存のassetsを付けないwrangler deployは厳禁。
実配備後は bootstrap-worker-cli.mjs verify <退避先> <旧公開revision> で全ファイルとヘッダーが維持されたことを確認する。

## 2. 大会・詳細対戦・マスターの静的移行

```powershell
node cloudflare-data/static-migration-cli.mjs plan <新規plan.json> <旧公開revision>
node cloudflare-data/static-migration-cli.mjs apply <plan.json> PUBLISH_VERIFIED_STATIC_MIGRATION
node cloudflare-data/static-backup-cli.mjs <新規静的退避先>
```

planはdry-runのみ。大会数、選手数、詳細対戦投稿数・シュート数・由来別件数、R2未索引件数を既存原本と照合する。過去の8大会等の件数を固定値として扱わない。未索引投稿があれば取り込み内容を確認。初回移行のsource-digestが再実行時に一致しない場合は停止。apply結果不明なら再送しない。
退避先/assets/data/catalog.json と全JSONのハッシュを確認した report.json を保存。以降の認証移行には reportのrevision/catalog-digest と退避先/assets を指定する。移行中の公開更新は禁止。

## 3. 認証専用アカウントとSecretの初期設定

新しいRulesを旧版互換の状態で配備する準備をする。Rulesエミュレーター成功を確認し、実Rules更新は別途承認を得る。切替文書未作成の間は旧Firebase版の権限が維持される。
専用資格情報用の32バイトBase64乱数鍵を別保管し、公開Web APIキーのファイルを準備する。

```powershell
node cloudflare-data/player-auth-writer-provision-cli.mjs prepare <api-key-file> <encrypted-credentials> <credential-key> PREPARE_PLAYER_AUTH_WRITER
node cloudflare-data/player-auth-writer-provision-cli.mjs provision <service-account-json> <firebase-admin-installed-dir> <encrypted-credentials> <credential-key> PROVISION_PLAYER_AUTH_WRITER
node cloudflare-data/player-auth-writer-provision-cli.mjs verify <service-account-json> <firebase-admin-installed-dir> <encrypted-credentials> <credential-key> VERIFY_PLAYER_AUTH_WRITER
node cloudflare-data/static-writer-secret-cli.mjs plan <secret-plan.json> <encrypted-credentials> <credential-key>
node cloudflare-data/static-writer-secret-cli.mjs apply <secret-plan.json> <encrypted-credentials> <credential-key> INSTALL_VERIFIED_PLAYER_AUTH_SECRETS
node cloudflare-data/static-writer-secret-cli.mjs verify <secret-plan.json>
```

Secret更新は通常のwrangler secret put/bulkでは行わない。専用UIDを記録。Secretの値は表示しない。初回専用アカウントが既に発行済みなら保存済み資格情報を使って確認し、作り直さない。

## 4. Firestore認証原本の移行（旧Firebase管理画面との互換を失う境界）

ここから旧フロントのplayers表示情報読取り/管理者直接編集を利用できない。旧クライアントの書込み・初回設定停止を再確認し、全移行前バックアップの復元可能性を確認する。

```powershell
node cloudflare-data/player-auth-migration-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir>
node cloudflare-data/player-auth-migration-apply-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <source-digest> <target-digest> <writer-uid> <new-encrypted-backup> <backup-key> REPLACE_VERIFIED_PLAYER_AUTH_RECORDS
node cloudflare-data/player-auth-migration-finish-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <encrypted-backup> <backup-key> verify VERIFY_PENDING_PLAYER_AUTH
```

static-dirは手順2のassets。source/target-digestは直前のdry-run結果。移行は暗号化バックアップの保存・復号照合、同じ原本の再確認、単一Firestoreトランザクションによる選手認証原本置換・登録一覧作成・migration-pending設定を行う。accounts/Authを変更しない。全件不一致は停止。
rollbackはpendingで全件一致かつ旧フロント復旧準備ができた場合だけ、finish CLIの最後2引数を rollback RESTORE_VERIFIED_LEGACY_PLAYERS にして明示実行する。active後は旧原本への自動復元禁止。

## 5. Worker認証機能を有効化し、運用再開

```powershell
node cloudflare-data/static-auth-activation-cli.mjs status
node cloudflare-data/static-auth-activation-cli.mjs plan <auth-enable-plan.json>
node cloudflare-data/static-auth-activation-cli.mjs apply <auth-enable-plan.json> ENABLE_VERIFIED_PLAYER_AUTH
node cloudflare-data/static-auth-activation-cli.mjs verify <auth-enable-plan.json>
node cloudflare-data/player-auth-migration-finish-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <encrypted-backup> <backup-key> activate ACTIVATE_VERIFIED_PLAYER_AUTH
node cloudflare-data/static-auth-activation-cli.mjs status
```

有効化後もFirestoreがpendingなら認証更新は不可。finish activateは暗号化バックアップ/全件一致/実稼働Workerの署名トークン・Rules・移行照合値を確認してからactiveにする。最後のstatusでworker-enabled=true、mode.phase=activeを確認。ここから旧クライアントを再開しない。

## 正式Firebase版の再同期（初回DO登録済み・認証移行前）

正式サイトを稼働させたままバックアップと計画は作成できる。実際の同期applyは旧URLリダイレクト・旧書込み停止（既存タブ、管理者公開、詳細対戦投稿を含む）を確認した後だけ行う。STATIC_MIGRATION_FREEZEは旧Workerの凍結であり、Firebase停止の証明ではない。

1. 最新の正式JSONを official-static-migration-cli.mjs download で取得し、最新の検証済みレート履歴と既存鍵で prepare を実行する。新大会が増えた場合は履歴も再取得・検証する。過去レートを勝手に再計算しない。
2. static-backup-cli.mjs で現配信全JSONを別フォルダに退避する。基準配信版が変われば計画を作り直す。
3. official-resync-cli.mjs plan <backup-dir> <prepared-dir> <new-plan-json> [reference-report] を実行する。初回生成reportまたは前回同期の照合レポートが現カタログと一致し、source-digestも同じ場合はunchangedとなる。
4. 旧書込み停止後、別ディレクトリに最新正式JSON取得・prepareを再実行する。計画以降に生成した10分以内の再照合reportが必要。原本ハッシュが異なる場合は再計画する。
5. 認証未有効のまま、official-resync-cli.mjs apply <prepared-dir> <fresh-prepared-dir> <plan-json> <code-update-key-file> PUBLISH_VERIFIED_OFFICIAL_RESYNC を明示実行する。署名・基準版・全カタログを照合し、DOの専用予約で公開番号だけ+1する。unchangedなら公開番号を増やさず照合だけ行う。通常投稿や認証設定は有効化しない。
6. official-resync-cli.mjs verify <plan-json> で確定記録と全JSONを再照合する。結果不明時はapplyを再送せず reconcile <plan-json> で実配信版を照合する。

同期候補は8MiB以下。既存大会・詳細対戦ファイルの消失、既存選手・パーツIDの消失は拒否する（削除や大会開催月変更は個別検証が必要）。認証移行前の一時的な運用CLIであり通常の差分公開経路には使用しない。同期は旧Firebaseとの原子的処理ではない。旧更新停止と最新原本の照合が必須。R2やFirebaseの原本は削除・変更しない。Workerのコード配備は初回DO登録後なので static-code-cli.mjs の署名付き更新を使う。直接wrangler deployは禁止。

## 6. フロント接続と受入確認

並行稼働中のPagesは下記の接続URLを設定し、VITE_STATIC_PLAYER_AUTH_ENABLEDをfalseまたは未設定にする。管理画面は認証後に閲覧専用の確定データ確認・帳票出力だけを起動し、通常の編集コントローラ、下書き復旧、鍵生成を実行しない。公開画面の初回パスワード設定は旧正式サイトへ案内する。旧FirebaseのRules・Auth・書込み経路は変更しない。正式切替と認証有効化を確認した後に両Pagesのフラグをtrueへ変更して再ビルドする。

Cloudflare Pagesのビルド環境にのみ設定する。旧Firebase Hostingのビルド環境と混ぜない。現在の設定値・配信オリジンとCORSを実環境で再確認する。

| 設定 | Cloudflare版の値 |
|---|---|
| VITE_DATA_SITE_BASE_URL | 確定Static AssetsのHTTPSオリジン |
| VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL | 同じWorkerオリジン（管理画面） |
| VITE_BATTLE_ANALYSIS_API_BASE_URL | 同じWorkerオリジン（詳細対戦投稿） |
| VITE_BATTLE_ANALYSIS_STATIC_BASE_URL | 同じWorkerオリジン（詳細対戦読取） |
| VITE_STATIC_PERSONAL_API_BASE_URL | 同じWorkerオリジン（個人戦績・統計） |
| VITE_STATIC_PLAYER_AUTH_ENABLED | 並行稼働中はfalseまたは未設定、正式切替完了後にtrue（公開・管理両方） |

### PagesのPreviewとProductionを別々に照合する（#27 / No.04）

Pagesの「Preview」という配備区分と、アプリの「閲覧専用」は別です。管理アプリの編集可否はビルド時の接続先とフラグで決まり、配備区分の名前だけで決まりません。

| 管理アプリのビルド入力 | 候補コードの画面モード |
|---|---|
| Cloudflare API URLあり、認証フラグが未設定・空欄・`false`、または `true` 以外 | Cloudflare閲覧専用 |
| Cloudflare API URLあり、認証フラグが厳密に `true` | Cloudflare編集画面を選択。実際の書込み可否はWorker・Firebase側でも検証する |
| Cloudflare API URLが未設定または空文字 | 旧Hosting互換モード。Cloudflare閲覧専用の代わりにはならない |
| Cloudflare API URLが空白だけ、または無効な値 | Cloudflare閲覧専用と判定するが、接続先がなく運用不可 |

ダッシュボードで公開・管理の各プロジェクトについて、PreviewとProductionの計4区分を個別に読み取りで確認する。各区分の配備ブランチ・コミット、接続先が意図した環境か、認証フラグの状態を確認し、照合結果だけを記録する。特に、閲覧専用にするためにAPI URLを消さないこと。Previewの接続先に本番の公式データや管理用資格情報を流用しない。Workerの許可オリジンは実際の配備先と照合し、本番への書込み試験では確認しない。

#### 読み取り専用Previewの判定（2026-12-17 JSTの整理）

| 対象 | 確認済みの範囲 | 使用判断 |
|---|---|---|
| 公開Preview | 対象の配備1件で、合成データ用のQAへ切り替わり、Firebaseクライアント設定がビルドに入っていないことを確認した。 | その配備の読み取り確認のみ。後続ビルドや別URLへ結果を流用しない。 |
| 通常の管理Preview | 専用QAのWorkerに対する対象Previewオリジンの許可が確認できず、通常の管理Previewは切り替えていない。 | 隔離済み・読み取り専用とは見なさない。ログイン・編集・公開テストに使わない。 |
| 専用のQA管理環境 | 合成データ専用の別環境がある。 | 通常の管理Previewの代わりに設定が変わったという意味ではない。書込み試験には別途、対象と操作の承認が必要。 |
| 公開・管理Production | Pagesの本番ブランチ・配備元をPreviewと区別して確認した。 | 接続・認証・許可オリジンが、現在の配備でも一致するかは別に確認する。 |

管理Previewを読み取り専用として扱うには、**有効な専用QAのHTTPSオリジンを設定し、認証切替フラグが厳密な `true` でないこと**に加え、その配備URLとQA Workerの許可オリジンの完全一致が必要。API URLが未設定・空文字・無効（パスやクエリを含む等）なら、認証フラグにかかわらず管理画面入口は404画面を表示し、Firebase認証も編集・閲覧の処理も起動しない。

合否を記録する単位は「配備区分と配備版」「接続先」「認証フラグ」「許可オリジン」。設定値・認証情報・実データは記録せず、一致／不一致／未確認だけを残す。照合で不一致または未確認があれば、設定を変えたり本番データで試したりせず、その区分の判定を保留する。

### 環境変数棚卸しの判定基準（#27 / No.04・No.08）

| 対象 | リポジトリで確認できる用途 | 配備先で別に確認すること |
|---|---|---|
| 共通の Firebase Web 設定、App Check | 公開・管理の認証と Firestore。公開側の測定 ID は任意 | Preview と Production が別データを使うか。値や鍵を記録・共有しない |
| 公開 JSON、管理 API、詳細対戦（読取・投稿）、個人 API、認証フラグ | 現行のビルド時設定。管理 API は HTTPS オリジンのみ。未設定または無効なら管理画面は認証も起動しない | 4区分の実配備のコミット、入力、接続先、許可オリジン。名前に「preview」を含むだけでは隔離先と判断しない |
| `VITE_DATA_HOSTING_SITE_ID`・`VITE_GOOGLE_OAUTH_CLIENT_ID` | 旧Hostingの管理画面からの公開で使っていた設定。現行コードでは未使用 | 旧URL・印刷済みQRの転送設定は削除対象外 |
| 旧 `VITE_BATTLE_ANALYSIS_DATA_BASE_URL` | 旧R2向け設定。現在の詳細対戦の読取・投稿では使用しない | 再設定せず、現行APIとStatic Assetsの接続のみ照合 |
| `VITE_WORKSPACE_ENTRY_PATH`、公開データのキャッシュ時間 | 管理画面の入口／公開データのキャッシュ判定 | 既存の案内・保存済みQRからのリダイレクトは維持。URLを知られないことを認可とはみなさない |

2026-12-16の公開Preview切り替え前の設定画面照合では、公開・管理のProductionはCloudflareのデータWorkerを指し、両Previewは旧Firebaseの本番データ向けURLを参照していた。管理Previewでは現行管理API設定が確認できず、隔離された書込試験先とはみなさない。これは当時のプロジェクト設定の記録で、新規の配備で埋め込まれた値や現在値を証明しない。隔離QAでの成功も、既存のCloudflare Previewの接続変更を意味しない。設定名を削除したり実配備値を書き換えたりする前に、実配備の照合と利用者の確認を行う。

候補コードのモード判定を合成設定で確認しても、配備済みの設定や自動配備条件は確認したことにならない。実値・秘密情報をGitや報告へ転記しない。

既存FirebaseのWeb設定は維持。VITE_に管理鍵/専用Auth資格情報/Cloudflare APIトークン/サービスアカウントを入れない。npm run buildと配信先のビルドを確認し、旧フロント・サービスワーカー・キャッシュが旧APIを使わないことを確認。
受入項目: 匿名名・大会一覧・全順位/レート・レート履歴・統計の全件比較、通常管理者の担当内外の権限、スーパー管理者、共有ID・本人戦績・初回設定・無効化、下書き復元、同時公開、応答喪失、詳細対戦再送。実データを書き換える試験は合成データの隔離環境か明示的に承認された試験対象だけで実施する。負荷・Firestore読み書き・Worker CPU/メモリも測定。
全受入成功までは旧R2保持。切離し前の現時点の全静的JSONを再度退避する。

## 7. R2接続解除

```powershell
npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.static.jsonc --dry-run --outdir <新規ビルド先>
node cloudflare-data/static-r2-retirement-cli.mjs status
node cloudflare-data/static-r2-retirement-cli.mjs plan <retirement-plan.json> <単一JSバンドル>
node cloudflare-data/static-r2-retirement-cli.mjs apply <retirement-plan.json> <単一JSバンドル> RETIRE_VERIFIED_R2_BINDINGS
node cloudflare-data/static-r2-retirement-cli.mjs verify <retirement-plan.json>
```

dry-runの出力名を実際に確認して、static-entryの単一ESMバンドル（外部モジュールなし）を使用する。直接deployは禁止。R2接続なし・公開revision/hash・実配信コードSHA256・認証状態・全機能を確認してから通常運用へ移行。バケット/オブジェクトは削除しない。旧R2 APIは410になる。
コード更新は以後 static-code-cli.mjs の plan/apply/verify を使用し、同じ通常運用用バンドルを生成する。

## 公開処理の合成負荷確認（No.136・本番計測前）

現行CIの `npm run test:cloudflare` では、既存1大会と17大会の合成データで新規追加を検証する。既存大会の個別JSONの読み直しがなく、個別ファイルの追加は新大会の公開用・管理用だけであることを確認する。配備・本番接続・実データは不要。これとは別に、以下は旧R2時代の基準値の再現用で、現在のCIは実行しない。

```sh
BEYRATE_PUBLICATION_BENCHMARK=1 node --test --test-name-pattern='公開処理の負荷計測' cloudflare-data/test/scoped-tournament-publication.test.mjs
```

100大会でのサンプル（`2cd0091`、[専用CIのログ](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/actions/runs/48291468711/job/148259749928)と同じ版のローカル再現）:

| 更新 | 計算入力の原本GET | 確定の原本GET / PUT | 確定のNode CPU（CI / ローカル） |
| --- | ---: | ---: | ---: |
| 1大会 | 1 | 1 / 1 | 17.57 / 16.34 ms |
| 10大会 | 10 | 10 / 10 | 17.68 / 17.68 ms |
| 100大会 | 100 | 100 / 100 | 86.43 / 67.48 ms |

原本操作数は両環境で一致。カタログなどを含む全読取り量が一定という意味ではない。最終行の最大RSSはCI 95,928 KiB・ローカル 83,696 KiBで、複数ケースを実行したNodeプロセス全体の累積ピーク。CPU・RSSはマシンとランタイムに左右され、Workerの実CPU・isolateのメモリや利用枠を示さない。実Workerの代表ケースを承認された検証環境で計測するまで、No.136は未完扱い。

### Cloudflare実測の確認手順

1. **通常利用の記録を読むだけ**。対象Worker・配備版・UTC期間を記録し、既存の [Workers Metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) で実行件数、CPU時間・経過時間の分位点、メモリ使用量の分位点、CPU／メモリ上限超過件数を確認する。実リクエストや個票の閲覧・書き出しは不要。CPU時間はI/O待ちを含まない。メモリは呼び出し時にサンプリングされた共有isolate使用量で、リクエスト単体や瞬間最大値ではない。契約・対象・期間によりグラフまたは十分なサンプルが得られない場合は未確認と記録する。上限超過0件だけで余裕ありとは判定しない。
2. **合成実測は別確認**。追加トラフィック・計測設定・配備・書き込みは実行前に対象と範囲を確認し、承認を得る。本番には負荷を送らない。専用QAのWorker・認証・DO・配信先が本番と分離されていることを確認し、合成1／10／100大会の代表ケースを、合意した低い回数・直列で実行する。版、UTC期間、件数、CPU／経過時間／メモリの分位点、エラー種別、公開リビジョンの照合結果を記録する。接続先・版の不一致、予期しない応答、CPU／メモリ上限超過があれば中止する。通常利用の集計やNodeの合成値だけではNo.136を完了にしない。


#### 専用QAでの読み取り比較（未実施・承認用）

- 対象は専用アカウント BEYRate QA の Data Worker のみ。通常の管理Pages Preview、本番Worker、公開QR経路は対象外。開始前に基準版・候補版それぞれのGit SHA、Worker配備ID、認証先、DO名前空間、Static Assetsの合成カタログのリビジョンとハッシュを照合する。両版で同じテスト利用者・合成大会・設定を使い、資格情報や応答本文は記録しない。QAであること、版の対応、合成データの一致のどれかを確認できなければ送信しない。
- [Workers Previewsの計測](https://developers.cloudflare.com/workers/previews/test-and-debug/#metrics)では、PreviewごとのMetrics、または `isPreview: 1` とWorker名・`previewSlug`・UTC時刻で分けた集計を使える。同じPreview名への再配備と計測の混在を避ける。ただし[DO名前空間はPreviewごとに別](https://developers.cloudflare.com/workers/previews/resources/)。未初期化のPreviewや別内容のDOで比較しない。両版が既に比較可能な状態になければ中止し、専用QAの配備・合成初期化・復帰を別途承認するまで実行しない。QAの通常配備を100%ずつ直列で使う代替案も切替・復帰の承認が必要。
- 承認する最初の実測範囲は、状態GETとrevision付きの同一合成大会原本GETを各5回×2版、**合計20 HTTP試行以内**。同時送信・自動再試行はしない。ヘルス確認などの追加HTTPをこの枠外で送らない。書き込み、保存、公開、配備設定変更は含まない。状態応答から対象revisionを照合し、対象と異なる応答、エラー、上限超過、発行版の切替、想定外トラフィックがあれば停止。枠を使い切っても自動延長しない。
- 記録は版・UTC窓・照合済みリビジョン・試行数・集計件数・CPUと経過時間・共有isolateメモリの観測値・エラー種別に限る。集計の版や件数を照合できなければ比較不可。小標本のP99を性能保証や最大メモリの証拠にしない。これは読み取り2経路の疎通と初期傾向を見る試験で、大会確定の書き込みや負荷上限、No.136全体の合格判定は対象外。

## 停止・照合ルール

- どの工程でもCI失敗、照合不一致、実配信の認証/権限失敗があれば次へ進まない。
- Secret・認証有効化・コード更新・R2解除で確定応答が不明なら、それぞれの receipt/reconcile/verify を使用する。配信POSTを再送しない。
- 初回静的移行のapply応答不明時は確定版とDO予約の実状態を確認する。super-adminの汎用reconcileは別の予約も対象になり得るため、対象処理の確認なしに呼ばない。
- pending中だけ認証原本の保守的なrollbackが可能。active以降に旧Worker版・旧Firestoreバックアップを直接戻すと新しいデータが失われるため禁止。
- まだ実環境でのVersions API・初回DO導入・Rules配備・Auth/Secret・フロント切替は検証していない。環境変数の実値、現在の旧公開revision、下書き、旧書込み停止方法を実施時に確認する。運用停止は複数サービス間の原子性を保証しないため必須。

### 合成パーツ追加のスレッドCPU計測

Node 24で `node scripts/benchmark-part-additions-cpu.mjs` を実行する。合成の既存3,000件に1・10・100件を追加する純粋な処理だけを測り、通信・保存・配備は行わない。単発の計測では分解能の影響が大きかったため、32回をまとめて1回分に換算する。順序を交替し、各条件3バッチの予熱後に21バッチを測る。CPU時間と経過時間は別々に表示し、P90はバッチ平均の分布であって実リクエストの遅延ではない。

同じNode 24.24の独立した合成試行でも結果は変動した。スレッドCPU中央値は追加1・10・100件で約1.4・1.4・1.5msの回と、各約1.0msの回があった。経過時間中央値も約1.6〜1.9msの回と各約1.0msの回があり、小差から処理の優劣は判断できない。Worker isolateの実CPU・ピークメモリ・通信やストレージの待ち時間は測っていないため、No.136の本番相当の検証とは区別する。
