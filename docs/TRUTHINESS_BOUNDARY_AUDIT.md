# 通常の真偽判定で値を取り違えないための監査（No.122）

[Coding Standards](CODING_STANDARDS.md) に従い、通常使う有効な値の `0`・`false`・空文字を、未指定・`null` と同じ意味と仮定しない。「真偽っぽく見える式」を機械的に置換せず、その値が表示・復元・計算・再試行のどれを変えるかで判定した。No.75（項目の値が表す意味）、No.58（変数名）、No.69（外部入力の形式）とは分ける。

公開実装115ファイルのASTで `??` 127、`||` 195、`&&` 373箇所を調査の入口にした。すべてが既定値を扱う式ではないため、条件の意味が変わる通常の領域を選んで回帰を確認した。管理ではフォーム・保存・復元、共有では純粋な人数・得点・集計、Worker/CLIでは短絡式が単純な真偽値か確定しなかった28箇所と公開状態の返却契約を照合した。網羅率や実環境の証明ではない。

| 通常の境界 | 意味と合成の証拠 |
| --- | --- |
| 公開順位・得点・勝率 | 前回比の `null` は未取得、0は変動なし。得点0は有効で、勝率0%は勝敗記録なしとは別。[順位](../apps/public-web/src/features/ranking/test/RankingView.test.tsx)、[大会詳細](../apps/public-web/src/lib/test/privateTournamentData.test.ts)、[統計](../apps/public-web/src/features/statistics/test/StatisticsView.test.tsx)。 |
| 公開の空集合・互換パス | 正常な空集計と、旧キャッシュで統計が未取得なのは別。大会別資産パスの空文字・欠落は従来どおり同じ月別読取へフォールバックする。[公開読込](../apps/public-web/src/lib/test/publicData.test.ts)と公開データの統合試験を維持。 |
| 詳細対戦の端末下書き | 記録0件の保存済み下書きならベイ構成を復元し、未保存なら選択も空。どちらも入力可能で送信処理は走らない。[詳細対戦UI](../apps/public-web/src/features/battle-analysis/test/BattleAnalysisView.test.tsx)。 |
| 管理の選手・試合・下書き | 確定trueに対して端末下書きの明示falseを保持し、変更として検出する。未入力と0点、旧ログインIDの空文字と未指定、下書き削除のnullと欠落を分ける。[端末名簿](../apps/workspace-web/src/features/players/test/playerWorkspaceSync.test.ts)および[値の意味表](CODING_STANDARDS.md)。 |
| 決勝進出枠 | A=0は未設定の既定人数と別で、UIに0を表示し保存用モデルにも残る。共有側ではA=0とA省略はどちらも枠を生成しない一方、入力の設定形は区別。[管理フォーム](../apps/workspace-web/src/features/tournaments/test/TournamentFinalsControls.test.tsx)・[共有決勝](../packages/tournament-core/src/test/finalsSettings.test.ts)。 |
| 集計・互換フラグ | 分母が無い場合の未取得と、分母0の表示0、勝敗なしのnullと0勝の0%を区別。比較関数の結果0で次の比較へ進む処理や未指定時の旧形式収集フラグは意図的な別規則。[集計](../packages/tournament-core/src/test/statisticsMetrics.test.ts)と統計の既存回帰を維持。 |
| Workerの公開状態 | 予約なしの通常公開状態でも `publication-reserved: false` と `error-code: ""` を省略しない。[公開状態の合成試験](../cloudflare-data/test/static-update.test.mjs)。差分の再利用不可 `false` は未指定の旧クライアントと別に扱う。 |

値を返す短絡式、対象が存在するかだけのガード、明示的に無効な値と未指定の区別、条件付きの互換フォールバックは別の目的を持つ。表の通常経路で、意味が違うのに同じ扱いにする箇所を探し、必要な回帰を追加した。外部データの全入力検証、実環境・認証・配信の確認、運用CLIの実行、公式データ変更は含まない。
