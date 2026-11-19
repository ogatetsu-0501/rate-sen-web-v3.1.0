# Firebase Hosting → Cloudflare Pages のパスワード自動入力引き継ぎ

## 対象と制約

Firebase Authenticationのセッションは引き継ぎません。Googleパスワードマネージャーの保存済みID・パスワードを新ドメインでも候補表示するための **Digital Asset Links (DAL)** のみ設定します。

- 旧一般サイト: `https://beyrate-prod.web.app`
- 新一般サイト: `https://beyrate.pages.dev`
- 旧管理者サイト: `https://xaac9ba29c3824691b39e.web.app`
- 新管理者サイト: `https://beyrate-admin.pages.dev`。管理サイト用Pagesプロジェクト作成済み。

一般サイトと管理者サイトは、用途が異なるため別々の認証情報共有グループにします。旧管理者サイトのホスト名は公開DALファイルを通じて参照可能ですが、秘密の管理者入口パスは含めません。ログイン権限は従来のFirebase Authentication/Firestore Rulesで強制します。

## 実装と安全性

- `apps/public-web/public/assetlinks.json` は旧一般サイトと新一般サイトの双方向宣言です。
- `apps/workspace-web/public/assetlinks.json` は旧管理者サイトと新管理者Pagesサイトの2件を相互宣言します。実際のパスワード共有は **両方の本番URLに反映した後** に検証します。
- Viteの`public`に置いた`assetlinks.json`は`dist/public/assetlinks.json`や`dist/workspace/assetlinks.json`へコピーされます。
- Firebase Hostingは`/.well-known/assetlinks.json`を`/assetlinks.json`へ内部リライトします。Firebaseの自動生成で`[]`が返るのを避けるため`appAssociation: NONE`を指定し、`**/.*`の除外は維持します。
- Cloudflare Pagesは`_redirects`の **200 rewrite** によって同じURLで配信します。ブラウザに表示されるURLは`/.well-known/assetlinks.json`のままです。
- Firebase Hosting本番へ直ちに適用せず、PRのテスト後に作業ブランチをチェックアウトしてプレビューへ先行デプロイします。

## Windows PowerShellでの確認

すでに同じリポジトリを別ブランチでclone済みなら、新しくフォルダを作らずに次を実行します。

```powershell
cd "$HOME\Downloads\beyrate-r2-migration"
git status --short
git fetch origin
git switch --track origin/feat/credential-sharing-hosting-pages
npm ci
npm run build
npm test
node --test .\scripts\test\credential-sharing-hosting.test.mjs
```

※`git status`に未コミット変更があれば`git switch`前に作業を中断して状態を確認してください。

ビルド後は配信用ファイルがあるかを調べます。

```powershell
Test-Path .\dist\public\assetlinks.json
Test-Path .\dist\workspace\assetlinks.json
Test-Path .\dist\public\_redirects
Test-Path .\dist\workspace\_redirects
```

## Firebase Hostingのプレビュー

まずFirebaseプロジェクトとターゲットを調べてください（本番への書き込みはありません）。

```powershell
npx firebase use
npx firebase hosting:sites:list --project beyrate-prod
```

ローカルに適切な`.firebaserc`のターゲット設定があることを確認し、本番ではなく各サイトのプレビューチャンネルへデプロイします。

```powershell
npx firebase hosting:channel:deploy credential-sharing --only public-site --project beyrate-prod
npx firebase hosting:channel:deploy credential-sharing --only workspace-site --project beyrate-prod
```

プレビューURLはCLI出力から取得します。URLが生成されたら、レスポンスがHTMLではなくJSONになっていることを確認します。

```powershell
Invoke-WebRequest -Uri "https://<preview-url>/.well-known/assetlinks.json" -UseBasicParsing
```

**注意:** Firebase CLIのプレビューデプロイでは、`--only`に`hosting:`を付けず、ターゲット名だけを渡します。これはFirebase公式の複数Hostingサイト向けコマンドです。プレビューでHTTP応答を確認した後、本番ドメインでも改めて検証します。

## 本番へ反映する場合

両方のプレビューで正常応答を確認してから実施します。Chromeのパスワード候補表示は双方の本番URLで配信した後で検証します。

```powershell
npx firebase deploy --only hosting:public-site,hosting:workspace-site --project beyrate-prod
```

Firebase Hostingの更新は自動ではありません。GitHubブランチを作成/Pagesへプレビュー展開する操作とは別です。後で旧URLをリダイレクトする場合も `/.well-known/assetlinks.json` へのアクセスを先に除外してください。

Google公式ドキュメント:
- https://developers.google.com/identity/authentication/samples/example-multiple-websites
- https://developer.chrome.com/docs/identity/seamless-credential-sharing
