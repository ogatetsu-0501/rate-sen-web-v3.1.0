# BEYRate コーディング規約

対象は公開Web・管理Web・共通パッケージ・Worker・運用CLI・テスト。既存仕様とデータ互換性を守りながら適用する。設計はDRY、KISS、YAGNI、SOLID、デメテルの法則、GRASPを判断基準とし、読みやすく、直しやすく、必要十分な実装を優先する。

## 設計・配置

- feature固有のUI・hooks・業務ロジック・通信・型・テストは当該featureに置く。複数機能で本当に共有するものだけlib・共通パッケージへ置く。
- 重複は意味と変更理由が同じ場合に共通化する。将来のためだけの抽象化、薄いラッパー、1行helper、不要な再exportを増やさない。
- 依存関係は一方向とし、循環依存や別featureの内部状態への過度な依存を避ける。通常運用から旧互換・ローカル移行への依存を作らない。
- 詳細な配置方針は [SOURCE_STRUCTURE.md](SOURCE_STRUCTURE.md) を参照する。

## 条件・配列・コピー

- 単純な存在判定には `!!value` / `!value` を使う。配列は `!!items.length` / `!items.length` を優先する。
- 0、空文字、false、null、undefinedが異なる意味を持つ場合は明示的に区別する。例えば順位・得点・添字の0、未指定時に有効になる設定、nullを含むobject型の検証は機械的にtruthy判定へ置き換えない。
- booleanの `=== true` / `=== false` は単純な真偽値判定に限って省く。外部入力の型検証や未指定とfalseを区別する比較は残す。
- 複雑なif条件や計算式は先に意味の分かる変数へ分ける。is/has/canを使って判定の意図を示す。三項演算子を入れ子にしない。
- 探索はfind、変換はmap、絞り込みはfilterを検討する。副作用や複数更新がある場合はfor...ofも使用する。配列の末尾を直接読むときは `items.at(-1)` を使用する。`items[items.length - 1] = value` のような書き換えは別の操作なのでそのまま。直接読取りの再発は通常テストで検出する。
- スプレッドやstructuredCloneは、後続処理で変更するデータの独立性を確保するなど理由がある場合だけ使用する。読み取り専用の参照は不要にコピーしない。

## 命名・定数・コメント

- 新規の文字列keyはkebab-case、変数・関数名はcamelCase、型・Reactコンポーネント名はPascalCaseとする。固定値・共通ラベル・意味のある数値は定数化し、定数名は既存規約に合わせる。
- 永続化データ・外部API・環境変数・既存のストレージkeyは互換性契約として扱い、命名だけを理由に変更しない。
- ファイル・フォルダ・用語は機能内で統一する。ReactコンポーネントはPascalCase、機能フォルダとWorkerのmjsはkebab-case、アプリの `.ts` モジュールはcamelCaseとする。起動用 `main.tsx` / `index.tsx`、ビルドが認識する `.worker.ts`、互換性が必要な公開入口や宣言ファイルはその名前を保つ。Workerの内部ファイル名に合わせて、既存運用コマンドの起動パスを変更しない。
- モジュール単位の処理は関数宣言、コールバックや短い局所処理はアロー関数を基本とする。読みやすさを優先し機械的に変えない。
- importは外部依存、共通・アプリのalias、相対参照の順を基本とする。型のみの参照はimport typeを使用する。
- ブロックごとに初学者にも分かるコメントを付ける。処理の目的・判断理由・互換性上の注意を説明し、自明な行を逐語的に繰り返さない。日本語の用語とドメイン名は機能内で揃える。

## 型・外部入力・UI

- export関数の入出力型はfeatureのtypes.tsまたはtypes/xxxType.tsへ配置する。ファイル内部だけの補助型はローカルでよい。
- 意味の異なる型を無理に統合しない。型アサーションで検証を省略せず、外部JSONや入力値は[信頼境界](DATA_TRUST_BOUNDARIES.md)で実行時に検証する。
- 公開用・非公開用・下書き用・確定済みのデータ契約を混同しない。null、undefined、空文字を用途に合わせる。
- 表示する操作ボタンには実行可能なhandlerを必須で渡す。処理できない操作は表示しない設計を優先し、不要なonClick={undefined}を避ける。
- React状態は必要な場所にのみ保持する。計算可能な派生値を理由なく別状態に持たない。

## テスト・レビュー

- 単体テストはfeatureのtest/配下に置く。複数機能の統合・境界テストは共通test/に置く。テスト名で期待する仕様を説明する。
- テストファイルは `対象名.test.ts` / `対象名.test.tsx`（Vitest）または `対象名.test.mjs`（Worker・運用スクリプトのNodeテスト）とする。`.spec` を混ぜない。共有の補助関数・fixtureは `.test` を付けない。Firestore Rules用のテストは既存の直下 `tests/` に置く。
- ケース名は「何をするとどうなるか」が分かる文にする。テストごとに入力の準備、対象の操作、結果の検証を読み取れる形にし、無関係な実装詳細は固定しない。
- DOMの存在はtoBeInTheDocument()で検証する。`npm run test:scripts` は Testing Library の `screen`・`within` を直接 `expect` に渡す単一要素の存在判定について、汎用の真偽値・null照合が混ざっていないかを検査する。数値・文字列・明示booleanは目的に合った期待値を使い、曖昧なtruthy判定や意味のあるnullを機械的に変更しない。
- モックとfixtureには合成データを使用し、本番資格情報・実データをGitやCIに入れない。
- 修正前に既存の処理と呼び出し元を確認し、小さな単位で実装する。レビュー時は存在判定、boolean比較、配列長、テストのtruthy判定、文字列key、用語・型・依存方向を重点的に確認する。
- npm run build、npm testを確認し、対象に応じてnpm run test:rules、npm run lint:code、npm run format:check、npm run audit:unused、npm run audit:exports、npm run audit:dependenciesも実行する。CI結果と指摘を区別して記録する。現行の書式・未使用候補を機械的に修正しない。
- 検証できなかった項目・意図的に残した例外はIssue/PRに理由を記録する。機能変更・配信・データ変更は品質改善とは分ける。詳細は [PRODUCT_QUALITY_BASELINE.md](PRODUCT_QUALITY_BASELINE.md) を参照する。
