# 詳細対戦分析のJSON公開運用

## 構成

- 入力1〜49件はブラウザの下書きに保存し、50〜500件をFirestoreの `battle-analysis-batches` に送信します。
- GitHub Actionsが15分おきに投稿を回収し、既存の公開JSONとバッチIDで統合します。
- 公開JSONは大会用の `private-config/private-data` 鍵でAES-256-GCM暗号化します。Firebase Authの有効なログインユーザーが復号できます。
- R2へ反映後、公開URLでSHA-256を照合します。検証できた場合だけ取り込み済みFirestore文書を削除します。
- 投稿が0件でも、既存の公開JSONに含まれる過去の履歴は保持します。
- 送信済みの自分の投稿はカスタムを選び直さず、履歴選択欄から50件以上の各結果を閲覧できます。

## 初回セットアップ

Cloudflare R2のバケットと、読み取り専用の公開ドメインを用意します。オブジェクトの実パスは `/data/battle-analysis/batches.json` です。このバケットには暗号化済みの分析JSONだけを置きます。

GitHub Repository Variables:
- `FIREBASE_PROJECT_ID`：FirebaseプロジェクトID
- `BATTLE_ANALYSIS_PUBLIC_URL`：`https://<R2公開ホスト>/data/battle-analysis/batches.json`
- `BATTLE_ANALYSIS_R2_BUCKET`：R2バケット名
- `BATTLE_ANALYSIS_SYNC_ENABLED`：準備が整ってから `true` にする

GitHub Repository Secrets:
- `FIREBASE_SERVICE_ACCOUNT_JSON`：Firestore文書の読み取り・削除権限を持つサービスアカウントJSON
- `CLOUDFLARE_ACCOUNT_ID`：CloudflareアカウントID
- `CLOUDFLARE_API_TOKEN`：対象R2バケットへのオブジェクト書き込み権限を持つAPIトークン

公開サイトのビルド環境:
- `VITE_BATTLE_ANALYSIS_DATA_BASE_URL`：上記R2公開ホストのオリジン。大会用の `VITE_DATA_SITE_BASE_URL` は変更しません。

Webアプリから別オリジンのR2 JSONを取得するため、R2バケットに公開サイトのオリジンを許可するCORS GETポリシーを設定します。公開JSONは `Cache-Control: no-store` でアップロードします。

## 切り替え手順

1. Cloudflare R2のバケットと公開ドメイン・CORS・認証情報を構成します。
2. `BATTLE_ANALYSIS_SYNC_ENABLED` はまだ設定せず、GitHub Actionsの `Publish battle-analysis JSON` を手動実行します。
3. Actionsの `Prepare` / `Upload` / `Verify` / `Delete` がすべて成功したことを確認します。
4. 公開JSONを復号でき、実際の送信済み50件を閲覧できるか確認します。
5. `BATTLE_ANALYSIS_SYNC_ENABLED=true` とし、15分間隔の自動公開を有効にします。

途中で失敗した場合、検証前のFirestore文書は削除されません。再実行はバッチID単位で冪等です。

## 注意点

- GitHub Actionsで公開データが初めて生成されるまでは、JSONの404を許容し、Firestoreの従来データを使用します。
- ブラウザ用の暗号鍵は、既存の有効ログインユーザーにも参照可能です。スーパー管理者専用の暗号化ではありません。
- Firestoreの元データを削除する前に、Cloudflareへの反映確認が必要です。
- 公開JSONを失った場合、元データは既に削除済みの場合があります。R2のバージョン管理・バックアップを別途有効にしてください。
- このPRは設定やデプロイを実行しません。リポジトリ側のSecretsやCloudflare側の変更は管理者の作業が必要です。

## 年度レート

2027年4月1日以降、毎年4月の最初の確定大会で新シーズンへ切り替えます。過去の2026年計算方式は残し、新シーズンは参加者のみを計算して不参加RDを30日単位、係数0.8で加算します。
