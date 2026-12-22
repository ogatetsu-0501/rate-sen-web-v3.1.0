# BEYRate 開発環境と設定

## 1. 設定なしでビルド・テスト

リポジトリ直下で Node.js 22.13以上（CIは22）、Firestore Emulator用に Java 21を用意します。別プロジェクトの環境変数や本番の `.env.local` を持ち込まない新しい作業ツリーを使用してください。

```sh
node --version
java -version
npm ci
npm run build
npm run test:all
```

ビルドの出力は `dist/public/` と `dist/workspace/` です。テストは Vitest、Cloudflareの合成テスト、運用スクリプト、ローカルFirestore Emulator（`demo-beyrate-rules-test`）を実行します。デプロイやクラウド側の書き込みは不要です。Javaを入れる前にベースを確認したい場合は `npm test` だけ実行できます。

## 2. ブラウザで確認

公開用と管理用を別のターミナルで起動します。URLとポートはそれぞれのVite出力を見てください。

```sh
npm run dev:public
npm run dev:workspace
```

接続先が必要な画面を手動で見るときだけ、ルートの [`.env.example`](../.env.example) をコピーして、既存ファイルを上書きせずに `.env.local` を作り、隔離した開発・検証先を設定します。認証や保存の現物確認には、その検証環境の管理権限が必要です。単体・CIテストだけなら不要です。管理画面は `VITE_WORKSPACE_ENTRY_PATH` に合わせたURLを使います。入口以外での404は仕様です。URLパスは権限の代わりになりません。

## 3. 設定の一覧

| 環境 | ブラウザ設定 | Worker／データ |
| --- | --- | --- |
| ローカルの単体・Rules・ビルド | 設定不要 | 合成データとローカルEmulator。クラウドへの書き込みなし |
| CIの実ブラウザ | ワークフロー専用の合成識別子、管理入口とローカルfixture | 実プロジェクトや認証情報を使わず、外部データへの接続を遮断 |
| 手動検証 | 検証用の `.env.local`、隔離した認証・配信先 | 本番とは別のプロジェクト、Worker、オリジンと権限 |
| 本番 | 承認済み配備の設定のみ。開発・CIへコピーしない | 非公開のWriter資格情報はWorker Secret、運用CLI用の資格情報は承認済み端末に限定 |


`VITE_` は公開・管理のブラウザバンドルに含まれ得ます。接続先や公開用クライアント識別子だけを設定し、管理者パスワード、暗号鍵、サービスアカウント秘密鍵、Cloudflare APIトークン、Writer資格情報は設定しません。

| 設定 | 用途 |
| --- | --- |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | 開発・検証用Firebase Webアプリのクライアント設定。認可はFirebase Auth・Rules・Workerに任せる |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | App Check用の公開サイトキー |
| `VITE_FIREBASE_MEASUREMENT_ID` | アクセス分析の測定ID。未設定では無効 |
| `VITE_WORKSPACE_ENTRY_PATH` | 管理画面の入口 |
| `VITE_DATA_SITE_BASE_URL`, `VITE_PUBLIC_DATA_CACHE_TTL_MS` | 公開JSONの配信先とクライアントキャッシュの保持時間（ミリ秒） |
| `VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL` | 確定済みデータや管理操作のWorker接続先。未設定・無効なら認証前404。旧Hostingへのフォールバックはしない |
| `VITE_STATIC_PLAYER_AUTH_ENABLED` | Worker接続先ありの場合の編集モード切替。false・未設定では並行確認用の閲覧専用。ブラウザのフラグだけでは権限は付かない |
| `VITE_BATTLE_ANALYSIS_API_BASE_URL`, `VITE_BATTLE_ANALYSIS_STATIC_BASE_URL` | 詳細対戦分析のAPIと静的データの配信先 |
| `VITE_STATIC_PERSONAL_API_BASE_URL` | ログイン本人の戦績・統計のWorker接続先 |

Worker側の公開設定・Bindingは [`wrangler.static.jsonc`](../cloudflare-data/wrangler.static.jsonc) を参照。 `FIREBASE_PROJECT_ID`、`ALLOWED_ORIGINS`、`STATIC_MIGRATION_FREEZE` はブラウザの設定ではありません。`PUBLICATION_COORDINATOR` と `STATIC_ASSETS` はWorkerの構成要素です。Writer等の秘密はWorker側の秘密管理、本番CLIの認証情報は承認済みの運用端末のみで管理し、本番・検証・ローカル間で値を使い回しません。

公開クライアント設定の例と一覧は、通常テストで `import.meta.env.VITE_…` の直接参照、ブラウザCI設定と照合します。テストはGit管理下のソースだけを読み、実際の `.env.local`、Worker Secrets、CIの資格情報は読みません。

公開・管理のソースが直接読む `import.meta.env.VITE_*` と `.env.example` は両向きに検査します。テストやCIだけを理由に例へ残しません。旧Hosting・R2互換の3設定は現行Webソースの通常参照から削除済みです。移行履歴の文書や古いブランチは現行の設定として扱いません。設定値や運用環境の有効状態を検査するものではありません。

Worker・運用端末・テストの環境変数名、用途と秘密情報の置き場所は [Worker・CLI設定一覧](WORKER_CLI_SETTINGS.md) を参照してください。

通常のコード更新と障害時の確認については [Data Workerの運用](../cloudflare-data/README.md) と [切替・復旧手順](CLOUDFLARE_CUTOVER_RUNBOOK.md) を参照してください。品質改善時に本番へ直接Wrangler deployを実行しません。

品質CIの4ワークフローに対し、配備環境指定・GitHub Secrets参照・直接配備コマンドがないことと、チェックアウトに認証情報を残さないことを `npm run test:scripts` で検査します。現行Rulesテストは `demo-` プロジェクトのエミュレーター、Workerは固定dry-runを使用します。この検査はリポジトリ内のCI定義が対象で、本番や手動検証の実際の構成は確認しません。

2026-12-22の実環境照合：公開Previewは検証用Workerに接続し、Firebase 7登録は全て空欄。管理Previewは本番とは異なる検証用Firebase Web設定・Worker接続先を使用し、静的認証フラグfalse（閲覧専用）。公開・管理Productionは本番接続先を維持。専用QAでは合成データと独立した認証・配備を使用し、通常品質CIは合成/Emulator/固定dry-runのまま。本番署名CLIは承認済み端末に限定し、設定値は記録しない。

同じPRの品質CIが重なったときは、同じワークフローの古い実行だけが新しい実行に置き換わります。別PRや手動実行は中断しません。CIの検査項目や起動条件は変えていません。[GitHub Actionsの実行グループ](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
