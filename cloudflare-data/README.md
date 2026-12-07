# BEYRate Data Worker

## 現行の運用候補

Cloudflare Worker Static Assetsから確定済みJSONを配信し、管理者のブラウザで計算した更新をWorkerの認可・照合とDurable Objectsの排他制御を通して確定します。Firebase Authと現行のFirestore下書き・認証原本は維持します。

- 通常Worker入口: `static-entry.mjs`
- 通常Worker設定: `wrangler.static.jsonc`（ビルド検証専用）
- 旧R2互換入口: `entry.mjs` / `wrangler.jsonc`（実装は `legacy/worker.mjs`。移行・履歴用。通常運用では使用しない）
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

## 通常運用のコード更新

**直接のWrangler deployは禁止します。** 既存の確定データを含まないWorkerを配備すると公開JSONが失われます。旧R2用設定でも通常運用用設定でも同じです。

Workerバンドルの生成には次のdry-runだけを使用します。

```powershell
npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.static.jsonc --dry-run --outdir <新規ビルド先>
```

実際の更新は承認・基準版照合・バックアップを行い、既存の署名付き `static-code-cli.mjs` のplan / apply / verifyを使います。応答不明時はapplyを再送せずreceipt / reconcile / verifyで確定状態を照合します。認証・公開カタログ・復旧手順を確認せずに旧Worker版へ戻さないこと。

`/api/preview/static-migration/verify` は名称にmigrationを含みますが、現在もコード更新・バックアップの全静的JSON照合に利用する互換APIです。移行専用の初回配備処理とは分離して維持します。

旧プレビュー段階の説明はGit履歴に残っています。そこにある旧deployコマンドや環境設定を現在の運用に流用しないでください。
