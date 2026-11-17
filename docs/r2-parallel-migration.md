# BEYRate R2並行移行：安全な切り替え

## 実装範囲と未完了の事項

大会7件のシーズンJSONと詳細対戦分析の投稿別暗号化v2を、旧ファイルとは別のR2キーで並行配信します。旧Firebase Hostingデータ、旧R2 v1、Firestoreの原本は一切削除しません。

今回のブランチは読み取り・事前検証・ステージングアップロードの実装です。管理画面の新規大会保存→R2公開、詳細分析の新投稿→v2継続同期は、初期状態で無効な専用GitHub Actionsとして実装しています（初回検証後に有効化）。よって本番の旧公開フローを停止しないでください。

R2の新しいキー:
- 大会: data/seasons/legacy.json
- 大会のRD復元結果: data/seasons/legacy-rating-snapshots.json
- 詳細分析: data/battle-analysis/batches.v2.json

大会用バケット名 beyrate-tournament-data は提案名であり、既存バケットとして確認できたわけではありません。Cloudflareのダッシュボードで確認・作成し、Workerのwrangler.tomlのbucket_nameを合わせてください。
詳細分析は既存の beyrate-battle-analysis バケットに新キーを作ります。旧data/battle-analysis/batches.jsonは上書きしません。

## 1. 書き込まずにローカル検証

以下はWindows PowerShellでの例です。大会JSONとスナップショットの入力パスは、実際の作成場所へ置き換えてください。

    node .\scripts\stage-r2-migration.mjs --season "C:\beyrate-backup\season-legacy.json" --snapshots "C:\beyrate-backup\legacy-rating-snapshots.json" --battle "C:\beyrate-backup\battle-analysis-migration-v2\converted\batches.v2.json" --manifest "C:\beyrate-backup\r2-migration-manifest.json"

上記の実行ではR2を更新しません。検証マニフェストに件数・SHA-256・バイト数が記録されます。

## 2. 認証情報を設定して新キーへ配置

Cloudflare API Token と Account IDを環境変数 CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID に設定してください。秘密情報はチャットやGitHubへ貼らないでください。バケット名を確認してから次のコマンドを使用します。

    node .\scripts\stage-r2-migration.mjs --season "C:\beyrate-backup\season-legacy.json" --snapshots "C:\beyrate-backup\legacy-rating-snapshots.json" --battle "C:\beyrate-backup\battle-analysis-migration-v2\converted\batches.v2.json" --manifest "C:\beyrate-backup\r2-migration-manifest.json" --season-bucket "beyrate-tournament-data" --battle-bucket "beyrate-battle-analysis" --execute

--executeを付けた場合だけWranglerが新しいオブジェクトキーへPUTします。ソースデータのバックアップは保持してください。

## 3. 既存Workerとは別名でプレビューWorkerをデプロイ

    npx wrangler@4 deploy --config .\cloudflare\migration-preview\wrangler.toml

このWorkerはGET/HEAD/OPTIONSだけを許可し、R2のキー一覧、平文データ、秘密鍵を公開しません。CORSは https://beyrate-prod.web.app だけを許可します。

## 4. 公開データと元ファイルをハッシュで照合

    node .\scripts\verify-r2-migration.mjs --manifest "C:\beyrate-backup\r2-migration-manifest.json" --url "https://YOUR-PREVIEW-WORKER.workers.dev"

Cloudflareが表示した実際のWorker URLに変更します。3ファイルすべて一致するまで、Webサイトの参照先を変更しないでください。

## 5. サイトの読み込みをテスト環境で試す

公開Webをテスト環境でビルドする際、次の環境変数を使用します。

    VITE_SEASON_DATA_BASE_URL=https://YOUR-PREVIEW-WORKER.workers.dev
    VITE_BATTLE_ANALYSIS_V2_BASE_URL=https://YOUR-PREVIEW-WORKER.workers.dev

未設定なら既存の公開データを使います。

シーズン切替を指定した場合は2027年3月以前の大会詳細を旧シーズンJSONから読み取ります。詳細分析のv2を指定した場合は投稿ごとのAES復号・ID・日時・形式を検証します。投稿は従来どおりFirestoreからも取得し、同一投稿IDは1件として扱います。v2の404や破損ではフォールバックせずエラーにします。

## 6. 本番切替前の必須条件

1. 大会7件・309試合・レート状態39人の検証
2. 詳細対戦分析15投稿・750シュートの照合
3. 新規大会保存と大会JSONのR2継続公開（未実装）を整備し、詳細分析v2専用同期を検証して有効化
4. Firestoreの権限と競合防止のテスト
5. 新URLからの読み出しとバックアウト手順の確認

まだ管理画面の新公開処理は変更していないため、このブランチをそのまま本番全面移行として使わないでください。

## テスト

    npm run build
    npm test
    node --test .\scripts\test\stage-r2-migration.test.mjs .\scripts\test\verify-r2-migration.test.mjs .\cloudflare\migration-preview\test\worker.test.mjs

GitHubのValidateワークフローでも移行ツール・Workerのテストを実施します。


## 7. 詳細対戦分析v2の増分公開

新しく追加したGitHub Actions: .github/workflows/publish-battle-analysis-v2.yml

設定:
- Repository Variables: BATTLE_ANALYSIS_V2_PUBLIC_URL に、プレビューWorkerの /data/battle-analysis/batches.v2.json まで含むHTTPS URLを設定
- Repository Variables: BATTLE_ANALYSIS_V2_SYNC_ENABLED は、初回の動作検証が終わるまで未設定
- 既存のFIREBASE_PROJECT_ID、BATTLE_ANALYSIS_R2_BUCKET（beyrate-battle-analysis）、FIREBASE_SERVICE_ACCOUNT_JSON、CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_TOKEN を再利用

初期のbatches.v2.jsonを配置し、Workerから正しく読み込める状態になってから、Actionsの Publish battle-analysis v2 JSON を手動実行してください。既存v2の暗号文を維持して新規Firestore投稿のみ追加し、アップロード後にハッシュ・復号・件数を検証します。

テスト完了後に BATTLE_ANALYSIS_V2_SYNC_ENABLED=true を設定すると、毎時31分に投稿同期が始まります。旧v1の毎時17分の公開処理とはキーを分離しています。Firestore投稿は公開後も削除されません。

**大会データのR2公開ワークフローは別途必要**です。新しいシーズンJSONに大会を追記・修正する処理ができるまでは、VITE_SEASON_DATA_BASE_URLを本番へ設定しないでください。
