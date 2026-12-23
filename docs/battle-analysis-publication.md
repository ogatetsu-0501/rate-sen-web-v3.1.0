# BEYRate 詳細対戦分析：暗号化JSONへの移行

## 現行方式と旧同期の廃止

- 詳細対戦の投稿・配信は現行のCloudflare WorkerとWorkers Static Assetsを利用します。配信先は `/data/battle-analysis/index.json` と月別の暗号化JSONです。
- 旧方式では投稿をFirestoreの `battle-analysis-batches` に保存し、GitHub Actionsが暗号化JSONをR2の `data/battle-analysis/batches.json` へ同期していました。この定期・手動同期と、照合済み旧投稿を削除する手動ワークフローは廃止しました。
- 廃止の対象は旧投稿の保存・配信経路です。現行の認証・復号に必要な鍵の参照は引き続き必要です。

## 年度レート

2027年4月1日から4月始まりの新シーズンに移行します。2026年の計算方式はそのまま残し、2027年4月以降は参加者だけの大会更新と30日基準0.8倍のRD不参加増加を使用します。

## 中間方式（移行履歴）

Static Assetsの前には、R2の `data/battle-analysis/v3/batches/<batch-id>.json` に投稿ごとの暗号化JSONを保存し、`data/battle-analysis/v3/index.json` で一覧を管理する方式がありました。以下の照合では、この形式と旧Firestore・旧R2アーカイブを移行元として扱います。現行運用でこれらへの書き込みを再開する必要はありません。

## Static Assets移行時の全件照合

- スーパー管理者専用 `POST /api/preview/static-migration/dry-run` に大会・選手・詳細対戦の全件移行検証を統合。
- 旧R2 `data/battle-analysis/batches.json` (v1)、`data/battle-analysis/batches.v2.json` (v2)、`data/battle-analysis/v3/index.json` と投稿別原本、Firestore投稿を取得し、同一IDの完全一致だけ統合。v3一覧にない原本も回収し件数を報告する。
- v2は投稿ごとの暗号文に完全なv1投稿が入る形式を検証する。実データの暗号化形式・オブジェクトキーが異なれば移行を中止し、実物に合わせて調整する。アーカイブ欠落は明示的に報告し、切替前にバックアップとの照合が必要。
- 新形式の保存先は `/data/battle-analysis/index.json` と月別投稿JSON。旧R2のv3方式は移行元に限定。dry-runはR2・Firestore・DO・配信へ書き込まない。
