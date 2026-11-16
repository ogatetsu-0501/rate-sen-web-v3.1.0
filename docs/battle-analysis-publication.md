# BEYRate 詳細対戦分析：暗号化JSONへの移行

## 目的と保存構成

- 1〜49件の入力はブラウザの下書きに保持し、50〜500件をFirestoreの `battle-analysis-batches` に送信します。
- GitHub ActionsでFirestoreの待機投稿と既存の公開JSONを投稿IDで統合し、AES-256-GCMで暗号化してR2に保存します。
- 公開済みJSONはCloudflare Workers（読み取り専用）から配信します。利用者はログイン後、本人以外も含む全投稿を「登録データ一覧」のカードから閲覧できます。
- 公開時にFirestoreの元データは **一切削除しません**。別途、確認と承認を伴う手動処理でのみ削除できます。

## 今回設定済みの環境

- Firebase project: `beyrate-prod`
- Cloudflare R2 bucket: `beyrate-battle-analysis`
- Cloudflare Worker: `https://beyrate-analysis.ogatetsushop.workers.dev`
- 配信URL: `https://beyrate-analysis.ogatetsushop.workers.dev/data/battle-analysis/batches.json`
- R2 object key: `data/battle-analysis/batches.json`
- Worker binding: `BATTLE_ANALYSIS_BUCKET`

R2公開開発URLや独自ドメインの購入は不要です。公開サイト向けCORSはWorker側で `https://beyrate-prod.web.app` を許可します。

## GitHub Actionsの設定

Repository Secrets（値はGitHubにのみ保存）:

- `FIREBASE_SERVICE_ACCOUNT_JSON`: Firestoreへのアクセス用サービスアカウントJSON全体
- `CLOUDFLARE_ACCOUNT_ID`: CloudflareアカウントID
- `CLOUDFLARE_API_TOKEN`: WranglerからR2へ書き込むためのCloudflare APIトークン

Repository Variables:

- `FIREBASE_PROJECT_ID`: `beyrate-prod`
- `BATTLE_ANALYSIS_R2_BUCKET`: `beyrate-battle-analysis`
- `BATTLE_ANALYSIS_PUBLIC_URL`: 上述のWorker公開URL全体
- `BATTLE_ANALYSIS_SYNC_ENABLED`: **初回の検証が済むまで未設定**、定期公開を開始するときだけ `true`

公開Webのビルド環境:

- `VITE_BATTLE_ANALYSIS_DATA_BASE_URL=https://beyrate-analysis.ogatetsushop.workers.dev`

Firebase Hostingの `VITE_DATA_SITE_BASE_URL` とは独立しています。Webアプリがまだ新設定でビルドされていない場合は、既存Firestore読込を継続します。

## 初回公開の手順（Firestore削除なし）

1. **Draft PR #16のCIがすべて成功**していることを確認します。
2. GitHubの `workflow_dispatch` はワークフローファイルがデフォルトブランチにある必要があるため、レビュー後にPRをマージします。マージ前はActions画面から本番手動実行できません。
3. 変数 `BATTLE_ANALYSIS_SYNC_ENABLED` は未設定のままにします。定期更新は実行されません。
4. GitHub Actionsから **Publish battle-analysis JSON** を手動実行します。
5. `Test` → `Prepare` → `Upload` → `Verify` の順に成功したことを確認します。投稿がない、または変更がなければR2へのアップロードを省略します。
6. Actionsのアーティファクト `battle-analysis-publish-manifest` にある `sha256`, `batch-count`, `pending-count` を確認します。
7. Workerの公開URLがHTTP 200で、暗号化JSONが返り、ログイン後の一覧が実際の投稿件数・フィニッシュ割合を表示することを確認します。
8. **初回はここで終了**。Firestoreの元投稿はそのまま保持されます。

失敗した場合はFirestoreを保持し、ログを見て再実行します。Workerの公開URLが404なら、まだJSONがアップロードされていません。

## 自動更新の開始

投稿内容が正しく表示されることを確認したあとに `BATTLE_ANALYSIS_SYNC_ENABLED=true` を設定します。

通常の公開ワークフローは **毎時17分に1回**、1時間間隔で起動します。変更がなければR2へ再アップロードしません。GitHub Actionsの無料枠、Cloudflare Workersの実行上限などは使用量を確認してください。

## Firestoreの元データの削除（独立した手動承認）

**初回公開で実行する必要はありません。** 公開JSONの保全ができた後、別の合意を得て実施します。

1. 公開ワークフローの `manifest.json` の `sha256` と、Worker配信JSONのSHA-256を確認します。
2. GitHub Actionsで **Cleanup verified battle-analysis Firestore data** を選びます。
3. 確認欄 `confirmation` に `DELETE_VERIFIED_BATTLE_ANALYSIS` と入力します。
4. `published_sha256` に確認した64文字のSHA-256を入力して手動実行します。
5. 削除前に公開JSONを復号・検証し、Firestoreと一致した投稿だけを削除します。投稿IDが一致しない新規データは削除しません。
6. 同一投稿が更新されている場合、内容比較とFirestoreの `updateTime` 事前条件により削除を中止します。

公開・削除の2ワークフローは同じconcurrencyグループで直列実行します。FireStoreを削除した後の完全復旧には、公開JSONのバックアップやR2バージョニングが必要です。

## 安全上の注意

- Firestoreサービスアカウントの `Cloud Datastore ユーザー` はプロジェクト内の他のFirestoreデータにもアクセスできるため、秘密鍵をコードやチャットに貼らないでください。
- 公開JSONは暗号化済みですが、既存の鍵はログインユーザーが取得可能な構成です。他の登録者の対戦データを表示する仕様に合わせたものです。
- GitHub Actionsのログやアーティファクトに秘密鍵・復号鍵・平文の全投稿を出力しないでください。
- 公開処理を手動・定期で動かしてもFirestoreを削除しないため、意図しない元データ消失はありません。

## 年度レート

2027年4月1日から4月始まりの新シーズンに移行します。2026年の計算方式はそのまま残し、2027年4月以降は参加者だけの大会更新と30日基準0.8倍のRD不参加増加を使用します。
