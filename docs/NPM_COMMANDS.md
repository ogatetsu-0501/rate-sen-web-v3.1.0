# npmコマンド早見表

Node.js 22.13以上。最初に `npm ci`。通常の確認は `npm run build` と `npm run test:all`。既存のコマンド名・実行内容は維持しており、`package.json` の scripts の並びは以下の用途順。

| 用途 | コマンド | 実行内容・前提 |
| --- | --- | --- |
| 画面開発 | `dev:public` / `dev:workspace` | 公開画面／管理画面のローカル開発サーバー。 |
| ビルド | `build` / `build:public` / `build:workspace` | 全体（ソース検査・両画面・出力検査）／公開のみ／管理のみ。 |
| Workerビルド | `build:worker -- <新規出力先>` | Workerのビルド出力を作る。配備は行わない。 |
| 通常テスト | `test` / `test:unit` / `test:cloudflare` / `test:scripts` | 単体＋Cloudflare＋運用スクリプトを一括／個別実行。 |
| Rulesテスト | `test:rules` / `test:all` | 合成プロジェクトのローカルEmulator。Java 21が必要。後者は通常テストも実行。 |
| 実ブラウザ | `test:browser` | Chromeと合成環境変数でビルド済みの両画面が必要。[セットアップ](BROWSER_SMOKE.md)。 |
| カバレッジ | `test:coverage:unit` / `test:coverage:node` | Vitest／Nodeのカバレッジを別々に集計。 |
| 静的検査 | `lint` / `verify:source` / `lint:code` / `format:check` | 型・境界／境界のみ／ESLint／Prettier。 |
| 監査 | `audit:unused` / `audit:exports` / `audit:dependencies` / `audit:layout` | 未使用ローカル変数／export等の候補／循環依存等／配置・依存関係の集計。 |
| 誤配備防止 | `deploy:hosting` | 旧Firebase Hostingへの直接配備を拒否するため、意図的に失敗する。 |

行内のコマンド名には `npm run` を付ける（`test` は `npm test` でも実行できる）。監査の適用範囲と本番配備の禁止事項は[品質基準](PRODUCT_QUALITY_BASELINE.md)を参照。品質改善で本番の環境変数・資格情報は使わない。
