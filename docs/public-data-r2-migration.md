# 公開JSONのR2移行 — 第1段階（読み取り・バックアップ・照合）

> **旧Firebase Hosting → R2移行の履歴です。** 現行の確定Static Assets全体を退避・照合する場合は [品質基準](PRODUCT_QUALITY_BASELINE.md) に記載された static-backup-cli を使用してください。以下は旧公開元の読み取り監査手順としてのみ保持します。

## 目的
Firebase Hostingの公開JSONをR2へ移行する前に、SHA-256付きの読み取り専用バックアップを作成します。

- 公開元: https://beyrate-prod-data.web.app
- 対象: 選手・パーツ・レート・大会一覧・お知らせ・統計・大会一覧が参照する月別大会JSON
- 対象外: 詳細対戦用R2バケット beyrate-battle-analysis、Firestore原本、認証情報
- 月別大会JSON内の暗号化領域は復号・整形せず元のバイト列で保存
- 欠落、破損、参照不整合では停止し、完了マニフェストを出しません
- 大会一覧の取得前後のSHA-256を比較します。他ファイルの同時更新は検知できないため、公開処理が停止している時間帯に実行してください

## Windows PowerShellで実行

作業ディレクトリ: C:\Users\20220524_SEIHAN\Downloads\beyrate-r2-migration

```powershell
# 作業ブランチを取得してテストを行います。
git remote set-branches --add origin feat/public-data-snapshot-audit
git fetch origin
git status --short
git switch --track origin/feat/public-data-snapshot-audit
node --test .\scripts\test\audit-public-static-data.test.mjs

# 日時を入れた新規フォルダーに保存します。既存フォルダーは上書きしません。
$output = "C:\beyrate-backup\public-data-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
node .\scripts\audit-public-static-data.mjs snapshot --output $output
Get-Content "$output\manifest.json"
```

git status --shortで未コミット変更が表示された場合は、ブランチ切り替え前に停止してください。

## R2との照合（R2への書き込みなし）

R2からエクスポートしたJSONを、バックアップと同じ相対パス（例: data/tournaments/2026-11.json）でローカルフォルダーに配置します。

```powershell
# 取得済みスナップショットと別途書き出したR2オブジェクトを比較します。
node .\scripts\audit-public-static-data.mjs compare --snapshot $output --target "C:\beyrate-backup\r2-public-data-export"
```

- matched: 同じSHA-256
- missing: R2書き出し先にファイルが存在しない
- different: バイト単位で不一致
- 不足・差異があると終了コード2、バックアップ自体の改変があると検証エラー

## 次の段階

監査結果を確認後、詳細対戦専用とは別のR2バケットと同期方式を確定します。
このPRではR2コピー・Worker公開・VITE_DATA_SITE_BASE_URL変更・管理画面公開処理変更を行いません。
Firebase HostingとFirestoreの原本は削除しません。


## 既存シーズンR2データとの重複確認（書き込みなし）

2026年11月17日に `beyrate-tournament-data` に保存した旧シーズンの2オブジェクトは、公開サイトの月別JSONとは形式が異なります。既に移行済みの大会を二重登録しないため、先に比較してください。

```powershell
# バックアップが保存されたセッションで実行します。
# 変数 $output は公開JSON9ファイルの保存先フォルダーです。
$r2Review = "C:\beyrate-backup\legacy-review-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
New-Item -ItemType Directory -Path $r2Review | Out-Null

# 旧シーズンの2ファイルをR2から読み取り専用で取得します。
npx wrangler r2 object get beyrate-tournament-data/data/seasons/legacy.json --file "$r2Review\legacy.json" --remote
npx wrangler r2 object get beyrate-tournament-data/data/seasons/legacy-rating-snapshots.json --file "$r2Review\legacy-rating-snapshots.json" --remote

# 大会ID、開催日、参加者、試合、レート、暗号化領域とスナップショット存在を比較します。
node .\scripts\audit-legacy-season.mjs --snapshot $output --legacy "$r2Review\legacy.json" --snapshots "$r2Review\legacy-rating-snapshots.json"
```

結果が `matched` なら、大会の基本的な公開内容は一致しています。ただし暗号化ペイロードの同値性・復号成否・RDの計算値そのものは、このツールでは比較していません。`needs-review` なら、差異を確認するまでR2へ追加・上書きしないでください。これらのJSONは公開対象かどうかを確認する前にPages等へ配信しないでください。
