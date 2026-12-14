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

## Phase 4: 画面・状態・業務ルール・通信の境界

[Issue #29](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/issues/29) No.23 は、管理コントローラ、大会の作成・修正、現行Workerを中心に確認した。状態を扱う入口と通信の結果を適用する先を分け、既存の確認・認可・版照合はそのまま通す。

| 対象 | 表示と状態 | 業務・通信 |
|---|---|---|
| 管理の起動・再読込・端末復元 | `useWorkspaceController` は状態・選択・公開版の基準と各処理の接続を担当。再読込の開始・古い応答の除外は `useWorkspaceRefreshLifecycle`。反映順は `applyPreparedWorkspaceRefresh` と `applyTerminalRestoreSnapshot` | 取得・照合は `prepareWorkspaceRefresh`、`loadTerminalRestoreSnapshot`、`workspacePublicationReads`。公開状況の通信は `readWorkspacePublicationStatus`。破棄は `discardActiveWorkspaceDraft` が明示確認と取得済み下書きの照合を要求 |
| 大会作成・修正 | `TournamentCreateForm` と `TournamentEditForm` が別々に表示し、見出し・参加者のA/B/C配置・決勝などの部品は共有。作成の入力と初期化は `useTournamentCreation`、修正の編成は `tournamentEditGroupControls`、保存確認と古い応答の除外は `useTournamentEditSubmission` | 編成・作成レコード・更新入力の計算は `tournamentFormModel`、`tournamentGroupDraft`、`tournamentCreationModel`、`tournamentUpdateModel`。画面の送信は `onCreate` / `onUpdate` へ渡し、管理側の処理で再度権限・公開版を照合する |
| 現行Worker | `static-worker.mjs` が入口で許可経路を選び、公開・運用・管理をそれぞれのルートモジュールへ渡す | 公開側の専用認証を保持し、運用・管理側は共通の管理者認証を通してから呼ぶ。今回の管理画面差分ではWorkerやFirestore Rulesを変更しない |

### 確認した範囲

- 大会：作成保存が完了するまで入力を残し、成功後は開催日を残して名前・参加者をリセット。8→9名のA5/B4、確認取消時は未送信、確認後は画面と一致する配置を一度送信。旧大会の失敗は新しい修正欄へ出さない。
- 管理：最新の再読込だけを適用し、確認取消・公開中・別端末更新では下書きを破棄しない。現行方式の公開原本と下書きを分け、旧方式の復元では現行版の基準を更新しない。公開状況の読取は同じセッションに限定し、未送信データを書き換えない。再読込結果の反映384通りと端末復元18通りで、変更前後の呼出順と反映値が一致。
- `npm test`、`npm run lint`、公開・管理のビルドとDraft PRのCIを使用。画面の状態・書き込みは合成データとモックで確認し、本番・公式大会データ・実端末の下書きは変更しない。

長い処理が残っているかの調査（No.24）と、実運用の接続設定・旧方式の廃止可否は別項目。この境界の確認をもって、旧方式の停止や本番配備が済んだことにはしない。
