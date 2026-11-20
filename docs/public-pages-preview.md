# BEYRate: Pages向け公開JSONのローカル生成

## 現状と対象範囲

既存R2 \`beyrate-tournament-data\` には旧大会7件・309試合のシーズン形式 \`data/seasons/legacy.json\` と、非公開のRD復元履歴 \`data/seasons/legacy-rating-snapshots.json\` が保存されています。

この段階ではR2の大会公開部分と、11月19日に保存したFirebase Hostingの公開JSONスナップショットを比較し、**一般公開できる項目だけ**をローカルのPages用ディレクトリへ生成します。R2・Pages・Firebase・Firestoreには書き込みません。

- 選手・パーツ・レート・お知らせ・統計はFirebaseスナップショット由来
- 大会一覧はFirebaseスナップショット由来
- 月別大会の公開部分はR2 \`legacy.json\` 由来で、Firebaseの公開部分との一致を検証
- 個人のログインID、所有者UID、暗号文、非公開の対戦スコア・使用ベイは出力しない
- 既存のR2オブジェクトを置換せず、旧Firebaseの公開JSONも変更しない

### 公開時の制約（重要）

**この生成結果はプレビューであり、そのまま本番配信へ切り替えないでください。** 現行のマイページは月別JSONに含まれる暗号化データを必要とし、管理画面の公開済み大会復元も同じ暗号化データを使います。プレビューではこれを意図的に除去するため、現行アプリの取得先を変えるとマイページが使えなくなります。

本番移行には、認証済みの本人・管理者だけが必要な大会非公開情報を取得できる認証API、管理者のR2書き込み・競合防止、Pagesの公開JSON更新処理が別途必要です。現在のFirebase Hosting配信を維持してください。

## PowerShellでの生成と検証

\`\`\`powershell
# BEYRateリポジトリへ移動します。
cd "C:\Users\20220524_SEIHAN\Downloads\beyrate-r2-migration"

# 新ブランチを取得します。ローカル変更があれば切り替えを中止してください。
git fetch origin
git status --short
git switch --track origin/feat/pages-public-data-preview

# ローカルのプレビュー生成テストを実行します。
node --test .\scripts\test\prepare-public-pages-preview.test.mjs

# 以前バックアップした公開JSONの保存先を指定します。
$output = "C:\beyrate-backup\public-data-20261119-114954"

# R2から取得済みの旧シーズン2ファイルを含むフォルダーを選びます。
$r2Review = (Get-ChildItem "C:\beyrate-backup" -Directory -Filter "legacy-review-*" |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName

# 毎回新しいプレビュー用の出力ディレクトリを作ります。
$preview = "C:\beyrate-backup\pages-preview-$(Get-Date -Format 'yyyyMMdd-HHmmss')"

# R2とFirebaseを監査し、一般公開用の許可フィールドだけをローカルに生成します。
node .\scripts\prepare-public-pages-preview.mjs --snapshot "$output" --legacy "$r2Review\legacy.json" --snapshots "$r2Review\legacy-rating-snapshots.json" --output "$preview"

# 出力ファイルのみ一覧表示します。元の暗号化JSONを公開しません。
Get-ChildItem "$preview\data" -Recurse -File | Select-Object FullName, Length
\`\`\`

## 安全条件

1. 大会ID・開催日・参加者・試合・レーティングの一致を再検証する
2. 公開可能フィールドをホワイトリストで限定し、意図しないフィールドを再帰的に拒否する
3. 出力先が既に存在する場合は上書きしない
4. R2・Pages・FirebaseへのアップロードとサイトのURL切り替えを行わない
5. **プレビュー上の非公開情報を復号して公開しない**
6. 新規大会の更新・公開をサポートするまで本番移行を開始しない
