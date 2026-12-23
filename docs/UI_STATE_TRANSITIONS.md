# UIの状態と更新順の確認（Phase 4 / No.79・No.80）

対象は現行の管理・公開アプリのソース（テストを除外）。処理の入力、派生値、外部状態の同期、入力の初期化を区別した。件数は静的な呼び出し箇所で、実行回数ではない。28ファイルの useEffect 35箇所と useLayoutEffect 3箇所を対象とした。

```sh
rg -n 'use(Effect|LayoutEffect)\(' apps/{workspace-web,public-web}/src --glob '!**/test/**'
```

## 先に起きることと、後から反映するもの

| 操作 | 更新順 | 連鎖を止める条件 |
|---|---|---|
| 管理の再読込 | 今回の読込を識別 → 状態を読み込み中に → 公開基準／下書きの照合 → 現在の取得だけ表示を交換 → 画面操作解禁 | 失敗では前のデータを保持したまま操作を止める。別の読込や離脱後の結果は採用しない。初回読込は安定した gate を依存先とし、表示の変更だけでは再実行しない。 |
| 管理の端末下書き | 読み込み完了・必要条件を確認 → アカウントと現在の状態で保存 → 現在の失敗だけ通知 | 保存結果で元の輸送データを再設定しない。準備中・読み込み失敗時は書き込まない。 |
| 大会編集と採用ベイ | 対象大会を選ぶ → その大会だけ編集値をセット → 選手を選ぶ → 保存済みベイ構成が変わる場合だけ取り込む | 一覧や別試合が変わっても、対象の大会レコードが同じ参照なら日付等の入力を再設定しない。ベイは大会／選手／保存済み構成を比較する。 |
| 試合入力 | 選択を確定 → そのカードの保存済みスコアを読む → 保存 → 結果が一覧へ反映された場合にだけ送り先を選ぶ | 自動送りの印を消す。手動の切替を優先し、別試合の更新だけでは入力中のスコアを読み直さない。 |
| 選手・パーツ | 選択とサーバー由来データを受け取る → 対象の変更時のみ選手フォームを作り直す（ログイン下書きのない現行統合画面）／パーツ一覧の基準を取り込む | 別の選手の保存が終わっても同じ確定選手の値なら入力を消さない。パーツ保存中は一覧の編集を止める。 |
| 公開ページの初回表示 | URLを解決 → データが要る画面でだけ初回取得 → 表示用データを更新 | 初回開始済みを記録し、表示データの更新による再取得を防ぐ。静的ページから移る際は、その時点でキャッシュ期限を判定。 |
| 公開の個人戦績・統計 | ログインと公開版を確認 → 読み込める範囲を確定 → 選択中の表示データを取得 | 戦績の第2段階は選手・対象大会がそろってから。公開版や選手が変わった場合、旧応答を表示しない。 |
| 公開の分析Worker | 入力を確定 → Workerで基本計算 → 基本結果に対して表示用の上位件数を計算 | 個別入力や基礎結果を基準に旧Workerや旧要求を破棄。表示用の結果が新しい基本計算を起こさない。 |

## Effectの内訳

- **外部ライフサイクル**：管理認証、管理者一覧（旧・現行・大会担当）、読取専用プレビュー、端末下書き、レート代替計算、管理再読込。公開のURL／キャッシュ準備、対戦一覧と入力復元、分析Worker、戦績、ログイン後の統計、分析計測、チーム履歴の日付と保存。購読や実行中のタスクの後始末、古い完了を無視する仕組み、結果が取得の入力に戻らないかを確認。
- **フォームと選択の同期**：管理の選手、パーツ、大会、試合、採用ベイ、旧方式統計設定。公開の統計グラフと対戦相手の選択。新しい基準を取り込む処理と、一覧から消えた選択を一度クリアする処理は別。試合のレイアウトEffectはダイアログの初期フォーカスと操作後の復帰。大会のレイアウトEffectは対象変更・離脱時の古いエラー無効化。
- **DOM・描画**：公開ナビゲーション、トップ演出、Chart.js のセットアップ。描画状態はレートや大会の書込に戻さない。
- 点検した主要経路の同期では、同じ入力を再設定し続けるループは検出されなかった。広い参照同一性に頼る初期化は別の問題であり、今回の棚卸しで確認した事例は選手の別行更新。この対策は未保存フィールドの一律マージを行わない。

## 確認範囲

主要経路は [古い応答の確認](ASYNC_RESPONSE_AUDIT.md)、[管理再読込の回帰](../apps/workspace-web/src/app/test/useWorkspaceControllerRefresh.test.tsx)、[試合入力の回帰](../apps/workspace-web/src/features/matches/test/MatchEntryView.test.tsx)、[大会編集の回帰](../apps/workspace-web/src/features/tournaments/test/useTournamentEditDraft.test.ts)、[パーツの回帰](../apps/workspace-web/src/features/parts/test/PartsView.test.tsx)、[選手編集の回帰](../apps/workspace-web/src/features/players/test/PlayersView.test.tsx)、[初回データ取得の回帰](../apps/public-web/src/app/test/usePublicPageData.test.tsx)を参照。管理の初期読込・編集・保存・復元・計算、公開の初回取得・対戦分析・個人戦績・統計・チーム分けの関連100ファイル517件が成功。テストは合成であり、実機ブラウザーの全画面操作や本番の複数端末での更新は対象外。

## 対象一覧

| ファイル | useEffect | useLayoutEffect |
|---|---:|---:|
| [App.tsx](../apps/public-web/src/App.tsx) | 2 | 0 |
| [usePublicPageData.ts](../apps/public-web/src/app/usePublicPageData.ts) | 1 | 0 |
| [AnalyticsTracker.tsx](../apps/public-web/src/features/analytics/AnalyticsTracker.tsx) | 1 | 0 |
| [BattleAnalysisView.tsx](../apps/public-web/src/features/battle-analysis/BattleAnalysisView.tsx) | 3 | 0 |
| [useThreeBeyAnalysisWorker.ts](../apps/public-web/src/features/battle-analysis/useThreeBeyAnalysisWorker.ts) | 2 | 0 |
| [useTopOpeningAnimation.ts](../apps/public-web/src/features/home/useTopOpeningAnimation.ts) | 1 | 0 |
| [Navigation.tsx](../apps/public-web/src/features/navigation/Navigation.tsx) | 1 | 0 |
| [usePersonalResultsData.ts](../apps/public-web/src/features/personal-results/usePersonalResultsData.ts) | 2 | 0 |
| [ChartJsCanvas.tsx](../apps/public-web/src/features/statistics/components/ChartJsCanvas.tsx) | 1 | 0 |
| [PersonalAnalyticsDashboard.tsx](../apps/public-web/src/features/statistics/components/PersonalAnalyticsDashboard.tsx) | 1 | 0 |
| [StatisticsScatterPlot.tsx](../apps/public-web/src/features/statistics/components/StatisticsScatterPlot.tsx) | 1 | 0 |
| [useAuthenticatedStatisticsData.ts](../apps/public-web/src/features/statistics/useAuthenticatedStatisticsData.ts) | 1 | 0 |
| [TeamBuilder.tsx](../apps/public-web/src/features/tools/TeamBuilder.tsx) | 2 | 0 |
| [useWorkspaceRefreshLifecycle.ts](../apps/workspace-web/src/app/useWorkspaceRefreshLifecycle.ts) | 1 | 0 |
| [AdminUsersView.tsx](../apps/workspace-web/src/features/admin-users/AdminUsersView.tsx) | 1 | 0 |
| [StaticAdminUsersView.tsx](../apps/workspace-web/src/features/admin-users/StaticAdminUsersView.tsx) | 1 | 0 |
| [AuthGate.tsx](../apps/workspace-web/src/features/auth/AuthGate.tsx) | 1 | 0 |
| [BeyRegistrationView.tsx](../apps/workspace-web/src/features/beys/BeyRegistrationView.tsx) | 2 | 0 |
| [StatisticsAdminView.tsx](../apps/workspace-web/src/features/legacy-hosting/StatisticsAdminView.tsx) | 1 | 0 |
| [MatchEntryView.tsx](../apps/workspace-web/src/features/matches/MatchEntryView.tsx) | 2 | 2 |
| [ParallelPreview.tsx](../apps/workspace-web/src/features/parallel-preview/ParallelPreview.tsx) | 1 | 0 |
| [PartsView.tsx](../apps/workspace-web/src/features/parts/PartsView.tsx) | 1 | 0 |
| [PlayersView.tsx](../apps/workspace-web/src/features/players/PlayersView.tsx) | 1 | 0 |
| [useWorkspaceRatingFallback.ts](../apps/workspace-web/src/features/rating/useWorkspaceRatingFallback.ts) | 1 | 0 |
| [TournamentsView.tsx](../apps/workspace-web/src/features/tournaments/TournamentsView.tsx) | 0 | 1 |
| [useTournamentEditDraft.ts](../apps/workspace-web/src/features/tournaments/useTournamentEditDraft.ts) | 1 | 0 |
| [useTournamentManagers.ts](../apps/workspace-web/src/features/tournaments/useTournamentManagers.ts) | 1 | 0 |
| [useWorkspaceDraftAutosave.ts](../apps/workspace-web/src/features/workspace-drafts/useWorkspaceDraftAutosave.ts) | 1 | 0 |
