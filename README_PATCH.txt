BEYRate v5.4.4 印刷修正パッチ

v5.4.3 適用済みプロジェクト向けです。
プロジェクトルートへ、このZIP内の apps / package.json / package-lock.json / CHANGELOG.md を同じ階層で上書きしてください。

修正内容:
1. A4横を数値で 297mm x 210mm と指定。
2. 帳票を 296mm x 209mm にして各辺0.5mmの安全域を確保。
3. html/body の 297mm 固定幅を解除し、PDFドライバの横方向ページ分割を防止。
4. 1リーグごとの改ページを維持し、2リーグなら2ページになるよう修正。
5. 得失点欄 ( - ) の表示領域をセル横幅100%・セル縦幅50%に変更。
6. SVG viewBoxと文字サイズを調整し、( - ) 自体が表示領域いっぱい近くまで拡大するよう修正。

確認コマンド:
  npm run verify:source
  npm test
  npm run lint
  npm run build
  npm run dev:workspace
