# 管理フォームでの入力不足と操作失敗（Phase 4 / No.85・部分）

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
