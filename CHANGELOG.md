# 対戦順レスポンシブ幅パッチ

## 変更内容
- 対戦順の列を固定 `250px` / `72mm` で確保する実装を廃止
- CSS Grid の `max-content` を使い、対戦行の内容に必要な幅だけ確保
- 対戦行は `試合番号 + A + vs + B` の内容幅でレイアウト
- 「対戦順」と「○試合」は縦配置に変更し、見出しが右列を不必要に広げないよう調整
- 右列が縮んだ分、総当たり表が自動的に広がる
- 公開版・管理者版、画面・印刷の両方を同じ方針に統一

## 変更ファイル
- `apps/workspace-web/src/styles.css`
- `apps/public-web/src/features/tools/styles.css`
