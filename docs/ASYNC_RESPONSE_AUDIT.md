# 非同期処理の競合・古い応答の確認（Phase 4 / No.81）

管理と公開側の代表経路で、合成データと待機を制御できる Promise／Worker を使い、応答順を意図的に入れ替えた。以下の「反映しない」はブラウザー側の表示・キャッシュ・端末状態に関する記録で、すでに送った操作の取り消しではない。

| 対象 | 競合と期待する振る舞い | 回帰テスト |
| --- | --- | --- |
| 公開データ・月別結果 | 古い一覧・詳細取得の応答や失敗で最新の公開版やキャッシュを失わない。同じURLでも開催日や版が変われば照合する。 | [公開データ](../apps/public-web/src/lib/test/publicData.test.ts)、[月別結果](../apps/public-web/src/lib/test/privateTournamentData.test.ts) |
| 詳細分析・対戦登録 | 一覧取得中に登録が成功してから旧一覧が戻っても、登録したカードを一件だけ残す（旧一覧に新IDあり／なし）。 | [詳細分析](../apps/public-web/src/features/battle-analysis/test/BattleAnalysisView.test.tsx) |
| ログイン後の戦績・統計 | 選手や公開版を切り替えたら、前の選手や旧公開版の結果で新しい選択・表示・エラーを変えない。 | [個人成績](../apps/public-web/src/features/personal-results/test/usePersonalResultsDataAdmin.test.ts)、[統計](../apps/public-web/src/features/statistics/test/useAuthenticatedStatisticsDataAdmin.test.ts) |
| 3ベイ計算・管理のレート計算 | 構成・条件が変わった古い Worker の結果や、中止済みの応答を無視する。 | [3ベイ](../apps/public-web/src/features/battle-analysis/test/useThreeBeyAnalysisWorker.test.tsx)、[管理Worker](../apps/workspace-web/src/lib/test/workspaceWorkerClient.test.ts)、[管理レート表示](../apps/workspace-web/src/features/rating/test/useWorkspaceRatingFallback.test.ts) |
| 管理の再読込 | 後から始めた再読込を優先し、古い取得・復元の成功や失敗で画面・通知・端末保存を変えない。 | [再読込](../apps/workspace-web/src/app/test/useWorkspaceControllerRefresh.test.tsx)、[ライフサイクル](../apps/workspace-web/src/app/test/useWorkspaceRefreshLifecycle.test.tsx) |
| 管理の全体復元・個別復元 | 更新後の画面、選択、端末パーツと下書きの基準情報を、先に始めた復元で上書きしない。 | [全体](../apps/workspace-web/src/app/test/restoreTerminalWorkspace.test.ts)、[個別マスター](../apps/workspace-web/src/features/workspace-drafts/test/applySelectedMasterDraftRestore.test.ts)、[個別大会](../apps/workspace-web/src/features/tournament-drafts/test/createWorkspaceTournamentDraftStorage.test.ts) |
| 一時保存と再読込 | 公開基準の確認中に再読込したら古い大会の保存を開始しない。送信済みの保存が後から返っても古い応答でトークンや表示を変更しない。 | [大会の一時保存](../apps/workspace-web/src/features/tournament-drafts/test/createWorkspaceTournamentDraftStorage.test.ts)、[パーツの一時保存](../apps/workspace-web/src/features/parts/test/saveWorkspacePartsDraft.test.ts) |
| レート再計算・担当一覧の確認 | 確定済み試合修正、大会の確定・日時変更・削除、管理者一覧の確認で、再読込後に古い結果を適用しない。 | [試合操作](../apps/workspace-web/src/features/matches/test/createWorkspaceMatchActions.test.ts)、[大会操作](../apps/workspace-web/src/features/tournaments/test/createWorkspaceTournamentActions.test.ts) |
| 管理フォーム | お知らせの新しい入力、選手切替、試合カードの手動選択、別大会の入力欄を、先行操作の応答で上書きしない。パーツは保存が返るまで一覧の更新操作を受け付けない。 | [お知らせ](../apps/workspace-web/src/features/notices/test/NoticesView.test.tsx)、[選手](../apps/workspace-web/src/features/players/test/PlayersView.test.tsx)、[試合結果](../apps/workspace-web/src/features/matches/test/MatchEntryView.test.tsx)、[大会](../apps/workspace-web/src/features/tournaments/test/TournamentsView.test.tsx)、[パーツ](../apps/workspace-web/src/features/parts/test/PartsView.test.tsx) |

## 合成テストの集計

上記の公開データ基盤、詳細分析、個人戦績、統計、および関連する管理画面・管理Workerを同じソースで実行し、92ファイル・529件が成功。大会の開催日更新は、決勝のみの大会のシード再抽選が起きないよう予選ありの大会で固定した。旧フォームでは対象のエラー表示を再現し、修正後は同じデータでエラーが後続のフォームに出ないことを確認した。

## この確認の範囲外

- 実本番・複数端末・実アカウントでの同時公開／書込、負荷や実端末の速度は未確認。合成の確認を本番の保証に使わない。
- 同じ選手・同じ試合を編集中に別の保存済みデータを読み込んだ場合の扱いは、選択を切り替える上記テストと別。常に上書きする／常に残すのではなく、未保存の編集と基準データを区別して検討する。
- 画面共通の通知は処理全体の結果を伝え、編集欄の通知とは別。異なる画面の通常操作から二つの処理を同時に開始できるかは個別経路で確認する。
