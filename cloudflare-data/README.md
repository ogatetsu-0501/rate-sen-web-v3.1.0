# BEYRate Data Worker

**現在の切替手順は [Cloudflare切替手順](../docs/CLOUDFLARE_CUTOVER_RUNBOOK.md) を参照。以下は旧R2プレビュー段階の履歴であり、旧deployコマンドをそのまま実行しないこと。**

## 旧プレビュー段階1（履歴）

## 目的

- **本番はFirebase Hosting版**。Cloudflare Pages版は移行テスト用です。
- 既存の公開用Firebase Hosting、既存R2オブジェクト、詳細対戦分析用R2は変更しません。
- 管理者のブラウザが計算した大会・Rating/RD・公開統計を、認証付きWorker経由でR2へ安全に受け取るための土台です。
- R2への保存先は `preview/snapshots/<UUID>.json` に限定します。既存の `data/seasons/*` は読み書きしません。
- 今回の段階では、**Static Assetsのプログラム的な再デプロイは未実装**です。R2保存だけで `/data/*` は更新されません。

## API

- `GET /api/health`：公開ヘルスチェック（mode: preview）
- `POST /api/preview/snapshots`：管理者IDトークンでスナップショット保存
- `GET /api/preview/snapshots/:uuid`：作成者またはスーパー管理者のみ取得
- `GET /api/preview/snapshots/:uuid/statistics`：管理者端末で計算した統計を再計算せず取得
- `GET /data/health.json`：Workers Static Assetsで静的配信

## 認証

`Authorization: Bearer <Firebase ID token>` を必須とします。GoogleのJWK公開鍵でRS256署名、issuer、audience、有効期間を検証したうえで、Firestore REST APIから自分の `control-users/<uid>` を取得し、管理者の有効状態を確認します。R2のトークンはブラウザへ渡しません。

## ローカル検証

```powershell
node --test .\cloudflare-data\test\validate.test.mjs
```

## プレビューデプロイの準備

Cloudflareアカウントへの認証済みWranglerが必要です。**下記は手動操作用で、このPRのマージや通常のCIでは実行しません**。

```powershell
npx wrangler deploy --config cloudflare-data/wrangler.jsonc
```

`beyrate-data-preview` の専用Workerを作成します。既存の `beyrate.pages.dev` や `beyrate-admin.pages.dev` の設定は変更しません。検証用のR2バケットとして既存バケットをバインドしますが、APIの書込み先は `preview/snapshots/` に限定しています。

## 次の段階（未実装）

1. 既存7大会のローカルバックアップから合成・照合用のデータを生成し、実際の型に合わせる。
2. 管理画面から `/api/preview/snapshots` を呼ぶ保存UIを追加する。
3. Cloudflare Static Assets Direct Upload APIによる差分アップロードと、現在のAPIコード・バインディングを保全したバージョン切替を実装・検証する。
4. 公開JSONの全ファイル整合性、暗号化済み `private-data`、管理画面復元、複数管理者の競合を検証する。
5. Cloudflare Pages版だけデータ取得先を変更し、Firebase Hosting版との結果一致を確認する。

公式仕様: https://developers.cloudflare.com/workers/static-assets/direct-upload/

## 現在の追加実装（PR #24・ローカル/CI検証）

- `buildPreviewPublicCatalog()`: 複数大会を開催日順の一覧と大会別JSONに変換します。重複ID・空集合は拒否します。
- 公開サイト: v2の `asset-path` がある大会を個別取得。未指定のv1は従来の月別JSONを取得します。
- ログイン後の分析: v2大会別AES-GCMを復号。v1・v2が混ざっても読み込みます。
- Cloudflare管理画面: `VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL` が設定された場合にだけ、「検証用R2に確定大会を保存（非公開）」を表示します。
- プレビュー保存は `preview/snapshots/<UUID>.json` への追加だけであり、`data/*` のStatic Assetsや既存のFirebase Hostingは更新しません。

### Cloudflare管理画面のプレビュー接続

Cloudflare版管理画面のビルド環境にのみ、次を設定してください。

```dotenv
VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL=https://<デプロイ済みのbeyrate-data-previewのホスト名>
```

Workerを未デプロイのままボタンを押しても保存は成功しません。
大会の確定・最新統計生成・選手のFirestore反映が済んだ状態で操作してください。
各大会につき管理者端末のレート状態・統計が一緒に送られ、検証用R2に保存されます。
API応答にはUUIDとオブジェクトキーが返りますが、**公開用JSONへの自動反映はまだ行いません**。

### 次に必須の検証

1. 既存7大会の全フィールドと公開サイト・管理側の復元可能性を照合する。
2. WorkerによるStatic Assets Direct Uploadの版管理・差分登録・デプロイ失敗時の復元を実装する。
3. Worker APIの大会単位権限、同時編集・競合制御、更新履歴を実装する。
4. 本番から切り離したCloudflare版で7大会・309試合の一致、ログイン、統計、再公開を検証する。

**PR #24はDraftのまま**にし、Firebase Hosting正式版や旧R2オブジェクトの上書きは行いません。
