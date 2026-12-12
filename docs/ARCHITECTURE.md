# BEYRateの構成と依存関係

対象はこのブランチのCloudflare運用候補です。実配信版との一致や旧システムの停止を保証するものではありません。

| 層 | 役割と依存 |
| --- | --- |
| `apps/public-web` | 公開JSONを読み、ランキング・大会・統計を表示。本人データなど許可が必要な機能だけがログインと該当APIを使う。管理画面のコードに依存しない |
| `apps/workspace-web` | 管理者の編集、帳票、結果入力、レート・統計計算、下書き、公開指示。画面の可否だけを権限の根拠にせず、サーバー側で再照合する |
| `packages/tournament-core` | 順位・対戦順・レート・統計等の計算。アプリの画面や接続先に依存しない |
| `packages/shared` | 共通の保存形式、型、定数・共通処理。アプリから参照される側に留める |
| `cloudflare-data/static-entry.mjs` | 現行Workerの入口。公開、管理、運用のルートを分け、通常処理を旧R2へフォールバックさせない |
| Firebase Auth / Firestore | ログイン、管理権限、本人の下書き、認証・鍵関連のデータ。公開JSONと同じ場所に置かない |
| Cloudflare Static Assets / Durable Objects | Static Assetsが確定した配信データを保持。Durable Objectsは公開処理の予約・状態を管理し、確定データの保管先ではない |

## 主なデータの流れ

1. **公開閲覧:** 公開画面 → Static Assetsの公開JSON。本人向けデータは認証付きの別経路に限定し、匿名扱いの実名や秘密情報を公開JSONへ渡さない。
2. **大会編集:** 管理画面 → 本人のFirestore下書き。確定前は編集用データと公開原本を分け、トークンと公開リビジョンで別端末の変更を検知する。
3. **大会公開:** Workerが固定申請と公開基準を照合し、予約した申請を管理者のブラウザで計算。確定時にもWorkerが認可・申請の一致を確認し、排他制御のもとでStatic Assetsへ確定。公開済みの同じ下書きだけを後処理の対象にする。
4. **応答不明:** 公開済み記録と下書きのトークンを照合。配信済みなら再送しない。運用者は[障害時の確認](WORKER_RECOVERY.md)から始める。

コードの配置ルールと検査は [SOURCE_STRUCTURE.md](SOURCE_STRUCTURE.md) を参照。通常のコード更新は [Data Workerの運用手順](../cloudflare-data/README.md)。[初回の移行手順](CLOUDFLARE_CUTOVER_RUNBOOK.md) は現行の通常運用とは別です。

各入出力をどこで検証するかは [外部データの信頼境界](DATA_TRUST_BOUNDARIES.md) を参照。

データを書き換える入口と、計算・表示だけの処理の区別は[副作用の対応表](SIDE_EFFECTS.md)を参照。
