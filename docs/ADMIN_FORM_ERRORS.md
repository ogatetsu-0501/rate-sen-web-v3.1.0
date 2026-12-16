# 入力不足とフォームの操作失敗（Phase 4 / No.85）

入力条件を満たさないときは保存処理を開始しない。操作を開始した後に失敗した場合は、理由があればその文を表示し、空白だけなら操作ごとの案内を表示する。エラー表示を付けている要素や位置、業務処理、権限は変えない。

| 操作 | エラーの後に維持すること | 合成回帰 |
|---|---|---|
| お知らせの新規一時保存 | 同じ新規ID・本文・掲載日を使って再試行。操作中に別の記事を選んだ場合は、以前の応答を新しい記事に出さない。 | [お知らせ](../apps/workspace-web/src/features/notices/test/NoticesView.test.tsx) |
| 試合結果の保存 | 同じ試合カードと得点を維持。大会・試合を既に切り替えた場合は、以前の結果を新しいカードに出さない。じゃんけん順位のエラーは従来のダイアログ内に出す。 | [試合入力](../apps/workspace-web/src/features/matches/test/MatchEntryView.test.tsx) |
| 一時保存された大会の一覧と復元 | 一覧取得失敗と空一覧を区別。復元が失敗した場合は一覧を維持し、再度確認してから復元する。 | [下書き一覧](../apps/workspace-web/src/features/tournament-drafts/test/TournamentDraftPicker.test.tsx) |
| パーツとベイの保存 | パーツ名・ベイ構成を維持。ベイは同じ選手でやり直し、成功時だけ次の選手へ進む。 | [パーツ](../apps/workspace-web/src/features/parts/test/PartsView.test.tsx)、[ベイ](../apps/workspace-web/src/features/beys/test/BeyRegistrationView.test.tsx) |
| 大会の作成・更新 | 作成の大会名・開催日・参加順、更新の対象大会・開催日を維持。大会形式等の変更に伴う既存の確認を省略しない。作成エラーは作成欄だけに表示し、並行して開いた修正欄の入力には影響しない。 | [大会フォーム](../apps/workspace-web/src/features/tournaments/test/TournamentsView.test.tsx) |

| 選手の一時保存と旧方式の削除 | 失敗時に同じ選手と編集中の名前を維持し、明示操作で再試行。別の選手を開いた後には古い結果を適用しない。 | [選手フォーム](../apps/workspace-web/src/features/players/test/PlayersView.test.tsx) |
| 選手の独立ログイン設定 | 取得の失敗は再取得できる。保存の失敗は古い状態で自動再送せず、必ず再取得してから再開する。 | [ログイン設定フォーム](../apps/workspace-web/src/features/players/test/PlayerAuthSettings.test.tsx) |

| 管理者一覧と候補情報・操作の失敗 | 一覧・候補の取得失敗は空表示や読込中と区別。候補が確認されるまで操作は開かない。付与の失敗では対象を維持し自動送信しない。 | [管理者画面](../apps/workspace-web/src/features/admin-users/test/AdminUsersView.test.tsx) |

| 旧方式の統計生成 | 開始が拒否された場合は入力欄に通知。計算中の失敗は既存の画面側に通知し、下書きは変更しない。1〜100と未入力10の既存補正を維持。 | [統計フォーム](../apps/workspace-web/src/features/legacy-hosting/test/StatisticsAdminView.test.tsx)、[端末集計](../apps/workspace-web/src/features/statistics/test/useWorkspaceStatisticsDraft.test.tsx) |

対象は上記フォームだけ。旧方式の説明文をアラートに変更しない。サインイン、認証情報や権限の仕組み、外部APIのエラー形式、実際の保存・公開は今回の変更に含めない。

## 公開・管理の入力箇所の確認（2026-12-14 JST）

公開・管理の実装TSXを `<form`、`<input`、`<select`、`<textarea` で抽出し、formタグに依存しないボタン操作と下書き復元も加えた。結果は管理の入力を持つ19ファイル（formを持つ7ファイル）、公開の入力を持つ12ファイル（formを持つ1ファイル、ログインと初回設定の2フォーム）。入力・ボタンの無効化、送信前の業務検証、実行後のエラーと再試行を区別する。

| 操作のまとまり | 共通方針と意図的な例外 |
|---|---|
| 管理の選手・パーツ・大会作成／修正 | 必須・組合せ・数値の条件を各機能で検証してから保存。異なるフォームの失敗理由を相互に表示しない。選手フォームはボタンが明示されない送信を一時保存にし、公開の意図を推測しない。 |
| 管理の試合・採用ベイ・お知らせ・主担当／共同管理者・一時保存復元 | 画面のボタン起点でも入力や対象の前提を確認。対象が変わってから届いた古い結果は別フォームに適用しない。閉じた試合のダイアログ、復元前の確認、公開状態が不明なときの照会は一般的な再試行に置き換えない。 |
| 管理者・選手の独立ログイン設定 | 基準の取得を確認してから操作を開く。ログイン設定の保存結果が確認できない場合は同じ基準で自動再送せず、明示的な再取得。認証ゲートは内部例外を表示しない専用の案内。 |
| 旧方式の統計・帳票出力 | 統計は既存の1〜100補正と空欄時10を維持。開始拒否と計算失敗は二重表示しない。帳票のシード範囲・人数上限は帳票側で扱う。印刷プレビューと検索・選択・設定は保存フォームではない。 |
| 公開の通常ログイン・初回パスワード設定 | ログインは機密を表示しない既存の定型案内を維持。初回は確認値の不一致で開始せず、開始後のエラーはフォーム内で通知する。途中で中断した初回設定の注意・従来の認証接続先と入力属性は変えない。 |
| 公開の詳細対戦分析 | 送信前の件数・ベイ構成・対戦条件の確認を維持。失敗時は入力済み対戦を保持し、理由が空でも案内。自動送信しない。 |
| 公開の比較・3ベイ分析、組分け、リーグ案内、統計・個人戦績の絞り込み | 数値と選択条件は計算・参照の目的別に検証する。公開やサーバー保存を起こさない計算、検索・集計切替を保存フォームに統合しない。 |

共通ルールは、異常時の有効な説明を維持し、空の理由は操作別に補うこと。公開と管理は同じ文言選択処理を使い、フォームの通知は `role="alert"` を持つ既存部品で各画面内に表示する。外部データや権限の検証を画面の入力チェックで代替しない。エラー通知だけでフォーカスを移動させず、業務上のダイアログを閉じた後の復帰は個別の回帰で保つ。

回帰の入口: [選手](../apps/workspace-web/src/features/players/test/PlayersView.test.tsx)（空白の名前・明示のない送信）、[帳票](../apps/workspace-web/src/features/export/test/ExportView.test.tsx)、[管理認証](../apps/workspace-web/src/features/auth/test/AuthGate.test.tsx)、[公開ログイン](../apps/public-web/src/features/personal-results/test/PersonalResultsAutofill.test.tsx)、[対戦送信](../apps/public-web/src/features/battle-analysis/test/BattleAnalysisView.test.tsx)（確認取消し・無理由の失敗・記録保持）。合成フォームと既存CIで確認する。実機の読み上げ、公開／管理APIの入力サイズと権限の統一、実アカウントによる一時保存・復元、本番配信の検証は別項目。

## エラー出力の確認範囲（No.110）

基準 Draft #38 `5d991db`。コードと合成試験を照合した。実サービスの例外・本番ログ・資格情報は取得していない。HTTPステータス／JSON包み（No.106）や旧配信の互換とは別に、**利用者や運用者の出力にどの文言を載せるか**を判定する。

| 対象 | 意図して保持する案内・形式 | 根拠と未確認範囲 |
| --- | --- | --- |
| 現行・公開画面 | 通常ログインは定型案内。ログイン後統計では鍵が未準備と判定できる場合だけ専用案内。未知の鍵取得失敗は固定日本語で表示する | [統計フックの合成試験](../apps/public-web/src/features/statistics/test/useAuthenticatedStatisticsDataAdmin.test.ts)。鍵取得以外の公開範囲確認・大会復号で発生する想定外の例外は同じ保証を持たない |
| 現行・管理画面 | ログイン設定のトークン・通信取得失敗は取得／保存別の定型案内。期限、競合と再読込、照合未確定など、既知で次の行動を示す日本語は維持 | [権限設定フォーム](../apps/workspace-web/src/features/players/test/PlayerAuthSettings.test.tsx)、[公開クライアント](../apps/workspace-web/src/features/publish/test/staticPublicationClient.test.ts)。この保証は上記の操作に限り、他の管理操作の例外出力は未確認 |
| 現行・Worker | JSONの構文不正、型付きの業務エラー、確定履歴取得の既知障害には用途別の固定文。具体的な既知案内は保持 | [共通応答変換](../cloudflare-data/routes/worker-http.mjs)、[確定履歴の合成障害試験](../cloudflare-data/admin/test/static-rating-history.test.mjs)。固定文の確認は既知の例外に限る。想定外の依存失敗の出力は別途検証する |
| 手動運用CLI | コード更新／正式同期では許可した文言やHTTP番号と固定案内を保持。認証Secret更新は固定案内。初回退避のレポート読取は本文断片やパスを出さない | [コード更新](../cloudflare-data/static-code-cli.mjs)、[正式同期](../cloudflare-data/official-resync-cli.mjs)、[退避レポート合成試験](../cloudflare-data/test/bootstrap-report-read.test.mjs)。初回退避のレポート読取以外は別途検証する。旧CLIを停止できるという判断にも使わない |

**完了判定:** 現行の公開／管理／Workerと、配備・移行に使う手動CLIを別々に判定する。それぞれで通常の入力違い・既知の競合・想定外の依存失敗について、利用者に必要な固定日本語だけが出ることを合成試験で示す。CLIで調査に必要な出力は、操作名・処理段階・確認済みHTTP番号など所定の項目だけを残す。未知の内部例外や入力断片を表示しないことを確認する。上記の未確認経路が残るため、No.110は完了としない。
