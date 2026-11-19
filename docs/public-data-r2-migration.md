# 公開JSONのR2移行 — 第1段階（読み取り・バックアップ・照合）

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
