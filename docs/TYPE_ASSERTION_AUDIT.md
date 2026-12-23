# 不要な型アサーションの監査（No.74）

基準は Draft #38 の `c47e076`。ルートの `tsconfig.json` を TypeScript の `createProgram` で読み、公開・管理・共通パッケージの実装TS/TSXを確認した。テスト、フィクスチャ、型宣言、依存、生成物を除外。構文木の型アサーションと非nullアサーションを数え、二重変換はそれぞれ1ノードとした。リテラル型を保持する `as const` 42件は別枠。

| 範囲 | 実装ファイル | 型アサーション　前 → 後 | 非null　前 → 後 |
| --- | ---: | ---: | ---: |
| 公開 | 114 | 15 → 15 | 1 → 1 |
| 管理 | 181 | 32 → 31 | 1 → 1 |
| 共通パッケージ | 53 | 11 → 5 | 2 → 2 |
| 合計 | 348 | 58 → 51 | 4 → 4 |

型情報と実行時の挙動を維持して7件を削減した。外部・端末データの境界に残した型指定を実行時の検証とみなさない。部分検証を完全な検証と誤認しないため、追加の形式確認は No.67〜69、旧データの契約は互換性の対象として別に追う。以下の位置は変更前のソース。生成JSに差がないことは、変更した4実装ファイルのソースマップを除いた生成結果で比較する。

## 公開側 No.74（fifteenth、静的確認）
tsconfig の TypeScript Program 内 apps/public-web/src/ を起点に、宣言ファイル・test/tests フォルダを除いた114ファイルを構文木と型チェッカーで確認。as const 以外の型アサーション15件、非null断言1件。式の推論型と断言後の型が同一の箇所は0。以下の行は調査時点。断言は実行時の検証ではない。

### ローカルな不変条件・ライブラリ型との境界（5件）
- features/home/openingLetterMotion.ts:62 — 固定文字の辞書。Object.keys が string[] に広げるキーを PinnedLetterKey[] に限定。
- features/navigation/Navigation.tsx:84 — CSSカスタムプロパティをReactの CSSProperties として渡す。
- features/battle-analysis/threeBeyPrediction.ts:119 — 固定長の得点集計を同じ長さの確率列へ変換。map が失うタプル型を復元。
- features/statistics/authenticatedStatistics.ts:16 — 内部の Record<BeyFeatureType, string> を列挙し、Object.entries が広げるキーの型を復元。
- main.tsx:8 — 唯一の非null断言。標準入口 apps/public-web/index.html:50 に root 要素がある。別ホストのDOMまで保証しない。

### 旧Firestore等の読取境界（5件）
- lib/firebase/personalData.ts:13 — アカウント取得後に有効性を判定。DocumentData は AccountRecord 全体を保証しない。
- lib/firebase/personalData.ts:40 — 管理者の選手一覧。管理IDで整列。全項目の形式検証は別課題。
- lib/firebase/personalData.ts:51 — 本人に紐付く選手。ログイン有効フラグが明示的にfalseの行だけ除外する旧互換を維持。
- lib/firebase/personalData.ts:62 — 個人データ用の鍵文書。存在確認と内容の型保証は異なる。
- features/battle-analysis/battleAnalysisFirestore.ts:21 — 対戦分析側の鍵文書。同様にFirestoreの返却型だけでは内部形式が確定しない。

### 絞り込みと端末保存（6件）
- features/tools/TeamBuilder.tsx:28 — 旧履歴の配列要素を Partial<TeamRound> として項目検査。削除だけでは any に戻る。
- features/battle-analysis/battleAnalysis.ts:92 — object から候補の左右・決まり手を取り出し許容値を調べる。
- features/battle-analysis/battleAnalysis.ts:245 — バッチ候補の版、配列、件数、イベント等を検査。部品配列の各要素までは保証しない。
- features/battle-analysis/battleAnalysisStore.ts:78 — 送信保留の保存値。指紋一致だけではID・作成日時の型までは保証しない。互換性を決めてから別途検証する候補。
- features/battle-analysis/BattleAnalysisView.tsx:41 — 端末下書きの候補。JSON.parse の any を Partial に限定。
- features/battle-analysis/BattleAnalysisView.tsx:48 — 左右の部品配列・イベント件数と内容の確認後に下書きとして返す。部品の各要素までは未確認。

今回、単純削除で型情報と既存挙動が保たれると立証できた箇所はない。外部・保存境界の追加検証は移行方針と合成回帰が必要。実データの確認・実装変更なし。

## 管理側（パスは apps/workspace-web/src からの相対）

apps/workspace-web/src と legacy の実装TS/TSX 181ファイル（test/tests/fixtures・テスト/宣言除外）。TS構文木の as const 以外33ノード（as 32、非null 1、山括弧0）。二重変換2行を各1箇所と数えると31箇所。legacy/直下は0、以下src/相対。外部型の妥当性を保証する検査ではない。

- main.tsx:6 非null。起動HTMLのroot前提。明示的な欠損ガードは実行変更のため残す。
- lib/publishedWorkspace.ts:141 オブジェクト判定後の一覧フィールドをunknownで調べる辞書。
- lib/workspaceStore.ts:51,52 先行の配列判定は別変数化され、可変オブジェクトの任意プロパティを型上確定しない。:88,100 IndexedDBの通常・旧データanyをPartialに限定、下流の正規化に渡す。
- features/admin-users/AdminUsersView.tsx:178,228 selectの文字列→WorkspaceRole。選択値の検証追加は別案件であり、省略不可。
- features/legacy-hosting/hostingPublisher.ts:138 2件。204のundefined→TとJSONのPromise<any>→Promise<T>。前者は戻り値契約を再考すべき。後者は除去してもany依存が強まるだけで応答検証にはならない。
- features/parts/partsStore.ts:15 object→Partialで配列プロパティを検査。構造上代入可能でも単純除去でobjectからアクセスできなくなる。
- features/players/PlayersView.tsx:41 Object.keysをフィールド集合として比較。:131 nativeEventのsubmitter取得。狭めるには動作境界の検討が必要。
- features/publish/cloudflarePublicationProtocol.ts:27,51 状態の検査前Partialと受入後の確定型。:130 2件、検査済みの基本項目と未展開の任意フィールドを持つ旧原本をunknown経由で受け渡す。完全な受信検証ではない。
- features/publish/staticPublicationClient.ts:46 計算入力の版・申請・配列形式等の検査前に使う型。詳細検証の分担はNo.68/69に残す。
- features/statistics/statisticsStore.ts:31,33 端末JSONのPartialとsource-key/data存在判定後の型。ネストの検証は別途。
- features/tournament-drafts/draftModel.ts:14,17 メタデータ/大会ID確認前とJSON構造確認前の型。
- features/tournaments/TournamentTransferGuide.tsx:32 正規表現ABCに限定した捕捉文字列。リーグ名集合の推論はできない。
- features/workspace-drafts/draftModel.ts:28,83 メタデータ検査とrecord-id検査。:110 2件、種別別検証を経た辞書を判別共用体へ渡すunknown経由変換。
- features/workspace-drafts/firestoreDrafts.ts:28,40,93,111 Firestoreの存在確認後に操作中下書きを読む境界。existsだけでは全項目が検証されないため、削除ではなく別途契約検証が必要。
- lib/firebase/players.ts:34 **除去**。DocumentDataは既存のnormalizeStoredPlayer引数Record<string, unknown>に代入可能、関数内部のunknown境界も不変。変更後32ノード30箇所。
- lib/firebase/privateData.ts:12 Firestoreから鍵管理文書型を得る境界。必須項目の実行時確認とは別の型指定。

単一変更の生成JS同一、対象型検査・ESLint成功。既存の公開読取10＋一時コピー内のFirestoreモック2（通常/サーバー、順序と旧項目の正規化）計12件が前後とも成功。実通信なし。型指定が残る全経路の安全性やNo.74全体の完了を主張しない。

## 共通パッケージ

- `packages/shared/src/publishedTournamentAssetValidation.ts:61`（2件維持）：旧月別の外枠を検査後、`unknown` を経由して月別構造を渡す。大会行は使用時にも照合する。全体形式の保証ではない。
- `packages/shared/src/crypto.ts:76`（維持）：JSONの復号結果を呼び出し元の型で返す読み取り境界。型指定による実行時の形式保証はない。
- `packages/tournament-core/src/schedule/searchRoutes.ts:11,126,180`（3件除去）：初めから配列の要素型を指定する。
- `packages/tournament-core/src/schedule/resultEntry.ts:30,31`（2件除去）：照合に使う表のキーを試合データのグループ名の型に合わせる。旧データの空欄や未登録グループの既定順は維持。
- `packages/tournament-core/src/schedule/resultEntry.ts:37`（維持）：予選試合に絞り込み済みだが、試合型はラウンドとグループ名の対応を表さない。旧データの空欄は既定の空名簿を参照する。
- `packages/tournament-core/src/validation.ts:111`（除去）：A/B/Cの配列を `satisfies` で検査する。順序と表示は同じ。
- `packages/tournament-core/src/bracket.ts:413`（維持）：A/B/Cと順位を連結したラベルの先頭文字。型推論だけでは末尾まで確認した文字列型から先頭の文字型を絞れない。
- `packages/tournament-core/src/statistics/partSections.ts:125`（非null 2件維持）：分母を使用件数で渡した行なので割合が生成される。一般の集計表示型では割合は任意。
