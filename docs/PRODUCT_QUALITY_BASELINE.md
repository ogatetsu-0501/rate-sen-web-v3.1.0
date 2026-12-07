# 製品品質改善の基準・検証手順（Issue #26）

## 対象と変更方針

- 作業ブランチ: `refactor/product-quality`
- 基準コミット: `355f98365539591875689df7bc117b64f4b8ad3d`（`feat/cloudflare-data-worker-preview`）
- `main` は旧Firebase構成を含むため、現時点では自動統合しない。
- 本番で稼働中の配信版とGit上のソースの一致は、管理者が実配信の照合結果で別途確認する。ローカル未コミット変更も合流前に確認する。
- 画面・大会ルール・レート・公開データ形式・権限・排他制御を変更しない。

## 開発環境と検証

Node.js 22.13以上、Java 21（Firestore Emulator）を用意する。認証情報・本番の環境変数を読み込まない作業ディレクトリで実行する。

```sh
npm ci
npm run build
npm test
npm run test:rules
```

`npm run test:all` は通常テストとRulesテストを順に実行する。個別確認は下表のコマンドを使用する。

| コマンド | 対象 |
| --- | --- |
| npm run test:unit | apps / packagesのVitestテスト |
| npm run test:cloudflare | cloudflare-data/test配下の全.test.mjs |
| npm run test:scripts | scripts/test配下の全.test.mjs |
| npm run test:rules | demo-beyrate-rules-testのローカルEmulator |
| npm run test:coverage:node | Nodeテストのカバレッジ（標準出力） |
| npm run audit:unused | TSの未使用ローカル変数・引数（初回は監査用） |

Nodeのテストglobは引用符付きとし、OSのシェルによる展開に依存しない。新しい.test.mjsも配下なら自動で対象になる。テストの実行には本番資格情報を使用しない。新規テストは合成データまたはモックを利用する。

## 改修前の基準

基準コミットのファイル数（Git treeで確認、成功数ではない）:

- apps: 71、packages: 19 のTS/TSXテストファイル
- Cloudflare: 57、運用スクリプト: 4 のmjsテストファイル
- Firestore Rules: 1ファイル

旧構成のnpm testはVitestのみ。共通ValidateにはCloudflare全件の実行工程がなかった。一方、別のValidate Cloudflare Data Previewはcloudflare-data変更時に全Nodeテストと合成負荷計測を実行していたため、その専用検証は維持する。品質改善PRでbaselineとvalidateを分け、両方の結果をIssue #26に記録する。既存テストの失敗を隠さず、基準側の失敗は原因を調査する。テストの成功は実際のCI結果で判定する。

## 重要な回帰検証

既存テストを維持し、足りないシナリオを追加する。

- レート・順位・対戦順: 参加者のみ更新、過去履歴、同率順位、予選/決勝の対戦生成。
- 公開・復旧: revision、下書きトークン、同時公開、応答喪失、別管理者の操作拒否、匿名選手、全JSONのハッシュ整合。
- 基準データの比較は実データへの書き込みをせず、合成fixtureで実行する。
- 実配信の基準保存が必要な場合は、承認のうえ既存のstatic-backup-cli.mjsを使用する。新規のリポジトリ外ディレクトリへ全静的JSONを読み取り専用で退避し、report.jsonのverified、revision、catalog-digest、file-count、activeを確認する。暗号化原本・資格情報・バックアップをGitやCI artifactに登録しない。結果のうち機密でない照合情報だけ記録する。

## デプロイの禁止事項

品質改善PRでは本番デプロイ・本番設定変更・旧データ削除を行わない。

- 現行のStatic Assetsを付けない直接の `wrangler deploy` は確定データを失うため禁止する。
- Workerバンドルの検証は `npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.static.jsonc --dry-run --outdir <新規ビルド先>` を使用する。dry-runであっても本番鍵は不要。
- 承認された本番コード更新はstatic-code-cli.mjsの署名付きplan / apply / verify経路を使用する。応答不明時にapplyを再送せず、receipt / reconcile / verifyで照合する。
- 旧Firebase Hostingのdeployや旧R2の公開/削除ワークフローを品質改善のために実行しない。
- 本番の権限・認証設定やデプロイ手順の詳細は既存のCLOUDFLARE_CUTOVER_RUNBOOK.mdを参照し、現行環境に照合する。

## 段階導入

初回PRは全テスト実行範囲・基準比較・Nodeカバレッジ・未使用ローカル変数検査の整備を行う。ESLint、Prettier、未使用export・循環依存検査、Vitestカバレッジは依存追加とlockfileをセットで管理する。既存違反を計測してから強制範囲を決める。Phase 1の完了はCI成功、回帰テスト強化、残りの検査導入、実配信基準確認後に判定する。

## 初回CI結果（2026-12-07）

PR #34の初回実行では基準・候補ともBuildでTS2769が12件発生した。Testing LibraryのgetByRoleに存在しないexactオプションが原因（文字列nameはもともと完全一致）。4テストファイルの該当オプションのみ除去する。アプリ仕様やテスト期待値は変更しない。基準の失敗は履歴として記録し、テストがBuild失敗でスキップされないようCIの実行条件を調整する。

## 品質ツールの導入

ESLint（基本ルール＋TypeScript未使用変数）、Prettier、Knip（未使用ファイル・export・型）、dependency-cruiser（循環・依存方向）、Vitest V8カバレッジを開発依存として固定。package-lock.jsonはCIのnpm install --package-lock-onlyで解決された差分を反映する。既存プロダクション依存の直接指定は変更しない。

```sh
npm run lint:code
npm run format:check
npm run audit:unused
npm run audit:exports
npm run audit:dependencies
npm run test:coverage:unit
npm run test:coverage:node
```

quality-auditジョブで静的検査の終了コード・結果を保存し、coverage/vitestのJSON集計とNodeカバレッジをquality-reports artifactに保存する。初回は監査用途で既存違反を強制しない。ツール自体の実行エラーと検出された既存違反はログで区別し、次のPhaseで解消する。実際の成功はActionsで確認する。

## 基準検証の実測結果（2026-12-07）

GitHub Actions [run 47720980501](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/actions/runs/47720980501)。基準 `355f983` と型エラー修正後 `591e1f4` の比較。

| 検証 | 基準 | 型エラー修正後 |
| --- | --- | --- |
| Build | TS2769 12件で失敗 | 成功 |
| Vitest | 363成功、1スキップ | 363成功、1スキップ |
| Cloudflare Node | 351成功、1スキップ | 351成功、1スキップ |
| 運用スクリプト | 17成功 | 17成功 |
| Firestore Rules | 31成功 | 31成功 |

失敗はゼロ（テスト）、合計762成功。旧レート実データ監査は非公開原本と鍵が必要なので通常CIで意図的にスキップ。Cloudflare負荷計測は専用Workflowで実行し、通常Nodeテストではスキップ。追加テストと品質ツールのコミット `f83cc11` は別途検証する。専用Cloudflare検証run 47721250791は成功済み。履歴基準の既知ビルド失敗は該当SHAに限りCIの候補合否と分離し、実測の失敗はsummaryへ残す。実データの照合はローカルのみ。
