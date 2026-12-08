# ブラウザの最小動作確認

Browser smoke は本番向けのビルドを、ネット接続先と資格情報を分離したテスト用Chromeで確認する。公開側は合成選手を含むランキング、管理側はルートの404相当表示・設定した入口での未ログイン画面・編集画面が出ないことを確認する。390 CSS pxのモバイル幅でもランキングと未ログイン画面が横方向にはみ出さないこと、ログイン欄に名前が付きTabでユーザー名からパスワードに移れることを確認する。公開メニューはEnterで開き、Tabで項目へ移動し、Escで閉じるとメニューボタンにフォーカスが戻ることも確認する。320 CSS pxでは、公開データの更新ボタンが名前付きでヘッダーに収まり、Enterで合成JSONを各1回だけ取り直せることも確認する。管理者ログイン後の保存や公開、他画面のキーボード動作、帳票の印刷はテストするものではない。

CIは[GitHub ActionsのUbuntu 24.04イメージのChrome](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)を利用し、プロダクション依存は追加しない。公開JSONはローカルのテスト用サーバーから返し、ブラウザは外部ホストを名前解決しない。CIに本番資格情報を設定しない。

ローカルの再現には `.github/workflows/browser-smoke.yml` と同じ合成環境変数で `npm run build` を実行し、Chromeをインストールした状態で `npm run test:browser` を実行する。Chromeの実行ファイルは `CHROME_BIN` で上書きできる。出力先の `dist/` はテスト用で、本番配備には使用しない。
