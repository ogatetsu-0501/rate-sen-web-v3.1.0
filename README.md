# BEYRate

ベイブレードX交流大会の運営・レーティング・戦績公開を行うWebシステムです。バージョンは `package.json` を正本とします。公開前の変更と版管理は [CHANGELOG.md](CHANGELOG.md) を参照してください。

## 現行構成（Cloudflare運用候補）

- 公開サイト: お知らせ、ランキング、大会履歴、統計、本人戦績、詳細対戦分析、ツール。
- 管理サイト: 大会・参加選手・予選/決勝・採用ベイ・結果・帳票・各マスター・公開処理。
- レート・統計は管理者のブラウザで計算し、確定済みJSONはCloudflare Static Assetsから配信。
- Workerは認可・入力/版の照合・更新を担当し、Durable Objectsが公開処理を排他制御。
- Firebase Auth・Firestoreの認証原本・管理権限・必要な下書き・鍵管理は維持。
- 公開可能な情報と暗号化する情報の境界、過去大会の計算結果・既存JSON形式を維持。

旧Firebase Hosting / R2経路は停止状況を確認してから段階的に隔離する。旧版と現行版の設定を混ぜない。実稼働中の配信版とソースの一致は管理者が照合する。

[アーキテクチャとデータの流れ](docs/ARCHITECTURE.md)を参照してください。

## ソース構成

| パス | 用途 |
| --- | --- |
| apps/public-web | 公開Web |
| apps/workspace-web | 管理Web |
| packages/shared | 共通型・定数・暗号化など |
| packages/tournament-core | 大会、順位、レート、統計など |
| cloudflare-data | Worker、公開/照合処理、運用CLI |
| scripts | ビルド・データ監査・旧運用スクリプト |
| tests | Firestore Rulesとテスト共通設定 |
| docs | 設計・品質基準・運用手順 |

旧経路の隔離状況は [LEGACY_CODE_RETIREMENT.md](docs/LEGACY_CODE_RETIREMENT.md) を参照してください。

## 開発環境

初めて作業する場合は [開発環境と設定](docs/DEVELOPMENT_SETUP.md) を参照してください。ビルド・通常テストに本番資格情報や本番データは不要です。

```sh
npm ci
npm run build
npm run test:all
```

Node.js 22.13以上、Rules検証にはJava 21が必要です。画面を起動するには公開用の `npm run dev:public` と管理用の `npm run dev:workspace` を使います。環境の値は本番・検証・ローカルで分離します。

## コーディング規約

実装・レビュー時は [CODING_STANDARDS.md](docs/CODING_STANDARDS.md) を参照してください。機能別の配置方針は [SOURCE_STRUCTURE.md](docs/SOURCE_STRUCTURE.md) に記載しています。

## 品質検証

`npm test` はVitest、Cloudflare Nodeテスト、運用スクリプトテストを実行します。 `npm run test:all` はローカルFirestore EmulatorのRules検証も実行します。個別テスト・ビルド・静的検査の一覧は [npmコマンド早見表](docs/NPM_COMMANDS.md)、検証方針は [PRODUCT_QUALITY_BASELINE.md](docs/PRODUCT_QUALITY_BASELINE.md) を参照してください。

## 配備・データ保全

**本番へ直接Wrangler deployを実行しないでください。** 確定済みStatic Assetsを失うおそれがあります。通常の開発・品質改善ではデプロイを実施しません。旧Firebase Hostingのnpm deployコマンドは誤実行防止のためエラー終了するようにしています。Workerのビルドは `npm run build:worker -- <新規出力先>` を使用してください。

- [Data Workerの通常運用手順](cloudflare-data/README.md)
- [障害時の確認・復旧判断](docs/WORKER_RECOVERY.md)
- [Cloudflare初回切替の履歴](docs/CLOUDFLARE_CUTOVER_RUNBOOK.md)（過去の移行段階を含むため、実施前に現在の状態を確認）
- [製品品質の基準・ブランチ運用](docs/PRODUCT_QUALITY_BASELINE.md)

承認済みのコード更新は署名付きの `static-code-cli.mjs` のplan/apply/verifyを使用します。失敗や応答不明時は無条件に再送・旧版へ戻さず、実配信版と確定状態を照合してください。

旧Firebase Hosting構成の詳細は[移行時点のREADME履歴](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/355f98365539591875689df7bc117b64f4b8ad3d/README.md)に残しています。旧手順をそのまま現在の配備へ使用しないでください。
