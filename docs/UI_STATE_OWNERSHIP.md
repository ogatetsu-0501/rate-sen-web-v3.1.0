# 画面状態の持ち方（Phase 4 / No.78）

[状態の更新順](UI_STATE_TRANSITIONS.md)とは別に、同じ情報を二箇所で保持していないかを確認する。読み込みの段階や入力値が似ていても、片方からもう片方を常に再現できないなら同じ状態ではない。

以下の検索で現在の管理・公開ソース44ファイル・213行を候補に抽出した。値が別々に変わるかを次表の対象で追跡した。件数は静的な検索結果で、全画面の操作を検証した件数ではない。

```sh
rg -n 'useState\s*(<|\()' apps/{workspace-web,public-web}/src --glob '*.{ts,tsx}' --glob '!**/test/**'
```

| 対象 | 判断と根拠 |
|---|---|
| [大会を新規作成](../apps/workspace-web/src/features/tournaments/useTournamentCreateDraft.ts) | **整理済み。** 予選試合数の代表値は、リーグ人数別の選択値から求める。フォームでは人数別設定が元で、保存形に数値項目を引き続き出す (`80fe147`)。 |
| [管理の読込](../apps/workspace-web/src/app/useWorkspaceRefreshLifecycle.ts) | **整理済み。** 画面全体の読込中は `loadState === "loading"` から求める。通常の更新・保存を表す画面の操作中フラグと、取得結果を採用する世代管理は別 (`7c057fd`)。 |
| [公開の大会履歴](../apps/public-web/src/features/tournament-history/TournamentHistoryView.tsx) | **整理済み。** カードの詳細取得を未取得・取得中・失敗・取得済みの一つの状態にし、エラーと詳細が同時に残らない形にした。開閉はDOMが保持し、公開版の切替はカードのキーで引き続き区別する。 |
| [既存大会を修正](../apps/workspace-web/src/features/tournaments/useTournamentEditDraft.ts) | **保持・要個別検証。** 画面が要求した大会と入力欄に適用済みの大会は切替時点が異なり、旧方式には別の選び方もある。人数別試合数が欠けた旧大会では [保存済みの代表値](../apps/workspace-web/src/features/tournaments/tournamentFormModel.ts) が入力の既定値となる。新規作成と同じ方法で消すと、既存設定や保存互換性が変わりうる。 |
| [管理画面の認証表示](../apps/workspace-web/src/features/auth/AuthGate.tsx) | **整理済み。** 確認中・認証済み・未認証を一つにまとめ、利用者と確認済み権限は同じ結果としてだけ保持。以前の照会を無視する世代チェック、現在の権限が不明なら編集画面を表示しない保護、サインアウトの扱いとフォームの案内は変更しない。 |
| [現行管理の候補名簿](../apps/workspace-web/src/features/admin-users/StaticAdminUsersView.tsx) | **整理済み。** 候補の取得と失敗を同一要求の結果として保持。閲覧者・元の名簿・再取得のいずれかが変わったら以前の候補や失敗を表示しない。認証原本・権限の読み書きは変更しない。 |
| [大会の管理者候補](../apps/workspace-web/src/features/tournaments/useTournamentManagers.ts) | **整理済み。** 一覧か失敗かは同じ取得の排他的な結果。表示できなくなった後、表示を再開した直後は古い候補や案内を使わない。大会だけの切替では従来どおり一覧を再取得せず、未保存の担当者選択と取得結果は独立して保持する。 |
| [試合の入力](../apps/workspace-web/src/features/matches/MatchEntryView.tsx) | **保持。** 入力中のスコア・不戦指定・じゃんけん順は、確定結果と別。送信の前後で異なり、保存失敗後は未保存の入力を残す。 |
| [管理の選手・履歴](../apps/workspace-web/src/app/useWorkspaceController.ts) | **保持。** 端末で編集した選手と確定済み選手は同期前に異なり、比較して未反映を表示する。レートの公開基準や端末パーツの未反映情報も、表示のデータが存在するだけでは決まらない。 |
| [管理の閲覧専用プレビュー](../apps/workspace-web/src/features/parallel-preview/ParallelPreview.tsx) | **整理済み。** 確定データと取得エラーを排他的な結果にし、取得中は現在の要求に結果がないことで判定。利用者や閲覧範囲の変更直後、Effectより先の描画でも旧結果を表示しない。帳票の開閉は別の表示操作として保持し、保存・公開は出さない。 |
| [公開データの読込](../apps/public-web/src/app/usePublicPageData.ts) | **整理済み。** 全体取得の待機・取得中・成功・失敗を一つにし、初回読込中表示、手動更新中、失敗表示をそこから導く。一方、古い表示の有無と統計だけの再試行は全体取得と独立して残す。 |
| [個人戦績](../apps/public-web/src/features/personal-results/usePersonalResultsData.ts) | **段階ごとに整理済み。** 選手を選べる範囲の取得と、選択済み選手の大会結果の取得は別段階として保持し、各段階の成功・失敗・待機を一つの状態で表す。利用者・公開一覧・版が変わった最初の描画で旧範囲と戦績を表示せず、選手を切り替えた時点で以前の戦績を隠す。読み込み中に別の利用者へ変わった場合も旧通信の結果を表示へ使わない。合成テストで確認。 |
| [詳細対戦の投稿一覧](../apps/public-web/src/features/battle-analysis/BattleAnalysisView.tsx) | **整理済み。** 読込中・成功・失敗を一つの状態にし、失敗時のみ理由を持つ。投稿一覧と勝率比較が同じ状態を見る。再取得前に表示済みの記録、未送信の履歴、取得中の成功投稿は別の情報なので保持する。 |
| [詳細対戦の入力下書き](../apps/public-web/src/features/battle-analysis/BattleAnalysisView.tsx) | **整理済み。** アカウント切替に伴う表示と読み込みを機能入口のキーで同時に初期化し、初期値の読込みを別のEffectで繰り返さない。公開アプリの従来の切替を機能内で保証。識別子が同じ再描画では入力を維持し、別の利用者の下書きへ以前の入力を書いたり、完了した古い送信通知を別の利用者へ出したりしない。 |
| [ログイン後の統計](../apps/public-web/src/features/statistics/useAuthenticatedStatisticsData.ts) | **整理済み。** 読込中・取得済み・失敗を一つの状態にし、取得済みだけに名簿・大会結果・役割がある。利用者・一覧・公開番号のどれかが変わると、Effectで再取得を始める前の描画でも旧結果を使わない。選手選択はユーザー操作なので別で保持し、再取得時は従来どおり初期化する。空のエラーには共通の表示文を使う。 |
| [3ベイ分析の表](../apps/public-web/src/features/battle-analysis/ThreeBeyOrderResults.tsx) | **保持。** 組み合わせ表を閉じたときも、再度開く位置としてページ番号は残る。開閉とページ番号を同じ情報とはみなさない。 |
| [公開トップの冒頭演出](../apps/public-web/src/features/home/useTopOpeningAnimation.ts) | **整理済み。** 待機・開始済み・終了を一つの状態にし、画像待ちだけが進捗数値を持つ。読み込み途中はタイムラインを開始せず、開始時の100%、最大待機時間、Escape、動きを減らす設定、離脱時の後始末を保つ。 |
| [公開の総当たり表](../apps/public-web/src/features/tools/ToolsView.tsx) | **保持。** 人数によって既定試合数は決まるが、同じ人数でユーザーが別の有効試合数を選べる。人数変更時に既定値へ戻る挙動を維持する。 |

[大会履歴の合成回帰](../apps/public-web/src/features/tournament-history/test/TournamentHistoryView.test.tsx)では、失敗理由が空でも再試行が表示されること、再試行中に別の取得を始めないこと、同じ公開版では成功後に再取得しないこと、公開版が切り替わった場合は古い応答を使わないことを確認した。管理の取得と新規作成には [読込の合成回帰](../apps/workspace-web/src/app/test/useWorkspaceControllerRefresh.test.tsx)・[新規作成の合成回帰](../apps/workspace-web/src/features/tournaments/test/TournamentCreateForm.test.tsx)がある。記載対象以外のフォーム全項目・外部ストア・本番動作はこの確認に含めない。

## 再抽出（2026-12-14 JST）

同じ検索条件で現時点の実装は47ファイル・200行。前回とファイル構成が異なるため、件数差をそのまま今回の削減数とはみなさない。今回の3範囲では、詳細対戦のアカウント境界と初期化の二重実行、閲覧専用プレビューの読込フラグと結果、冒頭演出の3つの表示状態を整理した。

選手の一時入力と保存済み情報、権限・開始条件と通信の進捗、要求した大会と反映済みのフォーム、集計対象や件数のユーザー選択は別々に変わるため保持する。また、旧大会の人数別試合数と代表値は、項目欠落時の動作だけでなく、異なる人数のリーグで最後に変更した代表値を保存してきた互換を含む。人数別設定の先頭を一律に使う変更は行わない。

## 対象範囲と残す状態の根拠（2026-12-14 JST）

同じ公開・管理の実装検索を最終候補で再実行した結果、47ファイル・195行。管理は26ファイル、公開は21ファイル。1行に複数呼び出しがある場合を含め、値を設定する場所と、読み出している画面・通信・保存の目的で分類した。行数は抽出の再現用で、画面の高速化やstate削減の総数ではない。

| 機能・対象 | 状態の持ち方 |
|---|---|
| 公開の入口・共有取得・初回演出（App、usePublicPageData、useTopOpeningAnimation） | URL、メニュー、利用者通知、演出の再生単位は別。全体取得の結果と冒頭の段階は統合し、キャッシュの有無と統計のみの取得は独立させる。 |
| 公開の詳細対戦・3ベイ（BattleAnalysisBatchList／View、ThreeBeyOrderResults／View、useBattleAnalysisBatches、useThreeBeyAnalysisWorker） | 下書きは利用者キーで初期化して二重読み込みをなくす。取得中でも表示済み投稿と新しく保存した投稿を保持できるよう、一覧・進捗とは別。表示件数、比較用入力、表示を閉じた際も保持するページ番号、Workerの別段階の要求は別。 |
| 公開の個人成績・認証（PersonalResultsView、usePersonalResultsData） | 通常ログインと初回パスワード設定は異なる入力・復旧手順。利用者に紐づく候補範囲と選択後の結果は別要求とし、各要求内の待機・結果・失敗はまとめる。 |
| 公開の統計（StatisticsView、AuthenticatedStatisticsDashboard、PersonalAnalyticsDashboard、StatisticsPartCard、StatisticsScatterPlot、useAuthenticatedStatisticsData） | 期間・項目・得点範囲などは独立する操作。選べない期間から最初の有効期間へ移る場合は選択も更新し、消えた期間が復活しても勝手に戻さない。異なるカード・表の開閉は共通フラグにしない。取得済みの本人範囲と読み込み状態は構造で区別。 |
| 公開の残り（LeagueGuideView、TeamBuilder、ToolsView、TournamentHistoryView） | 参加人数と抽選の結果・履歴、名簿の検索条件と選択済みID、用途別の既定試合数と入力値は独立。大会の詳細取得は一つの状態、カードの開閉は別。 |
| 管理の入口・確定／未確定状態（WorkspaceShell、useWorkspaceController、useWorkspaceRefreshLifecycle、useWorkspaceRatingFallback） | ページ・選択大会・読込・操作ロックは別。保存済み選手／レートと編集中データ、予約・下書きのトークン、端末由来の計算再現値は片方から推測できない。読込表示は段階から導く。 |
| 管理の認証・名簿・確認（AuthGate、AdminUsersView、StaticAdminUsersView、ParallelPreview、PlayerAuthSettings、PlayersView） | 確認済みの利用者・権限は組にする。現在の要求の候補・確定データ・失敗を各画面で管理し、古い結果を出さない。編集値と取得済みの基準値は保存結果不明時の再読込、権限、差分の照合に必要なので残す。 |
| 管理の大会・試合（TournamentsView、TournamentDraftPicker、useTournamentCreateDraft／EditDraft／Managers、useBlankLeagueSheets、MatchEntryView、useMatchEntrySelection／ScoreDraft） | 新規と修正の失敗は別。人数別の入力から導ける新規の代表値は導出し、旧大会の代表値は後方互換のため残す。保存が反映されてから次へ進む要求と、確定後に最初の未入力へ移る要求は別。未保存得点・作成済みの帳票・決着済み結果も別。 |
| 管理の残り（BeyRegistrationView、ExportView、HostingPublishView、StatisticsAdminView、NoticesView、PartsView、useWorkspaceStatisticsDraft） | パーツ検索文字列・種類・ベイ構成や、初期値と編集中／生成済みの原本は目的別。独立帳票は生成時の組み合わせを印刷まで固定する。総当たり順の探索には時間上限があるため、表示のたびに再計算する方式へ変えない。公開進捗と統計の編集入力・端末保存結果も別。 |

残した状態に既存の独立性があることを確認し、取得結果を使う条件、旧形式の互換、操作中の入力を守る合成テストを通した。対象はアプリ内の重複保持と流れで、外部サービスの状態管理、実アカウント・本番書込み、実機の読み上げや応答速度の測定は含まない。
