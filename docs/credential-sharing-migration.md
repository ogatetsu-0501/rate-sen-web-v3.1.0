# Firebase Hosting → Cloudflare Pages のパスワード自動入力引き継ぎ

> **ドメイン移行時の認証情報共有設定の記録です。** 現行の確認は読み取り・ローカル検証に限ります。旧Firebase Hostingを通常の更新や検証目的で再配備しないでください。DALや既存の転送設定を変更するには、対象と影響を別途確認し、承認を得ます。

## 対象と制約

Firebase Authenticationのセッションは引き継ぎません。Googleパスワードマネージャーの保存済みID・パスワードを新ドメインでも候補表示するための **Digital Asset Links (DAL)** のみ設定します。

- 旧一般サイト: `https://beyrate-prod.web.app`
- 新一般サイト: `https://beyrate.pages.dev`
- 旧管理者サイト: `https://xaac9ba29c3824691b39e.web.app`
- 新管理者サイト: `https://beyrate-admin.pages.dev`。管理サイト用Pagesプロジェクト作成済み。

一般サイトと管理者サイトでは同じFirebase AuthenticationのログインID（内部でメールへ変換）とパスワードを使うため、4つのドメインを1つの認証情報共有グループにします。旧管理者サイトのホスト名は公開DALファイルを通じて参照可能ですが、秘密の管理者入口パスは含めません。管理者アクセスは従来のFirebase AuthenticationとFirestoreの役割判定・Security Rulesで制御します。パスワード候補の共有は権限付与やFirebase認証セッション共有を意味しません。

## 実装と安全性

- `apps/public-web/public/assetlinks.json` は一般・管理を含む4ドメインを宣言します。
- `apps/workspace-web/public/assetlinks.json` も同じ4ドメインを宣言します。実際のパスワード共有は **4つの本番URLすべてに反映した後** に検証します。
- Viteの`public`に置いた`assetlinks.json`は`dist/public/assetlinks.json`や`dist/workspace/assetlinks.json`へコピーされます。
- 移行時の `firebase.json` では、Firebase Hosting が `/.well-known/assetlinks.json`を`/assetlinks.json`へ内部リライトします。Firebaseの自動生成で`[]`が返るのを避けるため`appAssociation: NONE`を指定し、`**/.*`の除外は維持します。
- Cloudflare Pagesは`_redirects`の **200 rewrite** によって同じURLで配信します。ブラウザに表示されるURLは`/.well-known/assetlinks.json`のままです。
- 移行時には既存2サイトの設定を4ドメインに拡張するため、Firebase Hostingのプレビューチャンネルを使いました。これは移行時の手順であり、現行の更新経路ではありません。

## 現行の確認手順（読み取り・ローカルのみ）

1. 対象のコミットを確認し、既存の編集中ファイルを上書きしない別のチェックアウトで `npm run build` と `node --test scripts/test/credential-sharing-hosting.test.mjs` を実行する。
2. ビルド結果の `dist/public` と `dist/workspace` に、それぞれ `assetlinks.json` と `_redirects` があることを確認する。この確認はローカルの成果物が対象で、実際の配信を証明しない。
3. 実際の配信を確認する場合は、既存の許可されたURLで `/.well-known/assetlinks.json` を読み取り、期待するステータス・JSON形式・宣言の対応を照合する。転送やHTMLが返る場合も、旧サイトを再配備して直そうとせず、観測結果だけを記録する。

## 旧公開手順を使わない

リポジトリに残っている `firebase.json` の Hosting 項目は旧アプリ用で、現在の旧URL転送を再現する設定ではありません。これを使った再配備は、既存の転送を置き換えて配布済みQRを壊すおそれがあります。旧サイトの本番・プレビューとも、この文書から配備しません。

- **維持するもの:** 配布済みQRの旧URLと転送、既存のDALの応答、Firebase Auth、Firestoreの下書きとルール。旧Hostingのアプリ配備停止とは別扱いです。
- **撤去前に確認するもの:** Firebase Hosting上の現行リリースと転送、実際に配布したQRのパス・クエリ、旧公開に依存する運用手順の有無。ソースや公開トップの確認だけで全QRの動作を保証しません。
- **現行の手順:** [旧経路の整理](LEGACY_CODE_RETIREMENT.md#配布済みqrの旧urlは維持する)と[本番の運用・復旧](PRODUCTION_BRANCH_HANDOFF.md)を参照してください。

Google公式ドキュメント:
- https://developers.google.com/identity/authentication/samples/example-multiple-websites
- https://developer.chrome.com/docs/identity/seamless-credential-sharing
