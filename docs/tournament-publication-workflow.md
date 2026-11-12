# 大会情報保存・公開情報更新・自動統計生成

## 運営者の操作

- 「大会作成」：Firestoreに大会ID別の管理用原稿を登録する。一般公開JSONには載せない。
- 「大会情報を保存」：フォームの未保存入力・試合結果・ベイデータを管理用原稿の `saved` に保存する。`published` を変更しない。確定していなくても保存できる。
- 「大会結果を確定」：管理用の `saved.tournament.finalized-at` をセットする。これだけでは公開しない。
- 「公開情報を更新」：**手元のフォーム値の保存、確定確認、公開承認、全体レート/統計再計算、最終JSON公開までを一つの画面操作で実行**する。事前の保存ボタン押下は不要。
- 2ボタンの状態は「未保存」「管理用保存済み」「公開処理中」「公開済み（改訂番号）」「保存済みだが公開失敗」を明示する。

## 論理データ構造

管理用大会の単位は管理者ではなく `tournament-id`。権限は `owner-uid`、`manager-uids` で判定する。

```text
Firestore（管理者以外の読み取りは禁止）
  managed-tournaments/{tournament-id}
    tournament-id
    saved:              大会本体＋試合一覧（確定前を含む）
    published:          最後に公開承認した大会本体＋試合一覧（未公開ならnull）
    saved-revision:     整数
    published-revision: 整数またはnull

Firebase Hosting（一般公開の最終成果物のみ）
  /data/players.json
  /data/rating-state.json
  /data/tournaments/index.json
  /data/tournaments/YYYY-MM.json
  /data/parts.json
  /data/notices.json
  /data/statistics.json
```

- 同一管理者でも大会は別々に保存する。主担当の交代でファイル移動は不要。
- `saved` と `published` を分けるため、**保存しただけの修正が公開サイトへ混入しない**。
- 公開統計には公開承認済みの確定大会だけを含める。未公開ベイの値や生データを一般公開用統計に出さない。
- 旧公開サイトの月別JSONの暗号化方式は維持する。

## サーバー公開トランザクション

1. 認証済みFirebase UIDが有効な管理者か確認。大会の所有者・共同管理者・スーパー管理者権限を、保存済みの確定データをもとにチェック。
2. 指定大会の変更元改訂番号とFirestoreの `saved-revision` を照合する。一致しなければ409相当で拒否。
3. 指定大会のフォーム内容を `saved` に保存する（公開が失敗しても保存は成功として保持）。公開承認は大会結果の確定後のみ許可。
4. 公開処理のグローバルロック/操作IDを取得する。異なる管理者の同時公開を直列化する。
5. **すべての大会の `published` スナップショットと対象大会の今回の原稿**で全体データを構築。既存大会・他管理者の大会を取りこぼさない。
6. すべての確定大会を開催順にGlicko-2で再計算。大会別変動、現時点ランキング、月別/大会別/累計の統計を一括生成。
7. Hostingの新Versionへ全JSONをアップロードし、検証してからreleaseを切り替える。失敗時は従来のreleaseを維持。
8. リリース成功を確認してから対象大会の `published` と `published-revision` を確定し、監査記録を残す。

**注意：Hosting releaseとFirestore transactionは原子的に結合できない。** 7→8の間に落ちた場合を想定し、公開操作ID、release version、復旧・再実行の仕組みが必要。単純な二つのDB書き込みだけで完了扱いにしない。

## 旧データの移行と安全措置

- 旧大会は月別暗号化ファイルから**全件復元・検証**してから `managed-tournaments` に一括移行する。移行が終わるまで新しい公開APIを有効にしない。
- `tournament-id` 件数、各大会の公開日・参加者・試合数・得点・採用ベイ、暗号鍵を移行前後で照合する。
- 既存の未公開IndexedDB下書きは消さず、管理用原稿へ送信時には既存リビジョンを確認する。
- 新方式に切り替えた後は旧ブラウザからHostingを直接更新できないようIAMを見直す。

## 今回PR #15で実装済みの中核

- `saveManagedTournament`
- `approveTournamentPublication`
- `publishedTournamentBundles`
- `buildFinalPublication`（全大会レート・統計・公開JSONの生成）
- 保存/公開/統計/遡及レートの単体テスト

## 次の接続部分（PR #15時点では未実装）

- Firebase Functions側のFirestore保存・認証/所有権/競合チェックと公開処理ロック
- Hostingの新Version作成・切替・障害復旧
- 管理画面の2ボタンと結果メッセージ
- 旧Hostingの大会一覧/暗号化月別JSONからFirestoreへの移行と照合

これらを接続しないまま本番へ切り替えることは禁止。
