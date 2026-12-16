# Worker・CLI設定一覧

以下は名前と用途の目録。実際の値をこの文書・Git・CIログに書かない。適用・切替・復旧は承認済み手順に限る。ブラウザの設定は[開発環境と設定](DEVELOPMENT_SETUP.md)を参照。

## Static Assets版Worker

| 名前 | 用途・管理先 |
| --- | --- |
| `FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS` | 対象Firebaseプロジェクトと許可オリジン。環境ごとのWorker設定。 |
| `STATIC_MIGRATION_FREEZE` | 旧経路の凍結の前提を示す。切替前だけでなく、新しい選手認証・R2切離し・運用バンドルの照合でも必要。これだけで旧FirebaseのRulesや配備は変わらない。 |
| `STATIC_PLAYER_AUTH_ENABLED` | 新しい選手認証と通常更新の有効状態。選手認証は凍結フラグも必要。どちらも稼働状態を照合し、移行完了だけを理由に削除しない。 |
| `STATIC_BOOTSTRAP_CATALOG_DIGEST` | 初期登録時に想定している配信カタログの照合値。通常のブラウザ設定ではない。 |
| `PUBLICATION_COORDINATOR`, `STATIC_ASSETS` | 公開を直列化するDurable Objectsと、確定済み配信ファイルのBinding。 |
| `CF_ACCOUNT_ID`, `CF_API_TOKEN` | WorkerがCloudflareの配信版を照合・更新する際のアカウント識別子とAPIトークン。トークンはWorker Secret。 |
| `STATIC_ADMIN_KEYS`, `STATIC_CODE_UPDATE_KEY` | 管理データの暗号鍵情報と署名付き運用の検証鍵。Worker Secret。 |
| `PLAYER_AUTH_WRITER_API_KEY`, `PLAYER_AUTH_WRITER_UID`, `PLAYER_AUTH_WRITER_EMAIL`, `PLAYER_AUTH_WRITER_PASSWORD` | 選手認証Writer専用の接続・本人照合。現在の構成ではWorker Secretとして管理。利用者の認証情報と混ぜない。 |

## 運用端末

| 名前 | 用途・管理先 |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | 承認済み運用CLIのCloudflareアカウントとAPIトークン。Worker側の設定名とは別。 |
| `FIREBASE_WEB_API_KEY` | 運用CLIが該当FirebaseプロジェクトのAuthに接続するためのWeb APIキー。管理者・Writerの秘密を兼ねない。 |
| `STATIC_CODE_UPDATE_KEY` | コード更新・Writer Secret更新CLIで、承認済み端末から `apply` する場合のみ署名に使う。`plan`・`receipt`・`verify`・`reconcile` にはこの鍵は不要だが、管理者認証は別途必要。`reconcile` は実行前に手順書を確認する。本番の値をテストに流用しない。 |

## 合成テスト

| 名前 | 用途・管理先 |
| --- | --- |
| `CHROME_BIN` | ブラウザ・印刷の合成テストでChrome実行ファイルを指定する任意値。 |
| `BEYRATE_PUBLICATION_BENCHMARK` | 専用CIでモックR2を使った公開処理負荷テストを有効化。Worker配備用の設定ではない。 |

## 旧詳細対戦スクリプト・ワークフロー

| 名前 | 用途・管理先 |
| --- | --- |
| `BATTLE_ANALYSIS_OUTPUT_FILE`, `BATTLE_ANALYSIS_MANIFEST_FILE` | 詳細対戦の旧スクリプトの出力先指定。 |
| `BATTLE_ANALYSIS_SYNC_ENABLED`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `BATTLE_ANALYSIS_PUBLIC_URL`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `BATTLE_ANALYSIS_R2_BUCKET` | 旧詳細対戦の同期用ワークフローで参照する名前。通常CI・Static Assetsの新経路では設定しない。 |
| `BATTLE_ANALYSIS_DELETE_CONFIRMATION`, `BATTLE_ANALYSIS_EXPECTED_SHA256` | 旧詳細対戦の削除ワークフローに渡す照合値等。品質改善ではワークフローを実行しない。 |

2026-12-10: Workerと運用CLI、静的Worker候補のバインディング名、旧ワークフローを照合し、既存の記載名すべてに参照を確認。旧詳細対戦の名前は互換先に限り残す。上記はリポジトリにある実装上の参照名であり、配備先に設定されていることの確認ではない。ファイル引数・環境固有の値は[管理Worker運用手順](../cloudflare-data/README.md)を参照。テストは `env.NAME` / `process.env.NAME` の直接参照を照合し、動的参照・旧Worker・移行専用モジュール・秘密値は扱わない。

通常CIのWebビルドでは、上のサーバー専用設定の一部に合成値を入れ、両Webの出力へ混入していないことを検査する。運用中の実値を利用した検査ではなく、Worker配備や認証も行わない。

## 隔離管理画面のブラウザ回帰試験

- `E2E_SITE_DIR`: ローカル回帰試験で生成した管理画面を置く作業用ディレクトリ。`scripts/admin-browser-e2e/run.sh` が一時領域を作成し、試験プロセスにだけ渡す。資格情報ではなく、Cloudflare・Firebase・GitHub の環境には設定しない。
