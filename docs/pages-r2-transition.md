# BEYRate: Cloudflare Pages + R2 移行方針

## 確定した構成

- 一般Web・管理WebをCloudflare Pagesへ移行する。
- 公開JSONもPagesの静的ファイルとして配信する。**閲覧でWorkerを実行しない。**
- R2は大会単位の正本・暗号化済み詳細対戦データ・変更履歴の保管先とする。
- **送信・公開時だけ**Workerを呼び出し、Firebase IDトークン・権限・大会所有者・更新リビジョンを検証する。
- 管理者ログインはFirebase AuthenticationのユーザーID/パスワードを継続する。
- 編集・下書きはFirestore、レート計算と公開JSON生成・暗号化はブラウザで実行する。
- Firebase HostingへのGoogle OAuth公開認可は、新公開APIを検証してから廃止する。
- 旧Firebase Hosting、Firestore原本、旧R2 v1、既存Actionsは移行検証完了まで停止・削除しない。

**注意:** PagesはR2を直接マウントする仕組みではない。R2の保存後、Pagesへ別途デプロイする必要がある。書き込みWorker→R2の確定後、Pagesのビルド/デプロイを起動・検証する処理と公開待ち状態の管理は未実装。

## データ整合性・履歴管理

- 大会単位で不変のリビジョンをR2へ保存し、公開版の切替は楽観的排他制御にする。
- Pagesのデプロイ履歴は**表示のロールバック**には利用できるが、R2の正本履歴を代替しない。
- サーバーはブラウザの計算結果を無条件に信頼しない。管理者の操作範囲・データ形式・版の整合性を検査する。
- データの公開途中で失敗した場合は旧Pagesデプロイを維持し、R2正本とPages公開版の差分を再同期可能にする。

## 初回Pagesデプロイを慎重に行う理由

R2へ配置済みの3ファイルはSHA-256照合済み。

- `beyrate-tournament-data/data/seasons/legacy.json`
- `beyrate-tournament-data/data/seasons/legacy-rating-snapshots.json`
- `beyrate-battle-analysis/data/battle-analysis/batches.v2.json`

**ハッシュ一致は公開安全性の証明ではない。** 移行スナップショットにはレート状態やIDが含まれる。公開JSONに残してよいデータだけか、フィールド単位で審査するまでPagesへアップロードしない。秘密鍵、サービスアカウント、Firestore平文バックアップも配置しない。

## ローカルステージ作成（Cloudflareを一切変更しない）

`scripts/prepare-pages-data.mjs` は、移行マニフェスト・SHA-256・バイト数・JSON構造が一致する場合に限り、3つのJSONを出力先へコピーする。出力先が既存なら停止する。これは**ローカルの配信候補作成**であって公開承認ではない。

```powershell
node .\scripts\prepare-pages-data.mjs `
  --manifest "C:\beyrate-backup\r2-migration-manifest.json" `
  --season "$HOME\Downloads\beyrate-migration-preview\season-legacy.json" `
  --snapshots "$HOME\Downloads\beyrate-migration-snapshot-preview\legacy-rating-snapshots.json" `
  --battle "C:\beyrate-backup\battle-analysis-migration-v2\converted\batches.v2.json" `
  --out "C:\beyrate-backup\pages-data-preview-v1"
```

```powershell
node --test .\scripts\test\prepare-pages-data.test.mjs
npm run build
npm test
```

## 未実装・実施待ちの工程

1. Pagesへ公開Web・管理Webを**別プロジェクト**としてデプロイし、認証、Firestore Rules、ルーティングを検証する。
2. 上記3ファイルの公開可能項目を監査し、データ用Pagesプロジェクトの初期デプロイを準備する。
3. R2の不変リビジョン・競合防止・WorkerのFirebase IDトークン検証・管理者権限確認を実装する。
4. R2更新とPagesの静的デプロイを非同期に連携し、リトライ・公開状態・ロールバックを実装する。
5. Google OAuthでFirebase Hostingへ直接公開する現行`hostingPublisher.ts`を、新公開APIへ段階移行する。
6. 大会7件・309試合・39選手、詳細対戦15投稿・750シュートをPages側の配信で照合する。
7. 旧`web.app` URLをまず302で転送し、新環境の安定稼働確認後に恒久リダイレクトを検討する。

**既存PR #18の`cloudflare/migration-preview` Workerは旧案の読み取り専用Workerであり、デプロイしない。**
`publish-battle-analysis-v2.yml` の新定期同期も切替前には有効化しない。

## Pagesのプロジェクト選択

Cloudflare PagesのDirect Uploadは後からGit連携へ切り替えられない。サイト本体はGit連携を推奨。データ専用Pagesの自動デプロイ方式を確定するまでは、運用プロジェクトをDirect Uploadで作成しない。
