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

- 旧大会は月別暗号化ファイルから**全件復元・検証**してから `managed-tournaments` に一括移行する。移行が終わるまで新しい大会のFirestore保存・公開APIを有効にしない。
- `tournament-id` 件数、各大会の公開日・参加者・試合数・得点・採用ベイ、暗号鍵を移行前後で照合する。プレビュー時のハッシュは公開インデックスと全月別暗号化JSONから生成し、結果だけ変更された場合も検出する。
- 既存の未公開IndexedDB下書きは消さず、管理用原稿へ送信時には既存リビジョンを確認する。
- 新方式に切り替えた後は旧ブラウザからHostingを直接更新できないようIAMを見直す。

## 今回PR #15で実装済みの中核

- `saveManagedTournament`
- `approveTournamentPublication`
- `publishedTournamentBundles`
- `buildFinalPublication`（全大会レート・統計・公開JSONの生成）
- 保存/公開/統計/遡及レートの単体テスト

## Firebase Functions・管理画面（実装済み・未デプロイ）

- `saveTournamentDraft`：管理者認証・担当権限・保存版revision照合の後にFirestoreへ保存
- `publishTournament`：画面の入力を先に保存し、グローバルロックで公開を直列化。全管理者の公開承認済み大会を集計してHosting新Versionを作成・切替
- `listManagedTournamentDrafts`：管理者本人が編集可能なクラウド原稿だけを取得
- `previewLegacyTournamentMigration` / `applyLegacyTournamentMigration`：旧公開インデックスと暗号化月別JSONの復元・件数・ハッシュ・内容照合を行い、確認済みの場合だけ移行完了フラグを設定
- 管理画面：保存ボタン・公開ボタン。公開ボタンはサーバーに現在のフォーム値を渡して**保存から公開まで一操作**で実行する
- クラウドとローカルが異なる場合は保存と公開を止め、ユーザーによる明示的な復元を要求
- 公開失敗時はFunctionsの例外詳細に保存済み改訂番号を返し、管理画面の改訂番号を更新する。リリースAPI呼び出し後は成功・失敗を断定せず公開成否未確定として扱う
- 環境変数 `VITE_TOURNAMENT_PUBLICATION_ENABLED=false` が既定値。真にするのは旧大会移行・Functionsデプロイ・権限確認の後

## 本番切替に必要な確認

1. FirebaseプロジェクトがCloud Functions実行可能なプランか確認する（Blazeが必要）。デプロイ自体は本PRでは行わない。
2. Functionsの環境変数 `DATA_HOSTING_SITE_ID` と `DATA_SITE_BASE_URL` を正しいデータ専用Hostingに設定する（例はルートの `.env.example` を参照）。管理画面にサービスアカウント秘密鍵を置かない。
3. `npm --prefix functions install` と `npm run build:functions` を実施。Functionsの実行サービスアカウントにデータ専用Hostingの発行権限を設定する。
4. `npx firebase deploy --only functions --project beyrate-prod` は、Functionsに課金・IAM・CORS等を確認した後、明示的に実行する。
5. スーパー管理者で管理画面の「公開」→「旧大会の移行プレビュー」を押す。公開モードが無効でも移行画面は表示される。バックエンドの `previewLegacyTournamentMigration` が旧大会を復号して大会件数・参加延べ人数・試合件数・採用ベイ件数・得点合計を月別に照合し、読取専用のレポートを返す。
6. プレビューの各種件数と対象月が正しいことを確認して「照合結果を承認してFirestoreへ移行」を押し、確認ダイアログを承認する。UIは `applyLegacyTournamentMigration` に `legacy-index-hash`, `tournament-count`, `confirm: "IMPORT-VERIFIED-TOURNAMENTS"` を渡す。旧JSONが途中で変わった場合は拒否する。実行後は旧大会データの各項目をFirestoreから再読み取りして照合する。
7. Firestore `publication-control/state` の `migration-complete: true` と `imported-tournament-count` を照合する。未完了なら公開APIは動作しない。
8. `VITE_TOURNAMENT_PUBLICATION_ENABLED=true` にして管理画面をビルド・デプロイし、テスト大会で2ボタンと全大会統計を確認する。
9. 切替後は旧ブラウザ直接Hosting公開のGoogle IAM権限を見直し、Functionsを経由しない競合経路を閉じる。

### 公開途中の障害に関する注意

HostingリリースAPIを呼び出した時点から、Firestore公開完了更新までの間にネットワーク障害があった場合、`publication-control/state` のロックを**自動で解放しない**。
これは公開済みデータの取りこぼしを防ぐための安全停止であり、操作ID・公開Hosting Version・操作ステータスを照合したうえで管理者が復旧する必要がある。
スーパー管理者専用Callable `recoverTournamentPublication` で `{ "operation-id": "対象UUID" }` を送ると、公開中Hostingの最新リリースVersionと操作記録のVersionを照合します。完全一致する場合に限り、保存した大会の改訂番号・操作IDをFirestoreトランザクションで再検証し、`published` を確定してロックを解除します。

一致しない場合や操作が「releasing」以外の場合は、誤解除を防ぐためロックを維持し手動調査に切り替えます。**HostingのreleaseとFirestore間の分散トランザクションは実現できないため、API実行前に旧公開経路のIAMを閉じる必要があります。** 本番相当環境で通信断・外部更新を含むE2E試験を完了するまで全面展開しない。

### 未完了の運用面

- 旧管理画面のOAuthによる直接Hosting公開機能の停止・IAM制御
- 新旧の大会保存競合を伴う移行時の手動照合
- 公開リリースの不確定状態に対するHosting実リリースE2E試験と、運用監査・手動復旧手順の確定（復旧Callableと管理画面UIは実装済み）
- CIではビルド・ユニットテスト・Rulesエミュレーターを検証するが、実HostingリリースのE2E試験は未実施

**これらが完了するまで、初期値の公開機能フラグは有効にしない。**

## PR #14 の端末下書き競合防止との統合

- IndexedDBの保存リビジョンをタブごとに管理し、同じトランザクションで比較してから保存するCAS処理を取り込んだ。
- 管理画面の連続自動保存をPromiseキューで直列化する。
- 大会をFirestoreへ保存・公開する前に、ローカル保存キューの終了と最新リビジョンを確認する。
- これらの競合検出は端末内の複数タブ対策。別端末・共同管理者の保存競合はFirestoreの`saved-revision`で検出する。
- PR #14 は別途未マージであり、主ブランチへ統合する際は二重適用や競合に注意する。

## 旧直接公開UIの停止

- `VITE_TOURNAMENT_PUBLICATION_ENABLED=true` では管理者の「公開」画面の旧Hosting直接公開ボタンを非表示にし、操作IDによる公開障害復旧画面へ切り替える。
- 旧画面から直接データHostingへ書き込む権限が残る場合、UIを隠すだけでは安全でない。**本番有効化前にOAuthユーザーのHosting IAM権限を削除し、Functions専用サービスアカウントの最小権限へ移行すること。**
- 復旧画面はスーパー管理者用。操作ID・Hosting現行Version・保存改訂番号を照合し、条件が揃った場合だけ公開記録の確定とロック解除を実施する。

### 移行プレビューで追加した安全検証

- 公開インデックスと月別大会の大会名、開催日、参加者ID、上位順位が一致するか確認する。
- 参加選手IDと各試合IDの重複を拒否し、試合の選手が参加者に含まれることを確認する。
- 全試合の得点が暗号化結果と一対一に対応し、整数・範囲内・同点でないことを確認する。
- 暗号化データの採用ベイが参加選手に属し、パーツIDに空文字列などがないことを確認する。
- インデックス未記載の公開大会、暗号化大会が残っていないことを確認する。
- 月別・全体の大会件数、参加延べ人数、試合件数、採用ベイ件数、得点合計をレポートへ表示する。
- プレビューはFirestoreの大会原稿や公開JSONを書き換えない。明示承認した移行処理だけFirestoreへ記録する。

**注意:** 移行APIのデプロイ、本番での移行プレビュー実行、管理者承認、Hosting IAMの切替、公開の有効化は未実施。既存本番データは変更していない。
