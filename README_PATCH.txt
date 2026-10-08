rate-sen-web v5.5.15 -> ベイ登録任意化パッチ

対象:
  GitHub最終コミット 0eca7597845d36e23a39dcd50a523a660ff42687 の v5.5.15

実装内容:
  1. ベイ登録が0件でも試合結果を入力できる
  2. ベイ登録が0件でも大会を確定できる
  3. 大会確定時の順位・レート再計算は従来どおり実行する
  4. 採用ベイは管理者ページの「ベイ登録」から後で登録できる
  5. 大会作成後・大会を開いた時は結果入力画面へ進む
  6. ベイ登録画面からも未登録のまま結果入力へ進める

適用方法:
  このZIPの中身を、手元のGit最終 v5.5.15 のルートへ上書きしてください。

確認:
  - TypeScript: tsc --noEmit 成功
  - Source boundary verification: 成功
  - Vitest/build: 実行環境のLinux用 rolldown native binding不足により、この環境では起動不可
    （Windows側で npm install 後に npm test / npm run build を実行してください）

バージョン番号:
  package.json / package-lock.json は変更していません。
  動作確認後に v5.5.16 とする場合:
    npm version 5.5.16 --no-git-tag-version
