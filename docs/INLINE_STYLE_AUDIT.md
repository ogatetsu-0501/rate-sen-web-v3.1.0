# インラインスタイルの棚卸し（Phase 7 No.94）

基準: [`79332f9`](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/commit/79332f9609cc9f309f0cacd36affddc309fbe3b9)。アプリ・共通パッケージの実装 JSX / TSX 70ファイルの構文から、明示された `style` 属性27箇所を抽出。対象11ファイルと、別に確認した演出処理1ファイルの内容は基準コミットと一致。テスト・生成物・依存ライブラリは対象外。ブラウザが生成した属性やオブジェクトの展開から渡る値の網羅ではない。

- 固定: 11箇所。優先は管理画面のfieldsetの枠・余白と、2種類の総当たり表の斜線SVG。
- 状態別の固定値: 3箇所。条件をクラス化できる候補だが、画面・印刷のカスケードと台紙座標を保持してから移す。
- 実行時の値を含む: 13箇所。データに追従するため固定化しない。固定寸法と可変座標の混在は、利点がある場合に別途分離を検討。
- 別枠: [公開トップの演出処理](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/useTopOpeningAnimation.ts)はフレームごとに位置・透明度などを更新する。演出の値を固定CSSへ移さない。

| 箇所 | 分類 | 判断と検証事項 |
| --- | --- | --- |
| [OpeningLayer.tsx:39](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/OpeningLayer.tsx#L39) | 実行時の値あり | 切り抜きの位置、寸法、支点と合成スタイル。型付き計算を維持。 |
| [TopOpeningAnimation.tsx:43](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L43) | 実行時の値あり | 読み込み進捗の幅を反映。 |
| [TopOpeningAnimation.tsx:57](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L57) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [TopOpeningAnimation.tsx:62](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L62) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [TopOpeningAnimation.tsx:71](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L71) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [TopOpeningAnimation.tsx:76](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L76) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [TopOpeningAnimation.tsx:81](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L81) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [TopOpeningAnimation.tsx:86](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/home/TopOpeningAnimation.tsx#L86) | 固定 | 文字ごとの回転支点。既存の文字固有クラスに同じ値を置き、演出の開始・中間・終了を比較。 |
| [LeagueGuideView.tsx:291](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/league-guide/LeagueGuideView.tsx#L291) | 実行時の値あり | テンプレートの座標または王冠の高さに追従。固定の幅・高さだけの分離は別途検証。 |
| [LeagueGuideView.tsx:311](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/league-guide/LeagueGuideView.tsx#L311) | 実行時の値あり | テンプレートの座標または王冠の高さに追従。固定の幅・高さだけの分離は別途検証。 |
| [LeagueGuideView.tsx:320](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/league-guide/LeagueGuideView.tsx#L320) | 実行時の値あり | テンプレートの座標または王冠の高さに追従。固定の幅・高さだけの分離は別途検証。 |
| [LeagueGuideView.tsx:330](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/league-guide/LeagueGuideView.tsx#L330) | 固定 | 3位欄の左右別座標。帳票テンプレートと公開プレビューの整合を確認し、画素差を検証。 |
| [LeagueGuideView.tsx:335](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/league-guide/LeagueGuideView.tsx#L335) | 固定 | 3位欄の左右別座標。帳票テンプレートと公開プレビューの整合を確認し、画素差を検証。 |
| [Navigation.tsx:84](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/navigation/Navigation.tsx#L84) | 実行時の値あり | 表示項目の順序をCSS変数に渡す。 |
| [ChartJsCanvas.tsx:55](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/statistics/components/ChartJsCanvas.tsx#L55) | 実行時の値あり | 呼び出し側で指定するチャート高さ。 |
| [GuestLeagueSheet.tsx:93](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/tools/GuestLeagueSheet.tsx#L93) | 状態別の固定値 | 対戦なしの場合の背景。既存クラスと印刷・画面の優先順位を照合。 |
| [GuestLeagueSheet.tsx:155](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/public-web/src/features/tools/GuestLeagueSheet.tsx#L155) | 固定 | 対戦なしの斜線SVGの位置と寸法。既存のデータ属性に限ったCSS候補、印刷も検証。 |
| [WorkspaceShell.tsx:119](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/WorkspaceShell.tsx#L119) | 固定 | fieldsetの既定枠・余白・最小幅を無効にする値。専用クラスに移す候補。disabledの条件は保持。 |
| [LeagueSheet.tsx:126](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/LeagueSheet.tsx#L126) | 状態別の固定値 | 対戦なしの場合の背景。既存クラスと印刷・画面の優先順位を照合。 |
| [LeagueSheet.tsx:188](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/LeagueSheet.tsx#L188) | 固定 | 対戦なしの斜線SVGの位置と寸法。既存のデータ属性に限ったCSS候補、印刷も検証。 |
| [ParticipantRosterSheet.tsx:47](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/ParticipantRosterSheet.tsx#L47) | 実行時の値あり | 人数と行数から算出する印刷行高。mm単位を保持。 |
| [CanvasBrackets.tsx:61](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/CanvasBrackets.tsx#L61) | 実行時の値あり | 印刷台紙の配置座標。固定寸法との分離は別途、A4印刷で比較。 |
| [CanvasBrackets.tsx:76](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/CanvasBrackets.tsx#L76) | 実行時の値あり | 印刷台紙の配置座標。固定寸法との分離は別途、A4印刷で比較。 |
| [CanvasBrackets.tsx:94](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/CanvasBrackets.tsx#L94) | 状態別の固定値 | 左右2値の3位欄。定数の二重管理を避け、変更する場合は座標と印刷を比較。 |
| [CanvasBrackets.tsx:143](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/CanvasBrackets.tsx#L143) | 実行時の値あり | 印刷台紙の配置座標。固定寸法との分離は別途、A4印刷で比較。 |
| [FlowBrackets.tsx:61](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/FlowBrackets.tsx#L61) | 実行時の値あり | 大会ラウンド数に応じた左右列数。 |
| [FlowBrackets.tsx:103](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/79332f9609cc9f309f0cacd36affddc309fbe3b9/apps/workspace-web/src/features/export/bracket/FlowBrackets.tsx#L103) | 実行時の値あり | 大会ラウンド数に応じた左右列数。 |

## 進め方

1. 管理画面のfieldsetは専用クラスを使い、PCと狭幅の枠・余白・横あふれ、および下書きによる操作停止を比較する。
2. 公開・管理の総当たり表は、対戦なしセルを画面用と印刷用で比較する。斜線の位置と無効セルの背景は、先にCSSの読み込み順・詳細度を確認する。機能とCSSが一体なら同じ変更に含める。
3. 公開トップの回転支点、トーナメント台紙の固定座標はまとめて比較してから移す。回転や帳票の見た目が一致しない場合は保持する。

この資料は仕分けのみ。CSS移動と表示差分の検証は未実施。No.94はここでは完了にしない。
