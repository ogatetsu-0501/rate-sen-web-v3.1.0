# ソース配置・依存関係の整理（Issue #28）

## 共通型
既存の共通types.tsをidentity（選手・認証・鍵）、masters（ベイ・パーツ・お知らせ）、tournament（大会・試合）、rating（レート計算）、public-data（公開/暗号化データ）、statistics（統計）に分割する。既存の @shared/types は明示的な型再exportの入口として維持する。JSONのキー・型・任意項目・コメントを変更しない。内部モジュールは入口を経由せず必要な型を直接参照し、循環依存を避ける。

## 配置方針
- feature固有のUI・業務ロジック・通信・型・テストは当該featureへまとめる。
- libは複数featureで共有する接続・保存・汎用機能に限定する。
- Workerの通常処理、旧互換、ローカル移行、管理CLIを分離。既存の起動パスとbinding名は維持する。
- 移動時は参照先、ビルド、テスト、境界検査を確認し、意味のない階層を作らない。

Phase 1/2の本番照合は保留のまま、Phase 2候補ac26396を基準とする非破壊的再編を先行する。マージ・本番配備・データ変更は行わない。

## 管理画面のfeature配置

partsStoreをparts、statisticsStoreをstatistics、ratingWorkspaceをrating、staticPublicationClientとcloudflarePublicationProtocolをpublishへ移動。対応するparts/ratingテストもfeatureのtestへ移動する。既存の公開・統計・レート処理は変更せず、呼び出し先と動的importだけ修正。libの汎用通信・複数機能共通の作業データ読み込みは維持する。

## 公開サイトの統計表示

公開・本人統計の2画面だけで使うChartJsCanvasと専用CSSは統計featureのcomponentsに置く。グラフの描画・遅延読み込み・破棄・読み上げ名は維持する。

## Workerルーティング

static-worker.mjsを認証・CORS・移行ガード・エラー応答とルート選択の入口に縮小。routes/public-routes.mjs（投稿・本人スコープ・復旧）、operations-routes.mjs（署名付き運用・移行照合）、admin-routes.mjs（選手認証・公開・管理照会）へ既存分岐の本体を移動。URL、HTTP method、権限、入力上限、応答、エラー処理は維持。管理者認証は入口で行い、通常ルートが旧方式へフォールバックしない境界検査を維持する。操作ルートと選手認証ルートのURLは互いに重複しないため、選手認証判定を管理者ルートへ集約しても結果は変わらない。

## 共通定数

レート・大会・パーツの業務定数をconstants/内の3モジュールに分割。アプリ名・認証・配信パス等の共通設定は入口に残す。既存@shared/constantsを明示再exportで維持し、既存の数値・文字列・配列の順序・キーは変更しない。大会型は大会定数を直接参照する。

## Workerの認証関連

Firebase IDトークン検証、選手認証レコード・レジストリ・変更計画・トランザクション、Writer認証・資格情報・プロビジョニング、Static選手認証APIの9モジュールをauth/へ移動。各認証経路・移行CLI・旧Worker・テストの参照先を更新し、処理内容・権限・環境変数名・外部API・CLI起動パスは維持する。Cloudflare配下の相対mjs importの存在確認テストを追加し、移動時の修正漏れを検出する。

## Workerの公開制御・保存基盤

公開予約・排他制御（Durable Objects）・実行・状態確認・更新・エラー・配信版照合をpublication/へ、Static Assetsのカタログ・アップロード・配備APIをstorage/へ移動する。処理・公開データ・CLI起動パス・Worker入口・binding・クラス名は変更しない。

## Workerの機能別処理

大会の公開・入力検証をtournaments/、選手マスター・本人スコープをplayers/、詳細対戦分析の公開・暗号化をbattle-analysis/、レート履歴検証をrating/、統計差分をstatistics/へ移動する。複数の機能を扱うstatic-master-publication.mjsは責務分離の検討対象とし、今回は維持する。既存CLI・Worker入口・公開API・保存形式は維持する。

## Workerテストの配置

機能固有の単体テストは各機能のtest/へ、複数機能・旧方式との互換・入口・依存境界の統合テストはcloudflare-data/test/へ配置する。npm run test:cloudflareとNodeカバレッジはcloudflare-data/**/test/**/*.test.mjsを対象にし、Cloudflare専用CIも同じnpm scriptを実行する。Knipも同じテスト探索範囲とする。合成負荷計測の専用テストパスは維持する。初回はstorageのアップロード単体テスト9件を移動し、テスト内容は変更しない。

旧R2方式だけを対象とする公開候補・ドメイン・大会提案・パーツ・お知らせの9テストファイル（37ケース）はlegacy/test/に集約する。通常方式との比較や複数方式の境界検証は共通test/に維持し、合成負荷計測の既存パスも変更しない。テストケース、モック、期待値は変更せず、相対参照と共通fixtureのパスだけ更新する。

旧方式専用の詳細対戦保存・公開配備・移行ステージ・移行元照合テスト5ファイル（27ケース）もlegacy/test/に集約する。

## 機能の型定義

統計機能の対戦比較・絞り込み・採用率の5型をfeatures/statistics/types.tsへ集約し、集計ロジックと表示側はそこから型を参照する。未参照のOpeningLayerKey、BeyFeatureDefinitionは内部型に限定し、未使用のPersonalRankingEntry別名を削除する。共通パッケージの公開型は維持する。

公開補助ツールの総当たり表生成・チーム分けの公開型4件をfeatures/tools/types.tsへ集約する。保存済みチーム履歴の型、任意項目、localStorageキー、計算ロジックを変更しない。コンポーネントおよびテストからは型をtypes.tsで参照する。

管理画面の空欄リーグ表の戻り値型BlankLeagueTemplateもtournaments/types.tsへ移動する。大会設定・印刷・対戦順の計算は変更しない。

## お知らせとWorker共通HTTP処理

お知らせの入力検証とStatic Assetsへの公開処理を `cloudflare-data/notices/` に集約する。旧お知らせ公開からは同じ検証を参照する。共通HTTP処理は `cloudflare-data/routes/worker-http.mjs` に置く。公開API、入力検証、権限、CLI起動パスは維持する。

## マスター・大会検証・配信ファイル

パーツ追加とマスター公開を `masters/` へ、大会スナップショットの検証と索引を `tournaments/` へ、公開ファイルの構築を `storage/` へ移す。従来の移行・公開コードは同じ実装を参照し、CLI起動パス・保存形式・業務処理は維持する。

管理者向けの静的データの読み取りと暗号化は `admin/` にまとめる。既存の読み取り範囲、暗号鍵、保存形式は変更しない。

## Workerの保守処理

署名付きの初回登録・再同期・認証切替・コード更新・旧R2解除・Writer設定の処理と署名定義を `operations/` へまとめる。API、署名形式、CLI名と起動パスは変更しない。

## ローカル移行と退避

移行用の公式データの変換・アーカイブ取得、退避、認証補助、照合ハッシュ、移行元の収集を `migration/` にまとめる。CLIの起動パスは従来通りとし、通常運用Workerには移行専用コードを含めない。

## 配置の継続確認
`npm run audit:layout` は依存解析済みグラフから、公開・管理の `lib/` を直接参照する機能・入口と、機能から `app/` への逆向き参照を一覧にする。CIの品質監査に保存する。テストと他のlibからの参照は「直接利用機能」の集計から除外するため、単一機能のみ／直接参照なしは移動・削除の確定条件にはしない。間接参照、実行入口、共有する責務も確認する。

管理画面の接続モード判定と対応テストを `lib/workspaceConnection.ts` と `lib/test/` に移す。旧Hosting・並行プレビュー・管理画面入口が共有する環境設定のため、機能が `app/` に逆依存せず参照できる。新規の逆向き参照は `audit:dependencies` の `feature-no-app-composition` で検出する。実際の接続モードや設定キーは変更しない。

## libの所有範囲の確認

公開側の分析計測は `features/analytics/`、管理画面だけが使う入口パスは `app/workspaceEntryPath.ts` に配置する。
公開側の日時・ベイの特徴・公開データ・本人向け取得やFirebase接続、管理側のFirebase接続と管理ロール、公開原本の読込・端末全体の保存・Workerクライアント・接続モードは、複数機能またはアプリ全体の基盤なのでlibに残す。Firebase配下の内部モジュールは基盤の実装であり、featureからの直接参照が0でも削除対象にしない。

同じ配置一覧でテストモジュールを領域別に集計し、`test/` 外にある単体テストを列挙する。複数機能にまたがるFirestore Rules等のリポジトリ直下 `tests/` は例外として維持する。集計はテストの成功件数ではない。

## Webの機能境界

| アプリ | feature | 責務 |
| --- | --- | --- |
| 公開 | home, news, legal, navigation, analytics | 入口、お知らせ、規約、利用者の画面移動、計測 |
| 公開 | ranking, tournament-history, statistics | 公開結果のランキング、大会閲覧、集計表示 |
| 公開 | personal-results, battle-analysis | ログイン本人の成績と詳細対戦の分析 |
| 公開 | league-guide, tools | 運営案内とブラウザ内の補助ツール |
| 管理 | auth, admin-users, workspace-navigation | ログインと画面ガード、管理者管理、画面の移動 |
| 管理 | tournaments, tournament-drafts, matches, beys, export | 大会設定・下書き・進行・ベイ記録と帳票 |
| 管理 | players, parts, notices, rating, statistics | 選手・パーツ・お知らせとレート・統計の各処理 |
| 管理 | workspace-drafts, publish, parallel-preview, legacy-hosting | 本人の下書きと確定公開、並行検証、旧互換 |

各featureは自分のデータの変換・画面・関連テストを所有し、アプリの組み立て役 `app/` はfeatureを組み合わせる。共通の文書形式・定数は `@shared`、大会・レートの計算は `@core` に置き、共通パッケージからアプリに戻らない。公開画面から管理画面への参照は置かない。画面横断の補助が必要でも、循環を作る代わりに共通パッケージかアプリ入口で組み合わせる。

`npm run audit:layout` の `Direct sibling feature imports` に、同じアプリ内の別featureを実際に直接参照している組、呼出ファイル、解決済みの参照先ファイルが出る。公開する画面・型・関数と、feature内だけで使うフック・計算を見分ける材料にする。別名・相対importの重複を除き、テストと同一feature内の参照は除外する。この一覧は確認用で、帳票コンポーネントを大会画面が使う等の一方向の利用を一律に禁止しない。強制する方向のルールは `npm run audit:dependencies` で検査する。

正式Firebase移行の旧起動パス `cloudflare-data/official-static-migration-cli.mjs` は互換用入口とし、処理と入出力の照合は `cloudflare-data/migration/official-static-migration-command.mjs` へ配置する。診断の固定文言、リポジトリ外出力の制限、既存テストの公開関数は維持。通常Workerの依存グラフに含めない。

予選リーグ名と参加者枠記号（A/B/C…）は `@shared/preliminary` に置く。管理の対戦入力・帳票が大会featureを逆参照せず同じ書式を使う。保存ID・試合順・表示文字列は維持する。

公開アプリの初回ロード・手動更新の状態管理フック `usePublicPageData` は `app/` に置く。画面側は各機能を組み立てる `App.tsx` から利用し、公開JSONの取得・キャッシュの実装は `lib/publicData.ts` に残す。機能側から初期化フックを直接参照しない。ランキング・大会履歴・本人データ・統計に共通の取得や型は機能専用に移さない。

配置監査の `Unresolved local or workspace-alias imports` では、アプリ・共通パッケージ・Cloudflare・運用スクリプトの通常コードから、移動後などに参照先が見つからない相対importとワークスペースの別名importを「参照元 → import文字列」で確認できる。外部パッケージやテストの置き方の指摘と分けて表示し、この一覧追加によって既存のimportや実行経路は変えない。

## 大会管理からの計算モジュール参照

大会管理の画面・フォーム・計算入力11ファイルの `@core/index` 参照を、定義元の `@core/league`（予選）、`@core/bracket`（大会方式）、`@core/tournament-plan`（自動構成）、`@core/validation`（入力検証）へ振り分けた。保存入力のテストも検証モジュールだけをモックする。共通の集約入口は他の利用者向けに残し、計算やデータ形式は変えない。

公開ツールと管理の試合・帳票・旧公開・起点の残り7ファイルも、対応する計算モジュールを直接参照する。通常の公開・管理ソースから集約入口への依存は `npm run audit:dependencies` で検査する（相対パスと別名の両方を解決後に判定）。集約入口自体は残し、レート履歴の再公開が定義元と同一であることを確認する互換テストは例外として維持する。

## フック・表示部品・業務モデルの配置照合

公開と管理の29 featureを確認。テストを除く `useXxx` の12ファイルは10がfeature、2が複数画面の状態を組み立てる `app/` にある。TSX 69ファイルは63がfeature、残る6は両アプリの入口と管理画面全体の構成。名前が `*Model.ts` の7ファイルは6がfeatureにあり、残る `app/workspaceModel.ts` は管理画面全体の構成用。用途固有のための空フォルダは作らず、入口・複数機能の基盤は無理に一つのfeatureへ寄せない。

決勝の次カードを未入力で追加する処理は、大会編集・新規構成と試合入力が共有するため `lib/finalsProgression.ts` に配置し、対応テストも `lib/test/` へ移す。カードの並び、重複防止、採番・日時、保存と表示は変更しない。帳票と旧プレビューの一方向の構成依存は維持し、循環と機能→アプリ構成の逆参照は引き続き監査する。

## レート計算・順位計算の重複確認（Issue #30 No.29）

| 用途 | 計算元と扱い |
| --- | --- |
| 大会単位の通常計算・差分再生 | `rating.ts` の `calculateTournamentRatingPeriod` が `glicko2.ts` を呼ぶ。旧経路の `recalculateRatings` と現行の `replayRatings` は同じ本体を使い、履歴の再利用・年度切替・RDの補正条件など入口側の違いは維持する。 |
| 試合別のレート変動 | 管理・旧静的出力は `privateRatingChangesByMatch` を共有。公開の新方式は `restoreMatchRatingContributions`、旧方式は保存値。大会全体の再計算はしない。 |
| 履歴の保存・復元 | Worker・移行CLIは保存済みの値と履歴の形式・対応を検証し、Glicko-2を再計算しない。ブラウザ（原本と確定済み要約）・Workerで重複していたイベントキーとソートを `rating-event-order.mjs` に共通化。入力検証と対象選択は各入口に残す。 |
| 公開レート順位 | 既に並んだ公開レートの同率順位（1,1,3）を `competitionRanking` でトップ・順位表・本人戦績が共有。 |
| 予選順位と決勝 | `standings.ts` は勝数・得失点・得点・同率処理を扱う。決勝は `bracket.ts` の進出・対戦配置。公開レート順位とは意味が異なるため混ぜず、順位規則を変更しない。 |

## テスト用データと待ち時間のモック（Phase 5 / No.37）

- 管理画面の選手・大会・空のパーツマスターは `apps/workspace-web/src/test/fixtures` で共用する。各テストが変更できるよう配列とオブジェクトは毎回新しく生成し、既存の大会ID・保存日時や意図的な欠損は呼出元に残す。確定公開版は再読込と端末復元の既存fixtureを使う。
- 公開JSONの必須ファイルと通常の200/404応答は `apps/public-web/src/lib/test/fixtures/publicDocuments.ts` から作る。503、遅延、古い版の返却などは、実際に何を検証しているか追えるよう各テストで指定する。
- 管理の再読込、公開の本人戦績・統計で先着/後着を検証する場合は `packages/shared/src/test/fixtures/deferred.ts` を使う。成功と失敗の順序だけを制御し、認証・公開・永続保存の模擬サービスはシナリオごとに持つ。アプリはfixtureに依存せず、本物の選手情報や公式大会データを使わない。

## Webの共通表示部品（Phase 5 / No.36）

- 公開トップとお知らせ一覧では、空表示と各お知らせ行を `PublicNoticeItems` で共用。日付の表示、リンクの有無、読み上げに含めない矢印とHTML構造は従来どおり。最新5件か全件か、一覧へ移るボタンは画面ごとに決める。
- 管理フォームと公開フォームのエラー、お知らせ行、大会選択欄、左右の得点入力、対戦分析の集計表示は、各アプリの同じ役割を持つ画面で共用する。権限説明を伴うエラー、アプリ横断の印刷図形、同じ文言でも状態や入力対象が異なる欄は見た目だけで統合しない。
