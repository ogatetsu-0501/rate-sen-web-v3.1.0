# BEYRate Data Worker

## 現行の運用候補

Cloudflare Worker Static Assetsから確定済みJSONを配信し、管理者のブラウザで計算した更新をWorkerの認可・照合とDurable Objectsの排他制御を通して確定します。Firebase Authと現行のFirestore下書き・認証原本は維持します。

- 通常Worker入口: `static-entry.mjs`
- 通常Worker設定: `wrangler.static.jsonc`（ビルド検証専用）
- 旧R2互換コードは履歴・テスト用。旧配備設定は撤去済みで、現行のビルド対象外。
- 開発環境と設定: [DEVELOPMENT_SETUP.md](../docs/DEVELOPMENT_SETUP.md)
- 品質基準: [PRODUCT_QUALITY_BASELINE.md](../docs/PRODUCT_QUALITY_BASELINE.md)
- 旧経路の整理: [LEGACY_CODE_RETIREMENT.md](../docs/LEGACY_CODE_RETIREMENT.md)
- 切替・照合の手順: [CLOUDFLARE_CUTOVER_RUNBOOK.md](../docs/CLOUDFLARE_CUTOVER_RUNBOOK.md)（移行段階の手順を含む。現在の状態を確認してから使用）

## ローカル検証

```powershell
npm ci
npm run build
npm run test:cloudflare
npm run test:scripts
```

認証付き通信やR2はテスト内のモックで検証し、本番資格情報は使用しません。Cloudflareへのデプロイや本番データの変更は実行しません。

## 障害が起きた場合

[障害時の確認](../docs/WORKER_RECOVERY.md)で現在の配信と下書きを確認してから、復旧手段を選びます。

## 通常運用のコード更新

**直接のWrangler deployは禁止します。** 既存の確定データを含まないWorkerを配備すると公開JSONが失われます。履歴にある旧R2用設定を復元して配備しないでください。

Workerバンドルの生成には固定のdry-runコマンドを使用します。追加のWranglerオプションは受け付けず、新規出力先だけを指定します。

```powershell
npm run build:worker -- <新規ビルド先>
```

実際の更新は承認・基準版照合・バックアップを行い、既存の署名付き `static-code-cli.mjs` のplan / apply / verifyを使います。応答不明時はapplyを再送せずreceipt / reconcile / verifyで確定状態を照合します。認証・公開カタログ・復旧手順を確認せずに旧Worker版へ戻さないこと。

`/api/preview/static-migration/verify` は名称にmigrationを含みますが、現在もコード更新・バックアップの全静的JSON照合に利用する互換APIです。移行専用の初回配備処理とは分離して維持します。


### 初回移行専用の操作

通常のWorkerでは、初回登録（GET/POST `/api/preview/static-migration/official-bootstrap`）、初回の再同期（POST `/api/preview/static/official-resync`）、初回の認証有効化（POST `/api/preview/static/auth-activation`）は実行しません。旧クライアントにも廃止と分かるよう、候補版は認証前に410を返します。

全件照合 `/api/preview/static-migration/verify`、認証状態のGET、既存の処理結果を確認するreceipt/reconcile、静的バックアップと署名付きコード更新はそのままです。この変更は候補のソースについてのものです。本番Workerの切り替えは別途承認と現行版・復旧版の照合が必要です。

### 実行前に接続先を判定する（No.04）

- **ローカル・CIの確認だけ**なら `npm run build:worker -- <新規出力先>`。これは固定のdry-runで、配備も本番認証も行いません。PagesのPreviewやローカルの `.env.local` を使っていても、運用CLIの接続先が切り替わるわけではありません。
- **現行の運用CLI**では、`static-code-cli.mjs` が接続先をソースに固定しています。名前に `preview` があることを検証環境の根拠にしないでください。`plan` も認証して実際の稼働版を読み、ローカルに計画JSONを作成します。対象のアカウント・Worker・稼働版が意図どおりかを確認できない場合は実行せず、隔離した検証先と合成データを使います。
- 旧 `wrangler.jsonc` は現行と同じWorker名で廃止済みのR2を指定していたため削除しました。復旧確認が必要なら対象と版を読み取りで照合します。

旧プレビュー段階の説明はGit履歴に残っています。そこにある旧deployコマンドや環境設定を現在の運用に流用しないでください。

このガードはリポジトリのnpmコマンドを対象とします。認証済みの端末からWranglerやFirebase CLIを直接起動する操作はソースだけでは禁止できません。本番配備の権限と資格情報は通常の開発環境から分離してください。
