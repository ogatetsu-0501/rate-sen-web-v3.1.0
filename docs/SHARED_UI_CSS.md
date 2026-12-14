# ボタン・フォーム・テーブルの共通CSS（Phase 7 No.92）

新しい共通UIを追加する前に、同じ用途の既存ルールへ寄せる。公開と管理、画面と印刷で異なる値は残す。共通化はセレクターの優先度、ファイルの読み込み順、操作状態が変わらないものに限る。

| 対象 | 共通にする場所 | 個別に残すもの |
| --- | --- | --- |
| 公開の主・副ボタン | [login-and-personal-results.css](../apps/public-web/src/styles/login-and-personal-results.css) の外形・hover、[brand-redesign.css](../apps/public-web/src/styles/brand-redesign.css) のブランド装飾 | 主・副の通常配色、副のhover文字色、主の無効時、既存のキーボードフォーカス。タブや選択ボタンの状態とは別。 |
| 管理の主・副ボタン | [workspace-base.css](../apps/workspace-web/src/styles/workspace-base.css) の認証／主アクション外形と主・副の無効状態 | ヘッダー、管理ナビ、保存・集計、破棄等で異なる状態表示。公開側の配色とは共有しない。 |
| 管理の入力欄・枠 | [workspace-base.css](../apps/workspace-web/src/styles/workspace-base.css) の入力・選択・複数行とラベル、参加選手／ベスト4枠 | 複数行だけのリサイズ・行間、チェック欄の横並び、選択リストの寸法。公開ログインフォームは独立。 |
| 帳票用入力 | [export-tools.css](../apps/workspace-web/src/styles/export-tools.css) の総当たり選択とトーナメントの選択／人数入力に共通の外形・余白・色 | 欄幅の指定対象、用紙・印刷時の操作部品非表示。 |
| 公開の横スクロール表 | [mobile-and-overflow.css](../apps/public-web/src/styles/mobile-and-overflow.css) の内容幅とスクロール、[content-and-tables.css](../apps/public-web/src/styles/content-and-tables.css) の外観・見出し | 個人分析・成績・リーグガイド等が古い折り返しを解除する固有ルール、ランキングや大会詳細の表示列。 |
| 管理の資料・帳票 | [workspace-base.css](../apps/workspace-web/src/styles/workspace-base.css) の総当たり表、[participant-roster.css](../apps/workspace-web/src/styles/participant-roster.css) の名簿、[tournament-brackets.css](../apps/workspace-web/src/styles/tournament-brackets.css) のトーナメントと固有ルール | 名簿の手書き欄幅、総当たりの固定寸法、トーナメント表の線・空き枠。公開側の内容幅や画面用スクロールには寄せない。 |

## 確認済みの変更

- 管理入力 `e1929c9`：単行・選択・複数行で共用。4種類の合成入力とお知らせ本文の寸法／スタイルを、390px と 1280px で比較。
- 帳票フォーム `b856f88`：3つの選択／人数指定ルールの共通指定を一つに。5幅の画面と、総当たり・名簿・トーナメントの合成印刷26ページが一致。
- 公開ボタン `9af4c13`：主・副のhoverで共通の背景・枠・移動量を一つに。チーム生成の実画面と無効な補助ボタンを2幅×7表示状態で比較。
- 管理大会フォーム `87c9a50`：参加選手枠とベスト4枠の枠線・余白・見出し色を一つに。実フォーム5幅で画像・寸法・スタイルが一致。
- 個人分析の表 `8ff34ec`：後段で常時上書きされる旧カード指定9件だけ削除。実コンポーネントの画像・表レイアウト・横スクロールが8幅で一致。

- 公開の横スクロール：共通スタイルの読込順を維持し、後段と同じ先行の `overflow-x` だけ削除。スクロールバーの色は残す。実ランキング・大会詳細・個人分析の合成表示を11幅（390、639〜641、679〜681、979〜981、1280px）で比較し、画像・寸法と3つの表を140pxずつ横に動かせることが一致。画像比較用の環境では演出だけ停止。

合成データと隔離ブラウザでの比較。実ログインや本番、全端末・支援機器での動作、別テーマの統合を確認したものではない。CSS変数、クラス命名、実機でのアクセシビリティは別項目。

## 対戦分析の勝率と決まり手（Issue #30 No.36、部分）

選択中の対戦と送信済みカードの勝率表示は共通の左右表示を使う。
0%／100%と勝率を計算できない場合のダッシュを区別する。
決まり手の表は下書き、サーバー比較、投稿カードで共用し、
各表の行データと分母の説明、保存済みカードの元の記録は変更しない。
