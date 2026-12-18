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

## ドラフトPR #38での対応状況

最初に棚卸しした固定値11箇所は次のように整理した。表の行番号は調査当時の基準を指す。

- 管理画面の編集領域1箇所は専用CSSクラスへ移設（`8462416`）。画面・印刷メディアと有効・無効の合成12条件で、枠、余白、最小幅、操作の無効化が同一。
- 公開・管理の総当たり表2箇所は、対戦なしセルの斜線SVGの位置と寸法だけをCSSへ移設（`8e0b134`）。この時点では背景指定を維持した。印刷CIで基準と候補をそれぞれのマークアップとCSSで描画し（`bb0448f`）、4人用1ページ・21人用3ページの全画素が一致。
- 公開リーグガイドの3位決定戦の記入欄2箇所は、左右のCSSクラスへ移設（`f24c15c`）。幅5種類×画面・印刷メディアの合成10条件で、見た目と位置は同一。
- 公開トップの文字6箇所は、渡された回転中心を `OpeningLayer` が切り抜き後の正しい値で常に上書きしていたため、未使用の指定を削除。切り抜きの座標と回転中心、演出中に更新する回転・透明度は変更しない。合成環境で読み込み、再生開始、着地・中盤・終盤、終了時のDOMと各スタイル値が、スタイル属性内の宣言順を除いて一致した。

## 状態別の固定値と、残す指定

- 対戦なしセルの背景指定2箇所は既存CSSだけで同じ見た目になるため、不要なインライン指定を削除。公開・管理の両方で無効セルの背景色・画像、斜線の位置、スマホ・PC・A4横の画素を比較した。CSSの読み込み順や印刷側の優先ルールは変更しない。
- 管理の決勝表の3位欄は左右で値が切り替わる。記入欄の端と対戦線の端を同じ台紙座標から計算しているため、座標をCSSに複製せず既存の計算を保持する。
- 切り抜き、ロゴの読み込み進捗、プレビューの可変座標、メニューの並び順、チャートの高さ、名簿の行高、台紙のレイアウトなど、実行時の値を含む13箇所は固定化しない。フレームごとに更新される演出指定も保持する。

元の27箇所のうち、静的な11箇所は移設・削除、状態別の2箇所は重複として削除。残る14箇所は上記の台紙座標1箇所と実行時の値13箇所。これはインライン指定の整理であり、すべての帳票や実機・本番の再検証ではない。
