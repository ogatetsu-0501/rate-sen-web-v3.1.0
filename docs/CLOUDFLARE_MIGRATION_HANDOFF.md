# BEYRate Cloudflare移行 — 唯一の作業引き継ぎ資料

> **旧移行フェーズの作業履歴です。** 以下の「次の作業」や配備指示は現在の作業指示ではありません。通常運用の手順は [Data Worker README](../cloudflare-data/README.md)、品質改善は [親Issue #25](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/issues/25) と [品質基準](PRODUCT_QUALITY_BASELINE.md) を参照してください。特に旧Wrangler直接deployを実行しないこと。

> **運用ルール**：このファイルを毎回上書き更新する。チャット末尾に長大な引き継ぎコードブロックを作らない。最新のGitHubコードとCIを必ず確認する。最新確認は2026-11-25。

## 目的・採用理由

BEYRate（ベイブレードX交流大会の運営、Glicko-2、統計、結果公開）を、正式Firebase Hosting版からCloudflare静的JSON配信へ移行する。公開閲覧によるFirestore/R2読み取りをなくし、無料枠で大規模アクセスに耐える構成を目指す。大会原本・計算履歴は非公開R2、公開用JSONはWorkers Static Assets。計算は管理画面のWebWorkerで実行し、Cloudflare Workerでは認証・権限・形式・競合を検証する。通常管理者の計算結果を数学的に再検証しない。

## 作業位置・環境

- リポジトリ： https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0
- **Draft PR #24**： https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/pull/24
- ブランチ：`feat/cloudflare-data-worker-preview`。HEADはPRから都度取得する。
- 正式版：`https://beyrate-prod.web.app/`、正式データ：`https://beyrate-prod-data.web.app/`
- 並行環境：`https://beyrate.pages.dev/`、`https://beyrate-admin.pages.dev/`
- Worker：`beyrate-data-preview`、大会R2：`beyrate-tournament-data`
- 詳細対戦R2：`beyrate-battle-analysis` **変更禁止**。
- 既存R2原本：`data/seasons/legacy.json`、旧レートスナップショット：`data/seasons/legacy-rating-snapshots.json`。7大会・309試合・39選手の照合実績あり。**原本を上書き・削除しない**。
- Windows側の作業ディレクトリ：`C:\Users\20220524_SEIHAN\Downloads\beyrate-r2-migration`。未コミット変更を破棄しない。
- 本番切り替え、mainマージ、実Cloudflare配信は未実施。ユーザー確認なしに行わない。

## ユーザー確定仕様

1. **既存レートはそのまま使う**。変更があれば最初の差分より後だけ最新のRD式で再計算。移行日や計算式バージョンによる例外分岐は作らない。
2. 大会順：開催日、同日は登録日時、同順位はID。大会追加・修正・削除・開催日変更では最初の差分から後続を再計算。
3. RDは前回参加からの経過日数に基づく。既存`applyInactivityDeviation`（30日、倍率0.8）を利用。不参加大会だけでは状態を更新しない。
4. **4月1日自動リセットは禁止**。スーパー管理者だけが任意の時点で手動リセットする。履歴は削除せず、リセット後は初期状態から計算。
5. 通常管理者は担当大会・共同担当大会の原本だけ編集可能。ただし変更による後続大会の派生レート更新は許可。スーパー管理者の承認は不要。サーバー側Glicko-2再計算不要。
6. 「大会情報を保存」はFirestoreへ一時保存する。「公開情報を更新」は未保存変更を含む最新入力を非公開R2に確定保存し、成功後に同じ内容のFirestore一時保存があれば条件付きで削除し、公開JSON生成・配信へ進む。配信失敗時は同じ確定版を再試行。
7. 公開JSONは月フォルダー内の大会別v2 JSON。試合スコア、採用ベイ、試合別変動等はAES-GCM暗号化。選手のログインID等を公開しない。旧Firebase版の読み込み互換は切替まで維持。
8. 公開候補のrevisionと実配信済みrevisionを別管理し、R2 ETagで409競合制御。公開中・配信確認不明時に二重配信しない。
9. GitHub ActionsはCI用。15分間隔巡回での公開は採用しない。
10. コードはDRY/KISS/YAGNI/SOLID等を重視。存在判定は意図に応じ`!!value`/`!value`、名前付きboolean条件、kebab-case文字列キー、型定義分離、feature/test、ビルドとテストの確認。変更前に既存コードを読む。

## 現在の主要実装

- `packages/tournament-core/src/ratingReplay.ts`：確定大会と手動リセットのイベント列、`event-key`比較、変更位置からの差分計算。チェックポイントは`{ "event-key", players }`。履歴は`{ version:1, checkpoints, resets }`。
- `packages/tournament-core/src/rating.ts`：Glicko-2共通計算、RD補正。旧`recalculateRatings`には2027年4月自動リセットが**残る**。Cloudflare経路では使用しない。Firebase正式版互換のため未削除。
- `apps/workspace-web/src/lib/ratingWorkspace.ts`：Cloudflare検証環境では履歴再利用、既存大会があり履歴欠落なら停止。Firebase版は旧計算経路。
- `apps/workspace-web/src/lib/workspaceStore.ts`、`types/workspaceType.ts`：IndexedDBに`rating-replay-history`を保持。
- `cloudflare-data/publication-store.mjs`：R2不変候補とETag参照更新。候補に`rating-replay-history`保存可能。保存候補と別に`published-candidate-key`を保持。
- `cloudflare-data/publication-deployment.mjs`：配信確認成功時に`published-revision`と`published-candidate-key`を同時更新。状態はempty/staged/publishing/published/failed/activation-uncertain。
- `cloudflare-data/rating-history.mjs`：計算履歴の形式・大会順序・リセット形式検証、公開済みrevisionの履歴取得、旧R2スナップショット読み取り。旧履歴の変換関数は実装済み、実原本の照合と永続化は未完了。
- `cloudflare-data/publication-api.mjs`：スーパー管理者の候補生成、全大会原本欠落防止、暗号化、公開選手マスター整形、履歴が送られた場合の整合性検証。
- `cloudflare-data/worker.mjs`：Firebase認証・管理者権限確認、原本保存、候補生成、配信、担当大会変更申請、**GET /api/preview/rating-history?revision=N**（認証済み管理者用）。
- `apps/workspace-web/src/features/publish/types.ts`、`lib/cloudflarePreviewPublisher.ts`、`app/useWorkspaceController.ts`：管理端末の`rating-replay-history`を公開候補POSTに送信する接続を追加。
- `cloudflare-data/scoped-publication.mjs`、`tournament-proposals.mjs`：通常管理者の担当大会変更申請・原本統合の基盤。**自動公開APIへ未接続**。
- `cloudflare-data/build-public-files.mjs`：v2大会JSON生成、暗号化、公開一覧。
- `cloudflare-data/static-assets-upload.mjs`、`static-assets-deployment.mjs`：Direct Upload、差分ハッシュ、Worker版作成・切替（モックテストあり、実環境未検証）。
- `apps/workspace-web/src/lib/publishedWorkspace.ts`：v1/v2大会復元。履歴取得は管理画面側に接続済み。試合別レート変動の復元漏れも修正済み。
- `apps/public-web/src/lib/publicData.ts`、`privateTournamentData.ts`：v1/v2読み込みと復号。

## 直近の実施内容と検証

- 以前のHEAD `c612d50beded50d6850853088f80475b1422ed9c`：**Cloudflare専用CI・全体CIともsuccess**を確認。
- その後、`apps/workspace-web/src/features/publish/types.ts`、`lib/cloudflarePreviewPublisher.ts`、`app/useWorkspaceController.ts`を更新し、ブラウザから履歴を送信。
- `cloudflare-data/worker.mjs`に認証済み管理者向け履歴取得APIを追加。
- **今回の変更後のCIは未確認**。CI成功と実環境成功を混同しない。
- `cloudflare-data/test/rating-history.test.mjs`で正常・revision不一致・履歴欠落・不正RDの3テストを追加済み。
- 公開候補で履歴を**任意**としているのは既存fixtureとの互換のため。管理画面送受信・旧履歴移行完了後に必須化する。

## 未完了・リスク

### P0：移行と復元の完成
1. `legacy-rating-snapshots.json`の実際の内容を検証し、既存7大会の確定済みRatingStateを**再計算せず**`RatingReplayHistory`に変換する。大会ID、開催日、revision、登録日時、全大会分の状態を照合。
2. **接続済み（CI確認待ち）**：認証付き履歴取得APIクライアントを実装し、管理画面の初回読込・明示復元・別端末復元で同じ公開revisionの大会と履歴を結び付ける。旧revision 0は変換未完了のため安全に停止する。保存候補を公開済みと混同しない。
3. `publishedWorkspace.ts`の`rating-changes-by-match`復元漏れは修正済み。回帰テスト・CI確認が必要。
4. `rating-history.mjs`のAPI/保存/取得テスト、公開候補ポインタのステージ・配信・再ステージ回帰テストを追加。
5. 公開候補の履歴を必須化するタイミングを移行済みfixtureと整合させる。現状、履歴なし候補が残り得る。
6. `loadPublishedRatingHistory`のrevision 0 は旧スナップショットを返すが、旧形式→履歴変換がない。旧データの復元・公開revision 0の意味を統一。
7. 同じrevisionで大会/試合が編集されると`event-key`差分検知できない可能性がある。全変更経路でrevision更新を確認。
8. `validateRatingHistory`は確定大会だけを入力とすること、時刻順がTS実装と一致することをテストする。

### P1：通常管理者と手動リセット
1. 通常管理者の保存→WebWorker計算→権限確認→原本統合→R2候補→配信までを接続。数学的なサーバー再計算は禁止。
2. 他大会の試合原本は保持し、派生レートの更新のみ許す。
3. スーパー管理者専用の手動リセット画面・確認・権限検証・R2永続化。
4. 大会削除を明示操作として対応。誤欠落と区別。
5. 保存応答消失時の復旧、publishingロックの安全な復旧。
6. 以前のサーバー再計算案で残った`calculation-players`や`entry.mjs`の不要部分整理。

### P2：公開・運用
1. v1/v2公開項目・試合スコア・採用ベイ・試合別レート変動・順位・管理データの完全性照合。
2. Cloudflare Direct Upload / Workerバージョン・Secrets継承・CORS・キャッシュの公式仕様照合と**合成データでの実環境検証**。
3. R2サイズ、Worker CPU/サブリクエスト、無料枠検証。
4. README、移行ツール、バックアップ・復元手順を更新。
5. 既存7大会・309試合・39選手を照合し、Firebase正式版との画面比較後、ユーザー確認のうえ切替。

## 最新確定仕様：最終参加日の保存

- 最終参加日は毎回大会履歴を走査せず、全管理者共通の選手レート状態に `last-participated-on` として保持する。各大会チェックポイントにも当時の最終参加日を保持する。
- 通常の追加大会は保存済みの最終参加日を直接参照する。過去大会変更時は変更直前のチェックポイントから復元して後続を再計算する。手動リセット時は最終参加日を初期化する。
- `replayRatings()`は保存済みの `last-participated-on` を参照する方式へ変更済み。旧チェックポイントに日付がない場合は再利用イベントの処理中に日付だけ補完し、レート値を再計算しない。移行時に一度だけ補完してR2へ永続化する処理は未完了。
- 選手マスターの登録情報と、計算状態としての最終参加日は別物。既存の公開レート値・大会終了時レートは変更しない。

## 2026-11-24 最新実装：最終参加日を計算状態に永続化

- `packages/shared/src/types.ts`：`RatingState` に任意の `last-participated-on` を追加。旧保存データを壊さないため現段階は任意項目。
- `packages/tournament-core/src/ratingReplay.ts`：全大会の参加日Mapを廃止。参加者の前回日付は直前の `states[id]["last-participated-on"]` から取得し、計算後に開催日を状態へ保存する。再利用チェックポイントに日付がない場合は以前の状態から引き継ぎ、当該大会の参加者の日付を補完する。リセットでは初期状態に戻すため日付も消える。
- `apps/workspace-web/src/lib/test/ratingWorkspace.test.ts`：他大会を挟んだ日付の維持と、旧チェックポイントの補完・レート値維持の回帰テストを追加。
- 変更後CIは確認待ち。R2への旧スナップショット変換・初回復元接続は未完了。
- **注意**：チェックポイントの全大会順イベント比較は差分検知に必要であり、最終参加日の算出のために毎回全大会を探す処理とは異なる。旧履歴の補完は移行時に確定させる。

## 2026-11-24 追加実装：別端末の計算履歴復元

- `apps/workspace-web/src/lib/cloudflarePreviewPublisher.ts`：`loadCloudflarePreviewRatingHistory` を追加。Firebase IDトークンで認証し、公開revisionを明示したGETから履歴を取得。応答revision・履歴形式を検証する。
- `apps/workspace-web/src/app/useWorkspaceController.ts`：Cloudflare検証環境での初回ロードと明示復元に履歴取得を接続。取得失敗時は既存レートを初期値から再計算しない。Firebase版は従来どおり。
- `packages/tournament-core/src/ratingReplay.ts`：再利用チェックポイントが手動リセットの場合、直前の最終参加日を誤って引き継がないよう修正。
- **未完了**：公開revision 0の旧R2スナップショット変換、既存7大会の厳密照合、公開JSONからの試合別変動復元、認証付きAPIの自動テスト、CI結果確認。旧データを推測で再計算しない。

## 2026-11-24 追加実装：旧履歴変換

- `cloudflare-data/rating-history.mjs` に `convertLegacyRatingHistory(legacy, snapshots)` を追加。検証済み旧形式と大会IDの件数・参加者状態を照合し、開催日順に最終参加日を補完する。元のレート数値と原本は変更しない。
- `cloudflare-data/test/rating-history.test.mjs` に変換・不参加者の日付保持・原本不変・大会欠落拒否のテストを追加。
- 変換関数はまだAPIに接続していない。実R2原本の大会メタデータ形式を確認してから、revision 0の取得経路に接続する。大会IDだけでは原本revisionの一致を保証できないため、実データ照合は未完了。
- 前回HEAD `641b647b` のCloudflare専用CIは成功、全体CIは確認時点で実行中。今回のCIは未確認。本番変更なし。

## 2026-11-24 追加修正：移行テストと復元

- HEAD `34a65ea` の全体CI成功、Cloudflare専用CIは57/58成功。失敗は旧履歴変換テストで、structuredCloneが選手間の共有参照を保持したため最終参加日が上書きされた。`8f6cdc5` で選手単位の独立コピーに修正。
- `af50d43` で `publishedWorkspace.ts` の試合別レート変動復元漏れを修正。v1/v2共通復元経路に適用。
- ユーザー確定：旧履歴と新規履歴は移行後に完全に同一形式とし、旧形式対応は一度限りの移行処理に閉じ込める。通常運用に旧新判定を残さない。
- 実R2原本の照合・一度限りの移行実行・共通形式の初回保存は未完了。今回修正後のCIは未確認。本番変更なし。

## 2026-11-24 追加検証：移行時の大会照合

- HEAD `0a172e8` は全体CI・Cloudflare専用CIとも成功確認済み。
- `deafde0` で旧スナップショットの開催日と大会原本の開催日が一致すること、および大会revisionが正の整数であることを必須化。`fc692b0` で日付不一致拒否テストを追加。
- 旧原本にはrevisionが保存されているか未確認のため、今回の検証は旧revisionとの一致を保証するものではない。実R2原本の照合と共通形式への一度限りの保存は未完了。
- 次は実R2の読み取り専用エクスポートを取得し、原本メタデータと全状態を照合する。通常APIに旧形式変換を組み込まない。今回のCIは未確認。本番変更なし。

## 2026-11-24 最新確認：実原本取得待ち

- HEAD `eccb784` の全体CI・Cloudflare専用CIはともに成功。
- 現在の接続ツールには非公開R2の直接読み取り機能がない。実原本を推測して移行しない。
- Windowsの既存認証済みWrangler環境で `npx wrangler r2 object get beyrate-tournament-data/data/seasons/legacy.json --remote --file legacy.json` と `npx wrangler r2 object get beyrate-tournament-data/data/seasons/legacy-rating-snapshots.json --remote --file legacy-rating-snapshots.json` を実行し、読み取り専用のローカルコピーを取得する。認証情報は共有不要。原本に個人情報が含まれる場合は共有前に確認する。
- 実データ未取得のため変換実行・R2保存は未実施。今回の変更は引き継ぎ整理のみ。

## 2026-11-25 実データ取得・照合（最新）

- Firestoreのルートコレクション件数を読み取り確認：accounts 9、battle-analysis-batches 15、control-users 2、players 42、private-config 2。大会ルートコレクションなし。選手原本の取得は未実施。認証・設定・詳細対戦は既存環境を維持。
- ユーザー提供のR2バックアップと最新Firebase Hosting公開JSONのZIPをローカルで解析。公開9ファイルすべてJSONとして読める。大会一覧と月別IDが一致。最新8大会・337試合・選手マスター42人・計算状態40人・パーツ260件/10カテゴリー・お知らせ10件・大会別統計8件/月別3件。11月24日の大会が追加（12人・28試合）。
- 旧7大会の内部レートを小数第1位に丸めると最新公開レートと全件一致。最新rating-state.jsonの最終大会IDは11月24日大会で、40人分のレートも小数第1位で全件一致。RD・Volatility・absence-countの形式は正常。既存数値を再計算せず、旧7チェックポイント＋最新確定状態を8番目として使う方針。最終参加日は移行時に補完する。
- **取得時の文字化けを検出**：PowerShell Invoke-WebRequestのContent経由でUTF-8の日本語が誤解釈されている。旧7大会の公開試合の差はroundの文字化けのみ。大会名等も文字化け。OutFileでHTTP応答のバイトを直接保存して再取得する。最新原本のrevision・updated-at等は旧R2と異なるため、最新Firebase原本を採用し、暗号化された試合結果・試合別変動はローカル復号で照合してからチェックポイントを紐付ける。
- 変換・再計算・配信・R2変更は未実施。個人情報・実原本・鍵はコミットしない。次はUTF-8で公開JSONを再取得し、暗号化原本の照合と共通形式の移行検証を行う。

## 2026-11-25 UTF-8再取得と復号前検証（最新）

- `firebase-public-utf8-20261125-100625.zip`を実際に読み込み、9 JSON正常、日本語文字化け解消、大会一覧と月別ID一致、8大会337試合、選手42人、計算状態40人、パーツ260件を確認。
- 旧7大会と最新公開原本の試合一覧・公開レートは一致。公開部分の差分はowner-uid、manager-uids、revision、updated-at、11月10日大会のcollect-bey-data/finals-third-place-matchのみ。最新Firebaseのメタデータを採用する。全8大会の公開レートと保存済み内部値は小数第1位の公開精度で一致し、各参加者状態も存在する。最新rating-stateの最終大会IDは11月24日大会。
- Windows側で鍵を外部共有せず、AES-GCM復号後に旧原本と最新原本のresults、bey-entries、rating-changes-by-match、保護設定を厳密照合する一時スクリプト `verify-rating-migration.mjs` を作成し、チャット添付で提供。構文検査と合成データ2大会の正常系テスト成功。実鍵を使った検証は未実施。差分や欠落は停止し、平文や鍵は出力しない。
- 全件一致した場合だけ、既存7大会の状態＋最新1大会の状態を使い、最終参加日を補完した共通形式 `rating-replay-history-verified.json` をローカルへ新規保存する。数値再計算なし。出力既存時は上書きしない。ユーザーの実行結果待ち。必要なら差分原因を調査する。
- 今回は一時検証スクリプトのみ作成し、リポジトリのアプリコード変更・本番書き込み・R2移行・ビルド/全体テストは未実施。

## 2026-11-25 検証スクリプトの原本形式修正（最新）

- ユーザー実行時に `旧原本形式が不正です。` で停止。実際の添付ZIPと配布スクリプトを再読込し、legacy.json は version 2、legacy-rating-snapshots.json は version 1 と確認。スクリプトの原本version判定の誤りだった。原本の破損ではない。
- `verify-rating-migration-v2.zip` として修正版を提供。原本version 2と各大会のpublic-data/private-dataの構造を確認する。その他の復号・比較・変換ロジックは維持。
- Node構文検査、実際の8大会337試合の公開データ・保存済み計算状態を使用し暗号化部分のみ架空データ/鍵に置換した結合テストが成功。全8チェックポイントの延べ273選手状態について、最終参加日以外の既存項目が不変と確認。ZIP検査成功。実データの復号・非公開項目一致確認は引き続き未実施。
- Windowsで修正版を上書きし前回と同じコマンドで再実行する。実データの不一致時は停止して調査する。アプリ本体未変更、本番・R2書き込み・再計算なし。ビルド・全体CI未実施。

## 2026-11-25 実データ復号・共通履歴生成成功（最新）

- ユーザーがWindowsで修正版 verify-rating-migration.mjs を実行し、8大会337試合の検証成功ログを提示。旧7大会の old-private-match は全件OK、11月24日大会は new。チェックポイントごとの選手状態件数は23,26,34,36,36,39,39,40。
- `C:\beyrate-rating-migration\rating-replay-history-verified.json` がローカル生成された。実鍵による復号・非公開項目照合と日付補完はスクリプトの成功ログで確認。生成ファイル自体は未受領・未独立検証。鍵は共有不要。
- 次は生成済み共通履歴を受領し、最新Firebase公開原本のイベントキー・全状態・最終参加日と独立照合する。Firestoreの最新選手原本の取得は引き続き未実施。既存認証・詳細対戦は維持。
- 共通形式の初回保存と公開revisionの接続、通常APIから旧形式分岐を除く作業は未完了。検証成功を本番移行完了と混同しない。実原本・鍵はGitHubにコミットしない。R2書き込み・配信・再計算・アプリ本体変更なし。

## 2026-11-25 共通履歴の独立検証と初回移行入力（最新）

- 受領した共通履歴を旧R2・最新Firebase ZIPと独立照合。8イベントのID/revision/開催日/登録日時、273選手状態の1092数値項目（丸めなし）、全最終参加日が一致。最新40選手、リセット0。SHA-256: 09dfb71088f02ec51e55e1be39de96609499de41cbd9f48a5f16ccca0567c017。
- `7c686ff` で `cloudflare-data/initial-migration.mjs` を追加。復号済み月別原本から通常の公開候補入力を作る純粋変換関数。最新レート照合・マスター検証を含む。ネットワーク・R2保存・再計算なし。初回候補revision 1を既存APIでステージする方針。
- 未完了：変換関数のテスト、実データによるローカル実行、Firestore選手原本取得（計算属性のみ）、CLI/API接続、旧履歴API分岐廃止。ビルド・CI未確認。本番変更なし。実データと鍵はコミットしない。

## 2026-11-25 初回移行の安全性・テスト追加（最新）

- 前回HEAD `3af5093` の全体CI・Cloudflare専用CIは両方success。
- `095282a`：初回移行関数で月別公開・復号済み原本の大会ID集合の完全一致、全参加者のチェックポイント存在、全最終参加日、計算対象選手ID重複を検証。再計算なし。
- `63eb52c`：初回移行の合成fixtureテスト4件を追加。通常のv2公開ファイル生成・AES-GCM復号・管理者UID非公開・既存レート保持、改変レート・誤参加日・大会余剰・試合欠落の拒否を検証する。新規CIの結果は未確認。
- 添付実データで最新40選手の状態完全一致、8大会のイベントrevision/created-atと全最終参加日一致、337試合のphase再構築一致を読み取り確認。前回の履歴SHA-256も一致。
- 残り：新規CI確認、Firestoreの計算用選手属性をローカル取得するCLI、実原本での変換検証、通常保存API接続、旧形式分岐除去。今回CLI・実環境保存は未実施。mainマージ・本番配信・R2書込み・再計算なし。

## 2026-11-25 初回移行CLI（最新）

- `c058513` のCloudflare専用CI成功、全体CIは確認時点で実行中。
- `a2502fb`：`cloudflare-data/initial-migration-cli.mjs` を追加。Firestore playersの4属性のみselectし、公開選手マスターのID・active一致を検証。既存鍵で月別原本をローカル復号し、通常のv2公開生成と復号比較をメモリ上で実施。件数のみ出力。ファイル保存・R2書込み・配信・再計算なし。
- `69946be`：選手属性抽出・不一致拒否の合成テスト2件追加。今回のCI結果は未確認。
- Windows実行：PRブランチのコードを取得し、node cloudflare-data/initial-migration-cli.mjs に公開JSONフォルダ、rating-replay-history-verified.json、private-data.json、service-account.json の絶対パスを順に指定。firebase-adminは履歴JSONと同じフォルダの既存node_modulesを参照。鍵共有不要。
- 実Firestore/実鍵でのCLI実行は未実施。次は実行ログ確認、通常の認証済み保存APIへの接続、旧形式分岐除去。mainマージ、本番変更なし。

## 2026-11-25 Firestore選手マスター照合の修正（最新）

- `dbcaf3e` の全体CI・Cloudflare専用CIは両方success。
- Windowsで初回移行CLIを実行、Firestore接続成功後に選手マスター不一致で停止。実際の差分は未確定。正式管理画面の `apps/workspace-web/src/lib/firebase/players.ts` の normalizeStoredPlayer を確認し、旧レコードのis-active/is-rating-participant未設定をtrueと扱う既存仕様に合わせた。
- `0e2ba59`：CLIを修正し、件数、Firestore欠落/余剰管理ID、登録日時不正、active差分、重複・空IDを診断出力。登録日時は推測補完しない。`b2350ef`：旧フラグ未設定と登録日時欠落の回帰テスト追加。
- Windowsの migration-source を git pull --ff-only で更新して同じCLIを再実行する。実際の不一致原因と最新CIは未確認。R2書込み、配信、再計算なし。

## 2026-11-25 実データ初回移行CLI成功・保存接続（最新）

- ユーザーが `7fe0898` のCLIをWindowsで実行し、Firestore選手42人、レート対象40人、8大会337試合、8チェックポイント、新形式公開14ファイルの検証成功ログを提示。credentials非推奨警告のみ。実環境の読み取り・ローカル復号・変換成功。フラグ既定値修正後の不一致解消を確認。
- `7fe0898` のCloudflare専用CI成功、全体CIは確認時点で実行中。
- `e02d36d`：initial-migration-stage.mjs を追加。検証済み入力を通常の認証済み保存APIへ接続する関数。空のheadのみ許可、専用Workerホスト制限、redirect禁止、原本保存応答の照合、基準revision 0の競合制御、staged revision 1の応答確認。配信APIは呼ばない。
- `5f4fb81`：モック通信による正常系・既存候補拒否・他ホスト拒否・保存失敗停止の4テストを追加。今回CI未確認。CLIからの呼び出し・実際のWorker接続は未実施。失敗時に既に保存された不変スナップショットが残る可能性あり、参照先は未確定。
- 次はCI確認、検証CLIとstage関数の接続、ユーザーの既存Firebase管理者認証を安全に使用する手順の確定、合成データの並行環境検証。実R2保存は承認後のみ。旧形式API分岐除去、通常管理者・手動リセットは未完了。mainマージ・本番配信・R2書き込み・レート再計算なし。

## 2026-11-25 CLI保存接続・通常履歴API整理（最新）

- 前回HEAD `2c8eac1` のCloudflare専用CI成功、全体CIは確認時点で実行中。
- `3704029`、`0393164`：初回移行CLIの既定動作を読み取り専用のまま維持し、明示的な `--stage <preview-url> <firebase-api-key>` の場合のみ、標準入力の既存管理者資格情報を使いFirebase Authへログインし通常保存APIへ送る。秘密情報を引数・ファイル・ログに保存しない。配信APIは呼ばない。Worker側のスーパー管理者権限確認を利用。
- `6b13a00`：引数・標準入力・認証失敗のテスト3件追加。
- `24a6a56`：通常の履歴取得APIから旧R2参照を除去。revision 0は未配信として競合エラー。`e39f4f38`：旧R2非参照、未配信候補ではなく配信済み候補取得のテスト2件追加。旧変換関数の移行専用モジュールへの分離とratingReplayの旧日付補完除去は未完了。
- 今回CI未確認。実WorkerのURL・現在デプロイ済みコード・空のhead・バケット非公開設定を確認してから、合成データでの実環境検証または初回保存をユーザーに明示承認してもらう。実データを送る前に最新Firebase公開データがバックアップから変更されていないことも確認する。今回R2書込み・配信・再計算・mainマージなし。資格情報は共有しない。

## 2026-11-25 通常レート計算から旧形式処理を分離（最新）

- 前回HEAD `417392b` のCloudflare専用CIは成功、全体CIは確認時点で実行中。
- `d9cb1f9`、`c24590e`、`327042e`：旧履歴変換関数を `cloudflare-data/legacy-rating-migration.mjs` へ分離し、通常の履歴APIから旧変換処理を除去。移行用テストは専用モジュールを参照。
- `b336000`、`d3965c2`：共通チェックポイントの再利用時に日付を補完しない。各大会参加者の最終参加日が大会日と一致しない場合は停止する。既存チェックポイントを完全保持し、新大会だけ計算する回帰テストへ変更。今回のCI未確認。非参加者の日付連続性の厳密検証は今後の検討事項。
- 次は最新CI確認、Cloudflare Worker/R2設定の読み取り確認。実データ保存前にバケットの公開アクセス無効、Workerデプロイ版、空head、Firebase公開データの更新有無を確認する。実環境の確認は未実施。Cloudflare側への書き込み・配信・mainマージ・レート再計算なし。

## 2026-11-25 初回保存前の鮮度確認・履歴API修正（最新）

- 前回HEAD `c86730f` のCloudflare専用CI成功、全体CIは確認時点で実行中。
- `fe87c42`、`f97a5c4`：正式Firebase公開JSONとローカルバックアップを全件比較する読み取り専用 `--check-source` を追加。保存モードでも必須。キー順・空白は無視、値・暗号文差分は停止、最後に一覧を再取得。照合はトランザクションではないため、実保存から切替まで正式側の更新を止める運用が必要。
- `0070a3f`：Workerの履歴取得APIの数字判定正規表現の二重エスケープを修正。`7837c33`、`7005c69`：鮮度・途中更新・API数字判定の回帰テスト追加。今回CI未確認。
- Cloudflareの直接接続ツールなし。Windowsの認証済みWranglerで `npx wrangler r2 bucket info beyrate-tournament-data` と `npx wrangler deployments list --config cloudflare-data/wrangler.jsonc` を読み取り実行し、ダッシュボードでR2.devとカスタムドメインの公開設定を確認する。公開が有効なら実原本の保存は禁止し、別の非公開バケット等を検討。Worker URL・現行配信版・head確認は未完了。
- 次はユーザーに git pull と --check-source、Cloudflare設定の読み取り結果を提示してもらう。今回R2書込み・配信・再計算・mainマージなし。

## 2026-11-25 初回移行の実環境事前確認完了・Worker未作成（最新）

- ユーザー提供のCloudflareダッシュボード画像で beyrate-tournament-data のパブリックアクセス無効、カスタムドメインなし、パブリック開発URL無効、Standard、APACを確認。設定変更不要。
- HEAD 9267f30 の全体CIとCloudflare専用CIは両方success。ユーザーのWindows環境でも同じHEADで node --test cloudflare-data/test/*.test.mjs が79件成功・0件失敗。
- --check-source が実データで成功。8大会337試合、42選手、レート対象40選手、8チェックポイント、正式Firebase公開JSON9ファイル完全一致。前回生成検証は公開14ファイル。credentials非推奨警告のみ。
- wrangler r2 bucket info は2オブジェクト、257 kB。画像のルート一覧はdata/のみ。公開headの不存在は認証APIで確認予定。
- wrangler deployments list --config cloudflare-data/wrangler.jsonc は Cloudflare code 10007 (Worker does not exist)。専用beyrate-data-previewは未作成。既存コードの設定を再確認し、名前・R2バインディング・Firebase project・合成health assetのみの構成を確認。ENABLE_PREVIEW_DEPLOYMENTは未設定。
- 次はユーザー側で npx wrangler deploy --config cloudflare-data/wrangler.jsonc --dry-run を実行し、成功後に専用Workerだけを新規デプロイする。URLとhealth応答を確認してから既存管理者による認証GET・空headの確認へ進む。実データの保存は別途明示承認後。Firebase正式版・Pages・既存R2原本は変更しない。
- 今回は資料更新のみ。アプリコード変更、Worker作成、R2書込み、実大会データ配信、再計算、mainマージなし。

## 2026-11-25 Worker dry-run失敗と設定修正（最新）

- WindowsのWrangler 4.168.0で専用Workerのdry-runがCannot find tsconfig file "tsconfig.json"で停止。末尾にUV_HANDLE_CLOSINGの終了時エラー。Worker未作成、R2書込みなし。
- リポジトリのルートtsconfig.jsonは存在。entry.mjsから到達するWorkerモジュールはすべて.mjsで相対importのみ。不要なtsconfig明示指定を `550b526` で削除。他の設定は維持。
- 次はWindowsのmigration-sourceでgit pull --ff-onlyし、同じdry-runを再実行。成功後だけ専用Workerの新規デプロイを実施。今回の修正で実際のWranglerビルドが通るか未確認。CIも未確認。実原本の保存・配信・mainマージなし。

## 2026-11-25 Worker dry-run成功（最新）

- ユーザーがWindowsでHEAD 6800b66を取得し、Wrangler 4.168.0のdry-runに成功。tsconfig参照エラーは解消。assets 3ファイル、Total Upload 62.90 KiB / gzip 14.41 KiB。TOURNAMENT_R2=beyrate-tournament-data、FIREBASE_PROJECT_ID=beyrate-prod、ALLOWED_ORIGINS=https://beyrate-admin.pages.dev をログで確認。
- 次は同じ設定で npx wrangler deploy --config cloudflare-data/wrangler.jsonc を実行し専用Workerを新規作成する。実デプロイ結果・URL・health応答は未確認。認証GETによる空head確認、実データ初回保存、配信は後続工程。
- 今回は引き継ぎ更新のみ。アプリコード変更、Worker実デプロイ、R2書込み、レート再計算、mainマージなし。

## 2026-11-25 専用Worker実デプロイ成功・認証確認待ち（最新）

- PR #24 はDraftのまま、HEAD `44fa52b8271574d2c2c87d5b07e4a0a7554b2e21` のCloudflare専用CI（45529745625）と全体CI（45529745665）は両方success。
- ユーザー提供のWindows Wrangler 4.168.0 実行ログで専用Workerの初回デプロイ成功を確認。URL: https://beyrate-data-preview.ogatetsushop.workers.dev 。Version ID: `9f232158-39d9-4415-98a8-36ab3c240d9c`。Total Upload 62.90 KiB / gzip 14.41 KiB、起動1ms、health静的asset更新。R2バインディング、Firebase project、CORS許可originは設定どおり。配信機能を有効化していない。
- この環境からの /api/health、/data/health.json、/api/preview/publications の取得は接続/DNS制約で失敗。Worker側の障害とは確定できない。実HTTP応答・認証・空headは未確認。
- 現行コードを確認：GET /api/health は status=ok, mode=preview、静的 /data/health.json は status=preview, schema-version=1, note=synthetic-assets-only。未認証の GET /api/preview/publications は401、既存スーパー管理者での認証GETは空なら revision=0, published-revision=0, status=empty。CORS OPTIONSの許可originは https://beyrate-admin.pages.dev 。認証は正式管理画面と同じ login-id + @rate-sen.invalid をFirebase Authに送信し、IDトークンをWorkerのGETへ渡す。資格情報はWindowsローカルでのみ使用する。
- 次はWindowsで上記読み取り専用HTTP確認を実行し、応答のみ共有する。必要に応じWrangler deployments listでVersion IDを再確認。鮮度確認は保存直前に再実施し、初回保存は別途明示承認後。正式側の更新停止期間も確認する。
- 今回は引き継ぎ資料のみ更新。アプリコード変更、R2書込み、実データ配信、レート再計算、mainマージなし。今回の資料更新後のCIは未確認。

## 2026-11-25 実環境認証・空head確認成功（最新）

- ユーザー提示のWindows実行ログ（2026-11-25 02:06 UTC）で /data/health.json の合成asset応答、未認証GET /api/preview/publications の401、管理画面originのOPTIONS 204と許可ヘッダーを確認。/api/health 単独の応答は添付ログ冒頭が欠けているため未確認だが、認証APIのWorker稼働は確認済み。
- Firebase Authのログイン成功後、既存スーパー管理者としてGET /api/preview/publications が revision=0, published-revision=0, status=empty, updated-at="", error-code="" を返し、空headを実環境で確認。資格情報やログインIDは記録しない。
- 長いPowerShellコード貼り付け時にPSReadLineの描画例外（System.ArgumentOutOfRangeException、SetCursorPosition）が繰り返し発生したが、末尾で認証とGETが成功した。次回は短い実行コマンドまたはローカルスクリプトを使用し、必要ならPSReadLineを一時的に外す。
- HEAD 0e3553f のCloudflare専用CIはsuccess、全体CIは確認時点でin_progress。PR #24 はDraftを維持。
- 次はユーザーの明示承認を得て、正式側の大会・選手等の更新停止を確認し、既存CLIの --stage で保存直前に鮮度を再検証して初回候補revision 1を保存する。配信は行わない。保存前の空head再確認はCLI内で実施される。初回保存後はR2の原本・候補・計算履歴を照合する。
- 今回は引き継ぎ資料の更新のみ。アプリコード変更、R2書込み、レート再計算、実データ配信、mainマージなし。

## 2026-11-25 初回保存承認・実行待ち（最新）

- ユーザーが正式側の更新停止済みであることを明言し、R2実データ初回保存の実行を承認。公開・本番切替の承認はまだない。
- HEAD 8b3c172 のCloudflare専用CIはsuccess、全体CIは確認時点でin_progress。直前HEAD 0e3553f は両方success。今回アプリコード変更は不要。
- 既存CLIの --stage 実装を再確認。ローカル復号・Firestore選手属性照合・正式公開JSON鮮度確認・認証・空head確認を行った後、通常APIで8大会のスナップショットとrevision 1の公開候補を保存する。配信APIは呼ばない。
- PowerShellの長文貼付問題を避けるため、チャット添付の stage-initial-migration.ps1 を用意。以前の検証に使用した4パスを再利用し、移行ブランチ・検証済みcloudflare-dataとの差分・存在確認を行う。資格情報はローカルの標準入力のみ。Windows実行は未確認。この補助スクリプトはリポジトリに追加しない。
- 次はWindowsでgit pull --ff-only後にスクリプトを実行し、revision 1 / staged / published-revision 0 の結果を共有する。失敗時は盲目的に再実行せず、headと残存スナップショットを確認する。初回保存完了後にR2から実データを読み取り照合する。
- 今回は資料更新・ローカル実行補助スクリプトの準備のみ。実R2書込み・配信・レート再計算・アプリコード変更・mainマージは未実施。

## 2026-11-25 実データ初回保存成功・保存後照合待ち（最新）

- ユーザーのWindows実行ログで --stage 成功を確認。大会8、試合337、選手42、レート対象40、チェックポイント8、公開JSON14、正式公開JSON9件一致。revision 1 / staged / published-revision 0。credentials非推奨警告のみ。既存レート再計算・配信は実行していない。
- HEAD 64d6672 のCloudflare専用CI（45531321991）と全体CI（45531321598）はともにsuccess。PR #24はDraft。
- Windowsのgit pull --ff-onlyは複数マージ先設定により失敗したため、今後は git pull --ff-only origin feat/cloudflare-data-worker-preview を使用。初回補助スクリプトはPublicDirを明示して実行成功。
- 保存後の独立読み取り照合用にチャット添付 verify-staged-migration.zip を準備（PS1/MJS）。Wrangler認証で preview/publications/current.json、参照先候補、8原本のみを一時フォルダにGETし、既存CLIで実移行元・Firestore選手計算属性・鮮度を再検証。原本全項目、履歴全項目、計算属性、公開14ファイル（生成時刻とランダム暗号IV以外の全内容を復号比較）を照合。最後にheadのSHA-256一致確認、ローカル一時ファイル削除。R2書込み・削除・配信なし。
- 補助ツールのNode構文検査、合成データの正常・履歴改変・原本改変・暗号文改変の4チェック、ZIP検査成功。Windows PowerShell実行と実R2照合は未確認。GitHubアプリコードは変更せず、ツールはチャット添付のみ。
- 次はWindowsでZIPを展開し verify-staged-migration.ps1 を実行して件数と VERIFIED 行を確認。正式側の更新停止を維持。配信機能有効化・Secrets設定・実配信は別途承認後。今回の資料更新後CIは未確認。今回の作業による追加R2書込み・本番変更・mainマージなし。

## 2026-11-25 R2初回保存後の実データ照合成功（最新）

- ユーザー提示の verify-staged-migration.ps1 実行ログで、非公開R2のcurrent.json、参照先候補、8大会スナップショットの実取得と比較が成功。大会8、試合337、選手42、レート対象40、計算チェックポイント8、公開JSON14、正式Firebase公開JSON9件一致。原本・履歴・公開候補の照合成功と VERIFIED: revision 1 staged; published revision 0; head unchanged. を確認。既存レートの再計算・配信なし。credentials非推奨警告のみ。
- HEAD 065c137 のCloudflare専用CI（45532015585）・全体CI（45532015579）は両方success。PR #24はDraft。
- データ移行の保存・読み戻し照合は完了。Cloudflareでの公開配信は未実施。正式側の更新停止を維持する。
- 配信コードを再読込し、現状のwrangler.jsoncにはENABLE_PREVIEW_DEPLOYMENT、CF_ACCOUNT_ID、CF_API_TOKENがないことを確認。Workerは配信APIを503で拒否する設定。配信実装は専用Worker名固定、Assets Direct Upload、基準版モジュール・_headers・バインディング継承、新版作成、100%配信、R2状態更新の順。Cloudflare公式Direct Uploadおよびbeta version APIのハッシュ・アップロード・inherit仕様を確認したが、実APIの権限、応答形式、CPU制限、Secret継承は未検証。
- 次はユーザーの別途明示承認後に、専用Workerに限定できる最小権限のAPIトークン設定、実環境の配信事前確認、配信機能有効化、revision 1の配信を実施する。可能な限り読み取り専用で基準版と権限を先に確認し、トークンをチャット・GitHub・ログへ出さない。既存Firebase/Pages正式環境は変更しない。公開URLの14 JSONとR2候補の一致、認証API、CORS、キャッシュ、配信版とheadの一致を検証する。
- 今回は引き継ぎ資料更新のみ。アプリコード変更、追加R2書込み、Secrets設定、Worker再デプロイ、実配信、mainマージなし。今回更新後CIは未確認。

## 2026-11-25 ユーザー再確定：Firestore一時保存とR2確定保存の境界（最優先）

- 「大会情報を保存」はFirestoreに編集中・未公開の大会原本を一時保存する。R2への確定保存や公開JSON生成・配信は行わない。端末IndexedDBは作業用キャッシュとして利用可能だが、Firestoreの一時保存を置き換えない。
- 「公開情報を更新」はボタン押下時の最新入力（未保存変更も含む）を使用し、既存の権限・公開revision競合検証後、管理端末のWebWorkerで計算した確定原本・レート状態・履歴を非公開R2へ永続化する。R2の確定保存成功後、同一内容のFirestore一時保存が存在する場合だけ削除し、そのまま公開用JSON生成・Workers Static Assets Direct Uploadによる配信へ進む。
- 安全な実装方針：一時保存の削除は対象大会・保存revision/内容の一致を条件にし、別端末による新しい下書きを削除しない。R2保存失敗ならFirestoreを残す。R2確定後の配信失敗は同じ確定版から再試行し、再計算や再確定を強制しない。削除失敗は配信と別に再試行できる設計にする。詳細なスキーマ・条件付き削除・再試行は未実装。
- 静的公開先はWorkers Static Assets。通常の閲覧でWorkerスクリプト・Firestore・R2を呼び出さない（認証・復号鍵取得など既存の例外は維持）。Direct UploadでJSONを更新し、Pagesの月500ビルドやWorkers Buildsの月3000分を消費しない。静的リクエストは無料・無制限だがAPIレート制限・Worker/R2等の無料枠と静的ファイル上限はある。公式: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ および https://developers.cloudflare.com/workers/static-assets/direct-upload/
- 現状コードは useWorkspaceController.ts の handleSaveCloudflarePreview がR2ステージを兼用し、workspaceStore.ts はIndexedDB保存、cloudflarePreviewPublisher.ts はR2スナップショット・ステージ・配信APIを呼ぶ。今回再確定したFirestore一時保存→R2確定→同一下書き削除→公開の通常運用フローとは不一致。次は既存Firestore保存経路・Security Rules・権限・通常管理者経路を精査し、設計とテストを修正する。
- 既に実R2へ保存・照合済みの8大会337試合・revision 1 stagedは正式版からの一度限りの初回移行データなので維持する。再移行・再計算・削除は不要。公開実行は保留し、通常運用の仕様修正を先に行う。過去の「大会情報を保存でR2ステージ」という記録より本節を優先。
- 今回は確定仕様と引き継ぎ資料の修正のみ。アプリコード、Firestore/R2データ、Worker設定、正式版、mainは変更しない。

## 2026-11-25 Firestore大会下書きの第一段階実装（最新）

- ユーザーから実装継続承認。旧保存経路、Security Rules、管理画面の役割制限、IndexedDB保存を確認した。
- 本人専用の workspace-drafts/{uid}/tournament-drafts/{tournament-id} を追加。大会設定・試合のみJSON文字列で保存し、公開基準revision・更新トークン・時刻を保持。1件700KB（UTF-8）まで。payloadはインデックス除外。公開原本ではなく本人作業領域なので他管理者（スーパー管理者も含む）は読めない。公開権限はWorkerで別途検証する。
- Cloudflare設定時のみ大会・ベイ・結果画面に選択大会の一時保存と本人下書きの明示復元を追加。未確定大会も保存可。旧R2保存ボタンを公開画面から除去し、明示公開経路のみR2へ送る。Firestore一時保存のトランザクションで取得時トークンと内容を比較し、他端末の変更を上書きしない。端末を再起動した場合や別端末変更時は明示復元が必要。公開基準revisionが異なる下書きの自動統合はまだ行わない。
- Rulesと合成単体テストを追加。CIでbuild/test/Rules Emulatorを確認予定。未公開大会を含む復元の実ブラウザ確認は未実施。
- 未完了：R2確定成功後の同一Firestore下書き条件付き削除と再試行、公開基準が変わった下書きの再統合、通常管理者公開、公開経路の分離・実配信、手動リセット。検証済みrevision 1 stagedは変更せず、Firestore Rulesも本番へデプロイしない。

## 2026-11-25 管理画面再編と単独8人リーグ仕様（最新）

- ユーザー確定：最終タブ順は出力、選手、パーツ管理、大会、お知らせ、管理者。出力は独立のまま先頭、既存の空白帳票（名前手書き）・参加者名簿の仕組みとレイアウトを維持。大会入力の末尾への出力追加は不要。大会は新規作成・修正／復元・ベイ登録・結果・レート計算・公開を縦方向に統合。お知らせは新規・修正／復元を同一タブに統合。管理者はスーパー管理者限定。選手・パーツ・お知らせもFirestore一時保存対応し、ベイは大会下書きに含める。既存権限・機能を維持。全体統合は未実装。
- 参加者8人の単独リーグの新規自動大会作成だけ完全総当たり7試合（28試合）。22〜24人等の複数リーグに含まれる8人枠は各6試合のまま。既存大会原本、独立帳票出力・公開ゲスト総当たりツールの既定値は変更しない。大会作成の自動構成と公開リーグ分け早見表の説明、関連テストを更新。
- 今回は既存ナビの出力を先頭へ移しパーツ管理表記に変更。6タブへの統合、一時保存の共通化、選手・パーツ・お知らせ対応、条件付き削除、通常管理者公開は後続工程。
- 前回HEAD d16f67e はbuild・通常テスト70ファイルとCloudflare専用CI成功、Rules Emulatorはルール文字列置換時のドル記号解釈により構文破損し失敗。前の正常なRulesから下書きルールを正しく挿入し修復。新CIは未確認。本番Rulesは未デプロイ。
- 既存R2 revision 1 staged、正式Firebase、配信設定、mainは変更しない。

## 2026-11-25 Cloudflare管理画面の6タブ統合（最新）

- ユーザーが実装続行とCloudflare版限定を指示。PR #24 はDraft、main未マージ。HEAD ebe5cee の全体CI（45535725591）・Cloudflare専用CI（45535725575）はともにsuccess。Rules修正も成功。
- Cloudflare環境変数がある場合だけ出力を初期タブとする6タブ（通常管理者は出力・選手・大会）に統合。Firebase向けの従来ナビ・画面遷移は維持。大会タブで新規作成と修正／復元を切り替え、選択大会の基本情報、ベイ登録、結果、一時保存、統計と公開状態を縦に並べる。独立出力機能は変更せず、旧大会内空白帳票はFirebase画面で維持。お知らせの新規・修正を切り替え可能にした。
- Firestore大会下書きは一覧から選択した1件だけを最新トークン・基準revision確認後に復元。他大会を一括上書きしない。個別公開が未完成のため統合画面の新規全体公開は無効にし、既存候補の配信状態・再試行のみ残した。Cloudflare公開画面からFirebase OAuth公開ボタンを除去。通常管理者公開は後続工程。
- 追加テスト：ナビ6タブ、通常管理者権限、Firebase旧構成、CloudflareのFirebase公開ボタン非表示。実ブラウザでの画面遷移・モバイル表示、CI結果は未確認。
- 未完了：選手・パーツ・お知らせの一時保存／復元、個別公開、確定後の条件付き削除、公開競合と再試行、手動リセット。R2の実データ、正式サイト、Firestore Rules本番、配信設定、mainは変更しない。

## 2026-11-25 共通下書き基盤と各画面の接続（最新）

- 7e4a353 の全体CI・Cloudflare専用CI成功。901e019 で共通一時保存基盤とRules・テストを追加。大会の既存形式を維持し、選手1人・お知らせ1件・パーツマスター全体を保存。パーツは採番と順序の一貫性のため全体単位。削除予定も保存。本人専用、選手は通常管理者も、他マスターはスーパー管理者のみ。
- Cloudflare設定時だけ選手・パーツ・お知らせの保存をFirestore下書きへ接続し、一覧から個別復元。選手の復元時は最新確定マスターとの基準比較と所有者・参加履歴・認証UID確認。パスワードは永続化しない。復元時の基準revision不一致・更新トークン不一致は停止。パーツ復元では使用済みIDを確認。
- Firebase版の従来画面・保存処理を維持。Cloudflareの旧選手一括確定を画面とコントローラーで停止。個別確定・公開APIは未完成。新CI、実ブラウザ、実Firestoreは未確認。本番RulesやR2変更なし。
- 次は個別確定・公開候補の統合、通常管理者公開、確定成功後の同一下書き条件付き削除・再試行。未保存大会フォーム／個別入力の扱いや他revision下書きの再統合も検証する。

## 2026-11-25 大会作業順・ベイ帳票順・条件付き削除基盤（最新）

- HEAD f22bfb9 の全体CI（45537786423）・Cloudflare専用CI（45537786398）はともにsuccess。901e019も両方success。PR #24はDraft。
- ユーザー確定：Cloudflare大会タブは大会作成／修正→結果入力・大会確定・レート計算→ベイ登録→一時保存／公開の順。ベイ登録は結果入力と同じ上位リーグA→B→C、各リーグの帳票の選手配置順（結果順位順ではない）で表示・保存後自動移動。決勝のみ・Firebase旧画面は従来の参加者順。旧結果画面への移動ボタンは統合版で非表示。ベイ登録を結果確定の必須条件にしない。帳票出力変更なし。
- 共通下書きに、取得時トークン・基準revision・payload・saved-atが全て一致する場合だけトランザクションで削除する関数を追加。欠損は冪等成功扱い、変更済みは保護。R2確定後に呼ぶための基盤であり、まだ実公開経路には接続していない。自動削除は未実行。
- 既存の scoped-publication.mjs は確定済みカタログから対象大会のみ統合する入口があるがWorkerのルート未接続。通常管理者の計算・確定・配信経路、管理対象別の公開API、R2確定後の条件付き削除の接続・再試行は未完了。初回revision 1 stagedを変更しない。新CI・実環境未確認。本番変更なし。

## 2026-11-25 個別公開のサーバー入口とお知らせ確定（最新）

- HEAD 190ab9d のCloudflare専用CI成功、全体CIは着手時実行中。PR #24 Draft維持。
- 既存の大会申請統合処理を GET /api/preview/tournament-proposals/{id}/calculation-input へ接続。申請者本人・現在の大会権限・配信済み基準revision・確定レート履歴・確定選手計算属性・参加者IDを検証。他大会の原本、既存試合別レート変動、確定マスターを使用し、端末の未公開編集を混ぜない。内部R2参照は返さない。計算入力のみで、通常管理者の計算結果確定・配信は未接続。
- POST /api/preview/publications/notices を追加。スーパー管理者限定、配信済みrevision一致の場合だけ指定お知らせ1件の追加・修正・削除をR2候補へ反映。レート再計算なし。お知らせJSONと大会indexのrevision/生成日時のみ変更、他公開JSON・暗号文・原本参照・計算履歴を維持。未配信候補がある場合は409。今回の方式はR2候補確定までで、UI・Firestore削除・配信への連結は未実装。
- 追加テストは合成データのみ。新CI、実API、CPU使用量は未確認。既存の端末WebWorker計算を活用しつつ通常管理者の送信計算結果をどう検証するかが次の課題。無料枠に収まることを実測せずサーバー全大会計算へ切り替えない。
- 初回revision 1 staged、正式Firebase、Rules本番、配信設定、mainに変更なし。

## 2026-11-25 ユーザー確定：管理者ブラウザの計算結果を信頼する（最優先）

- 通常管理者・スーパー管理者ともにレート／RD／Volatility／試合別変動／統計の計算は管理者ブラウザの既存WebWorkerで行い、Cloudflare側で計算の正しさを再計算・照合・承認しない。受信値を信頼する。従来の「通常管理者の計算結果をサーバーでどう検証するか」は不要。認証、担当大会の編集権限、公開基準revision、R2条件付き更新、最低限の保存形式・対象範囲確認は維持する。
- 過去大会を変更したら変更大会自身から後続の大会（開催日順、同日なら登録順）を新RD方式で再計算する。開催日を変更して並びが変わる場合は旧順と新順で最初に差が生じた位置から計算する。直前の確定チェックポイントを起点とし、変更より前の旧レート・RD・Volatility・参加日・試合別変動をそのまま維持。各大会では参加選手だけ更新し、非参加者の状態は保持。手動リセット履歴がある場合も既存の順序で処理する。
- R2から取得した配信済み原本・選手計算属性・チェックポイントを入力とし、公開対象大会の最新入力だけを統合。管理端末内の別の下書きを混ぜない。既存 replayRatings / recalculateWorkspaceInWorker の差分再計算を利用する。R2への送信対象は変更大会原本、再計算対象大会の派生レート・試合別変動、更新されたチェックポイント、全体の最新レート状態、更新が必要な統計。対象外の大会原本・所有者・ベイ・試合結果・大会revisionは変更できない。後続大会の派生レートは通常管理者でも更新可。更新前の原本や候補は保持し、公開headを原子的に切り替える。
- 同時公開は既存revision／ETagで競合を拒否し、最新確定データでブラウザが再計算してから再試行する。計算値を信頼するため悪意ある管理者やクライアント不具合による不正レートはサーバーでは防げないというトレードオフがある。確定履歴・原本から復旧できるよう保存する。
- HEAD 4e58997 と190ab9d の全体CI・Cloudflare専用CIはいずれもsuccessを確認。今回の変更は仕様記録のみ。次はこの仕様に従い大会個別確定API、ブラウザ計算結果の受け渡し、条件付き削除、配信と再試行を実装。初回revision 1 staged、正式Firebase、R2、配信設定、mainは変更なし。

## 2026-11-25 大会別のブラウザ計算差分確定API（最新）

- PR #24 Draft。0f87140のCloudflare専用CI成功、全体CIは着手時実行中。
- 大会計算入力に変更開始チェックポイント・対象大会ID・イベントキーを追加。開催日移動も旧順との差分開始位置で扱う。POST /api/preview/tournament-proposals/{id}/commit を追加。通常管理者本人の申請・最新権限・基準revisionを確認し、計算値は再計算しない。送信形式、対象大会とチェックポイントの対応だけ確認。
- 変更前のチェックポイント・原本参照・静的大会JSONを再利用。変更大会と後続大会のみ新しい不変スナップショットを生成。後続の試合・ベイ・権限・大会revisionは確定済み原本を維持。公開マスターは旧候補のバイト列を保持。全体レートと統計を更新し、公開選手フィルタを維持。全保存後にheadをETagで更新。同じ申請が現在のheadに確定済みなら再確定しない。
- 合成テストで通常管理者の計算値信頼、先頭保持、後続原本維持、開催日移動、対象外・欠落・他人申請拒否、同じ申請の再試行を追加。今回CI・実API・CPU制限・大規模データは未確認。現行2MiBスナップショット制限と8MiBリクエスト制限あり。計算結果の検証は追加しない。
- ブラウザからの計算・確定呼出、下書き条件付き削除、通常管理者の配信・再試行、マスター個別確定は後続。初回revision 1 staged、正式Firebase、R2、配信設定、mainは変更しない。

## 2026-11-25 ブラウザ計算・個別確定クライアント接続

- bb515ef の全体CI・Cloudflare専用CIともに成功。既存WebWorkerを利用する大会個別計算アダプターと申請・計算入力取得・確定APIクライアントを追加。R2入力のみ使用し、端末下書き・ログイン情報を計算に混ぜない。対象大会の派生値とチェックポイント差分・全体状態・統計を送信する形式に変換。画面ボタン・削除・配信への接続は次工程。
- 今回のCI・実ブラウザは未確認。初回revision 1 staged、正式Firebase、R2、配信設定、mainは変更なし。

## 2026-11-25 大会画面から個別確定・条件付き削除

- Cloudflare大会タブに個別R2確定ボタンを追加。通常管理者も担当大会を確定可能。旧全大会送信経路を個別申請・確定原本取得・ブラウザ計算・commitへ置換。公開済み大会のrevisionを基準にし、端末の編集回数を採用しない。
- 確定前にFirestore下書きを取得し、基準revisionと内容が一致する場合のみ、確定応答後に既存トランザクションで条件付き削除。削除失敗や他端末更新は保持。端末全体の基準revisionは変更しない。
- 自動配信は未接続のためボタンはR2確定保存と明記。初回配信後の実環境検証、確定後の端末再同期、削除再試行、応答喪失時の申請ID保持は後続。今回CI未確認。正式Firebase・実R2・mainは変更なし。

## 2026-11-25 通常管理者の配信・再試行権限

- 0689004の全体・専用CI成功、8a5ef0eの専用CI成功、全体CIは着手時実行中。
- 公開状態取得を認証済み管理者に開放。配信APIは通常管理者本人が確定した候補のみ許可し、スーパー管理者は従来通り。revision照合・既存ETag排他・配信無効設定を維持。権限単体テスト追加。
- 画面からの自動配信・再試行・端末再同期は未接続。今回CI未確認。実配信、R2、Firebase、mainは変更なし。

## 2026-11-25 大会公開ボタンから配信・再試行接続

- daaa7cdと8a5ef0eの全体・専用CI成功。大会画面の公開情報を更新からR2確定、条件付き削除、配信まで接続。配信失敗は確定済みとして表示し、保存済み候補の再試行へ誘導。通常管理者にも公開状態・再試行画面を表示。サーバー側の候補所有者権限と配信無効設定を維持。
- 端末全体のrevision更新はまだ行わない。次は安全な端末再同期と応答喪失対策、個別マスター公開。今回CI未確認、実R2・正式Firebase・main・配信設定変更なし。

## 2026-11-25 単一下書き方式への変更（ユーザー承認）

- 管理者UIDごとに大会・選手・パーツ・お知らせを通じて最大1件。固定 workspace-drafts/{uid} に種類・対象ID・既存メタデータを保存。トランザクションで対象変更・別端末競合を拒否。固定パスのRulesを追加。
- 既存サブコレクションのRulesは移行確認まで維持し、旧下書きは削除しない。旧下書き検出・移行、起動時自動復元、画面編集制限、明示破棄、公開前の強制保存、公開後再同期は次工程。現段階では保存層のみ変更。CI未確認。実環境変更なし。

## 2026-11-25 Rules構文修正

- e50b892の専用CI成功、全体CIはRulesコンパイルで失敗。文字列置換の正規表現末尾ドル記号による原文重複を修正。旧Rulesを基準に固定パスだけ追加し直した。今回CI未確認。実環境変更なし。

## 2026-11-25 起動時の大会下書き自動復元

- Cloudflare起動時に固定Firestore下書きをサーバーから取得し、端末大会下書きより公開原本を優先。大会下書きは権限と基準revisionを照合し自動復元、結果画面を選択。取得失敗は既存のfailed経路で停止。大会編集・新規作成に部分的なロックを追加。
- マスター自動復元、全操作ロック、破棄、旧形式移行、パーツ端末キャッシュ整理、基準変更時の復旧は未完。今回CI未確認、実環境変更なし。

## 2026-11-25 マスター自動復元

- a7fa668の専用CI成功、全体CIはRules正規表現の閉じ引用符欠落で失敗。引用符修正。
- 起動時に選手・パーツ・お知らせの固定下書きを復元し、公開パーツを優先する。マスター保存時に対象ロック状態を更新。今回CI未確認。画面制限、破棄、旧下書き移行、公開直前保存、再同期は未完。実環境変更なし。

## 2026-11-25 破棄・画面ロック

- 固定下書きの条件付き破棄と再読込を追加。読込失敗画面からも破棄可能。対象外タブのフォームをfieldsetで無効化、大会新規作成と端末復元を制限、対象大会・選手の編集権限表示を絞る。大会復元時は編集モードを強制。
- 対象外画面の閲覧操作も一部無効化される暫定実装。全操作の厳密なロック、旧下書き移行、公開前保存、再同期は後続。前回専用CI成功、全体CI着手時実行中。今回CI未確認。実環境変更なし。

## 2026-11-25 公開前保存と成功後再同期

- ecb24c7専用CI成功、全体CIはRules破損で失敗。438fa23の原文を基準にコールバック置換で引用符修正、重複なしを確認。
- 大会公開直前に固定下書きを強制保存し、配信成功後のみ条件付き削除・再読込。配信失敗は下書き保持。再試行成功時の安全な削除には確定候補と下書きの永続的な紐付けが必要で未実装。今回CI未確認、実環境変更なし。

## 次回の具体的な順序

1. 専用Workerのdry-run・新規デプロイ、静的health応答、CORS、未認証拒否を確認済み。
2. 認証済みスーパー管理者で公開headが空（revision 0 / published-revision 0 / empty）であることを確認済み。非公開バケット設定を維持する。
3. 正式側の更新停止・初回保存の承認済み。初回移行CLIの--stage実行成功（revision 1 / staged / published-revision 0）。
4. 保存された候補・原本・共通計算履歴の実R2読み戻し照合は成功。次はFirestore一時保存とR2確定保存・条件付き削除・配信を分離する通常運用フローの設計・実装・検証。実配信は保留。
5. 通常管理者の公開処理、手動レートリセット、並行環境総合検証を完成させる。
6. 本番切り替えはユーザーの明示承認後。既存正式環境を保全する。

## 注意すべき未確定事項

- **履歴取得権限（確定）**：一般ユーザーは現在・大会終了時レートと変動を閲覧できる。通常管理者は全選手・全主催者分の内部計算状態とチェックポイントを取得できる。他主催者の大会原本を編集する権限は与えない。
- **公開revision 0の旧データ**：Cloudflareの公開JSONが未配信の段階で、旧Firebase版データと旧R2スナップショットをどう同一revisionとして扱うか、移行時に厳密な整合性確認が必要。
- **旧チェックポイントの欠損**：補間のための旧式再計算はしない。欠損したら停止し、ユーザーに確認する。

## 作業の安全規則

- PR #24はDraftのまま。
- 本番Firebase、既存R2原本、詳細対戦分析R2を変更しない。
- `ENABLE_PREVIEW_DEPLOYMENT=true`を勝手に設定しない。
- 未確定仕様が実装に重大な影響を与えるときはユーザーへ質問する。
- この引き継ぎファイルを**常に1ファイルだけ上書き**して更新し、別ファイルへ分割しない。

## 2026-11-25 公開候補と下書きの紐付け
- 528e23aの全体・専用CI成功。大会申請からR2 headへ下書きトークンと対象IDを引き継ぎ、本人の状態取得だけに返す。再試行成功後の条件付き削除と再読込を追加。起動時の復旧・後続候補での履歴保持・専用テストは未完。今回CI未確認、実環境変更なし。

## 2026-11-25 起動時の公開済み下書き復旧
- aa61a17専用CI成功、全体CI着手時実行中。起動時に本人の最新公開候補の対象ID・トークン・基準revisionを照合し、公開済みなら条件付き削除後にFirestore再取得。マスター復元時の対象タブ選択も追加。後続候補にまたがる履歴、配信中の編集停止、専用テストは未完。今回CI未確認、実環境変更なし。

## 2026-11-25 後続公開をまたぐ復旧記録
- 683e3f3・aa61a17の全体/専用CI成功。公開成功時のhead CASに管理者ごとの最新復旧記録を追加し、次候補にも引き継ぐ。状態APIは本人分のみ返し、起動時の削除判定に使用。旧候補は最新head照合へフォールバック。管理者数に比例する記録サイズ、同一管理者の過去記録、配信中編集ロック、専用テストは今後確認。今回CI未確認、実環境変更なし。

## 2026-11-25 公開中の固定下書き保護
- c972631全体/専用CI成功。公開前保存と公開中フラグを同一Firestoreトランザクションに統合。公開中の変更をRulesと保存処理で拒否、通常破棄も拒否。公開済み照合時のみクライアントの条件付き削除を許可。RulesはR2を照合できないため直接deleteの権限は従来通り。確定前失敗時のロック解除・同一内容再試行の復元整合性・UI編集制限・専用テストは未完。今回CI未確認、実環境変更なし。

## 2026-11-25 確定送信前の公開ロック復旧
- 公開ロック取得時は毎回新規トークン、二重取得拒否。commit-started=false の準備中のみトランザクションで解除または確定開始へ移行。再読み込み・確定前失敗で解除、確定開始後は維持。旧ロックのphase不明時も維持。通常マスター保存に誤って公開中フラグを立てるUI状態を修正。確定開始後の応答喪失と再申請、直接API削除制限、専用テストは未完。今回CI未確認、実環境変更なし。

## 2026-11-25 確定申請IDの永続化
- 確定開始と同時にFirestoreへproposal-idを保存し、再読込後も同じ申請を識別可能にした。再試行処理の接続は次工程。旧ロックはIDなしのため自動再送しない。今回CI未確認、実環境変更なし。

## 2026-11-25 固定申請の再試行接続
- bda1e52全体・専用CI成功、9894987専用CI成功。公開操作時にFirestore固定申請を再取得し、確定済みなら配信のみ、未確定かつ同一公開基準なら同じ申請IDからブラウザ再計算・確定を再試行。基準変更時は保持。競合時の解除、専用テスト、画面編集制限は未完。今回CI未確認、実環境変更なし。

## 系統別公開管理への設計変更（ユーザー承認済み）
- 大会・レーティング、選手、パーツ、お知らせの4系統。計算に影響する選手・パーツ変更は大会系統も取得。独立更新は並行準備可能、最終候補統合と配信のみ共通CASで直列化する。
- 第一段階: R2候補・headにdomain-revisionsを追加。旧候補は既存番号から初期化。大会・お知らせの更新対象を指定、旧全体更新は全系統進行。専用単体テスト追加。まだ共通revisionチェックを維持し、並行公開は許可しない。
- 次段階: 系統別ロックと依存版の取得、最新候補への差分統合、ブラウザ・Firestore基準の移行、選手/パーツAPI。実環境変更なし、CI未確認。

## 系統別ロック基盤
- c356196 / 40070c5 全体・専用CI成功確認。系統ロックを同一headのETagで複数まとめて取得・所有者とトークンで解除する基盤と単体テストを追加。候補切替時もロック情報を保持。まだAPI未接続で、確定時のロック照合・安全な復旧・差分保存は次工程。保存形式変更許可を受け、系統別不変原本＋公開マニフェストを検討。実環境変更なし、今回CI未確認。

## 系統別依存ポリシー
- 24c7cb1 全体・専用CI成功確認。操作別の必要ロックと確定時の所有者・トークン・依存版照合を共通化。選手追加・表示変更、パーツ追加、お知らせは独立。選手削除・計算属性変更、パーツ変更・削除は大会系統も必要。操作分類は今後サーバー側で実差分から決定し、追加時のレート状態統合も必要。まだAPI未接続、今回CI未確認、実環境変更なし。

## 公開候補の分離保存基盤
- 0182132 全体・専用CI成功確認。公開ファイルをSHA-256参照で不変保存し、変更なしの参照を再利用する共通モジュールとテストを追加。旧インライン候補の読み込み互換性、欠損・ハッシュ不一致の拒否を実装。今回は未接続の基盤のみ。次に全候補読み込み経路を接続し、保存切替を行う。R2実環境変更なし、今回CI未確認。

## 系統単位の保存へ変更
- 48fe0df の両CI成功確認。ユーザー承認により4系統単位の保存・復元基盤を追加。100大会で4 GET、お知らせ単独変更で1 PUT、日本語復元・破損拒否をテスト。公開API未接続、今回CI未確認、実R2変更なし。旧ファイル単位のヘルパーは共通ハッシュ保存処理として再利用。

## 更新対象のみの保存
- e990780 両CI成功確認。更新対象の系統だけを保存し、他系統は参照のみ引き継ぐ共通処理とGETなし・PUT1回のテスト追加。ブラウザで公開JSON・配信用ハッシュ生成する方針を採用。既存Static Assets処理は全件JSON解析・Base64・ハッシュ計算をWorkerで実行しているため次に分離。今回CI未確認、CPU・メモリ実測未実施、API未接続、実R2変更なし。

## 試合別レート変動の閲覧時復元
- 60cd61d 両CI成功。既存Glicko-2の寄与度は終了RD（上限適用前）の二乗係数×g(RD)×(勝敗−期待値)。共通復元関数と勝敗相殺テストを追加。丸め済み公開レートからの比例配分は相殺時に不可能。終了RD上限適用時の扱い、既存337試合との照合、公開形式と閲覧側接続は未実施。CPU・メモリ実測未実施。本番変更なし。

- 83e8077 両CI成功。終了RD上限350で寄与度が失われないよう GlickoUpdate に contribution-deviation（上限適用前）を追加。極端なレート差で上限に達するケースと空対戦テスト追加。既存計算式・確定値は変更なし。新CI待ち、公開形式・閲覧側未接続、337試合照合・負荷実測未実施。

- 666416c 両CI成功。大会別計算結果に上限適用前RDを伝搬し、4項目の MatchRatingBasis 抽出関数と精度・旧データ不足テスト追加。旧データのRDは推測しない。新CI待ち、公開形式・閲覧側未接続、337試合照合・負荷実測未実施。

- 51eec99 両CI成功。個人戦績画面に暗号化領域 match-rating-basis の読み取りを追加。旧形式維持。不戦勝は復元しない。新CI待ち、書き込み側未接続、337試合照合・負荷実測未実施。

- 8438356 両CI成功。管理者の差分計算→コミット→R2原本→暗号化公開JSONに復元用データを追加。移行検証のため旧変動値も保持。サーバーは形状のみ確認。新CI待ち、337試合照合・負荷実測未実施。

- e1784d6 両CI成功。復元用4項目の暗号化・復号往復、非公開性、旧形式併存のテスト追加。新CI待ち。実データ337試合照合・負荷実測は未完了。

- 71834dc 両CI成功。60合成レート期間（504試合分）でJSON往復・逆順復元・逆順再計算の比較テスト追加。実大会337試合の照合とは別。新CI待ち、負荷実測未実施。

- cdb56f3 Cloudflare専用CI成功。ローカルNode22.16で旧ZIPのGlicko2ソースに現行差分を反映した合成負荷測定（各1000回、実ブラウザ/Workerではない）。8人28試合: JSON 1900→1060B、CPU 0.017→0.036ms、サンプルheap増分1013→998KiB。21人71試合: 4782→2759B、0.031→0.060ms、2007→2013KiB。42人273試合: 18234→5484B、0.143→0.273ms、2068→4001KiB。最大誤差5.684341886080802e-14。heapはGC含む1000回の観測値で単大会ピークではない。暗号化後の全ファイル容量、実337試合、Worker CPU/R2負荷は未検証。旧保存値削除は保留。

- cdb56f3 両CI成功。旧形式は小数第1位で保存するため閲覧側も同じ丸めに修正。前回の合成容量測定は旧保存精度との同条件比較としては未確定。実データ監査用のopt-in Vitestを追加（BEYRATE_AUDIT_PUBLIC_DIR / BEYRATE_AUDIT_HISTORY / BEYRATE_AUDIT_KEYS）。ローカル読取・復号のみ、旧終了状態・保存寄与度・UTF8容量を比較し、欠落は失敗とする。実データ未実行、旧形式削除保留。

- 906e59c 両CI成功。2026-11-26 Windows実データ監査ユーザーログ確認: 8大会337試合674値、欠落/余分/差分/状態差分/maxError全0。旧24289B→新16241B（暗号化前関連JSON、33.1%減）。Scoped公開は新形式のみ送信・保存、旧クライアントは移行期間互換。新形式を復元する管理画面を接続。旧大会原本・Firebase版は維持。新CI未確認、実デプロイなし。公開JSONのブラウザ生成、系統ロック統合は未完了。

- dea77b1 Cloudflare専用CI成功、全体CI実行中の時点で確認。大会公開JSON生成・AES-GCMと静的アセットハッシュを共通ESMへ抽出し、管理画面WebWorkerの差分生成APIとテストを追加。現行Cloudflare配信経路は共通実装を呼ぶ。ブラウザ生成結果のコミットAPI接続・公開フィールド境界検証・差分manifest統合は次工程。新CI待ち、実配信なし。

- dea77b1 両CI成功。70c8156 Cloudflare専用CI成功、全体CIはテスト用PrivateDataKeyDocumentのupdated-at欠落で型エラー。2件のテスト型を修正。端末生成大会JSONの受入境界（公開項目と原本対応、AES-GCM認証、暗号化領域の原本対応、元の文字列保持）と4テストを追加。レート・統計の数学的再検証なし。APIへの接続・ハッシュ差分統合は未実施。新CI未確認、実環境変更なし。

- f22220d 両CI成功。Scoped通常公開・再試行で管理者WebWorker生成の対象大会JSONを送信し、Workerは原本との対応確認後に同一文字列を保存。旧端末の互換経路を維持。不一致・対象外保持・同一文字列の統合テスト追加。ブラウザ生成ハッシュ/Base64はまだ配信API未接続、一覧/全体レート/統計のJSON化はサーバー側。8MiBリクエスト上限維持、実負荷未測定。新CI未確認、実環境変更なし。

- b76121d 両CI成功。静的アセットmanifestを確定候補に保存し、前候補と同一文字列のハッシュ再利用、配信時はCloudflare要求分のみBase64再生成・ハッシュ照合。旧候補互換。ブラウザ提供ハッシュを無検証で採用しない（別内容の配信防止）。新規/変更分は確定時にサーバーで1回算出、配信要求分のみ再照合。基準候補読込が1 GET増えるため、系統分割統合時に削減予定。新CI待ち、CPU/R2実測未実施、実環境変更なし。

- 942c955 Cloudflare専用CI成功（全体CI実行中時点）。確定候補の系統分割を保存・読取・配信・大会申請・お知らせ経路へ接続。全体公開番号が変わる一覧JSONを候補メタデータへ分離、4系統の不変参照を保持。旧inline/参照形式は読み取り互換。内容一致の系統はPUT省略。テストのR2モックと系統参照確認を追加。全系統の読取は現段階で残る、系統ロックは未統合。新CI未確認、実環境変更なし。

- 942c955 両CI成功、cd1571e Cloudflare専用CI成功（全体CI実行中）。大会・お知らせ確定APIにサーバー処理中の系統ロックを接続。操作ごとの依存系統、所有者・トークン・版を照合し、候補確定CASと同時に自己ロック解除。失敗時解除、ETag競合の限定再試行、全体公開の競合拒否、配信開始前の残存ロック拒否。ブラウザ計算期間のロックと他系統の先行公開後の再ベースは未実装。選手/パーツの独立公開APIも未統合。新CI未確認、実環境変更なし。

- cd1571e 両CI成功、22dcbef Cloudflare専用CI成功（全体CI実行中時点）。申請時にサーバー側の大会・選手・パーツ依存版を固定し、お知らせ先行公開だけなら旧計算を最新配信済み候補へ合流。旧申請は全体版照合のまま。クライアント確定応答・本人の下書き復旧は一意トークンと対象IDを保持しつつ公開番号の飛びを許容。実際の先行公開を模した統合テスト・依存版変化拒否・クライアントテスト追加。選手/パーツ独立更新、計算中の永続ロック、確定処理同士の競合時の自動再試行は未実装。新CI未確認、実環境変更なし。

- 22dcbef 両CI成功、2c4306d Cloudflare専用CI成功（全体CI実行中）。パーツ既存種類への純粋追加の独立確定API POST /api/preview/publications/parts/additions を追加。スーパー管理者のみ、サーバー採番、既存ID/名称変更不可、過去大会で未登録IDが使用済みなら統計更新が必要なため拒否。パーツ系統のみ保存、原本・レート・統計保持。3統合テスト追加。全体公開APIの旧候補読み取りに系統復元対応漏れがあったため修正。管理画面接続とパーツ先行公開後の大会再ベース、選手独立確定は未実装。過去原本確認のため大会数分GETが増加、実負荷未測定。新CI未確認、本番変更なし。

- 2c4306d/de09512 両CI成功。パーツ系統版と統計計算依存版を分離。追加専用APIの既存原本・使用済みID検査済み追加だけ計算版維持、通常更新は計算版を進める。大会申請時に登録済みパーツだけを参照している場合に限り依存版を保存して追加先行後の計算結果を再利用。旧申請・未知IDを使用する申請は従来の完全一致。先行追加、未知ID、通常変更の統合テスト追加。管理画面からのパーツ追加接続・選手独立公開・計算期間ロックは未実装。最新CI未確認、実環境変更なし。

- 8a354fb Cloudflare専用CI成功（全体CI実行中）。既存選手表示の独立確定API /api/preview/publications/players/display を追加。Firestore確定原本を本人トークンで取得し、所有者・計算属性一致を確認、公開名・参加可否のみ更新。匿名名の既存生成を共通ESM化。選手表示版と計算依存版を分離し、表示先行公開後も大会計算値を合流可能。新規選手は未参加初期状態・リセット履歴と全選手数の照合が必要なため未対応。Firestore更新・管理画面接続・実環境変更なし。最新CI未確認。

- 8a354fb 両CI成功、590f448 Cloudflare専用CI成功（全体CI実行中時点）。新規未参加選手の独立確定API /api/preview/publications/players/additions を追加。Firestore原本・所有権、過去参加/レート履歴IDを確認。共通初期状態1500/350/0.06/欠席0。追加番号を確定候補に保持、計算開始後の追加選手のみ最新状態に補完、既存選手欠落や遅れて追加された選手の任意計算値は拒否。旧大会原本・既存履歴を維持。レート対象の新規選手は公開rating-state.jsonにも初期状態を追加するため大会系統のR2参照も変わるが大会計算依存版は不変。確定CASで競合を拒否。Firestore側の新規作成・管理画面接続・追加の負荷最適化は未実装。新CI未確認、本番変更なし。

- 590f448 両CI成功、d0a7694 Cloudflare専用CI成功（全体CI実行中）。マスター3系統のAPIに下書きトークン/対象IDの確定記録・配信済み記録による再送処理を追加。旧トークンなしリクエスト互換。型付き管理画面APIクライアント、パーツ下書きから純粋追加のみ抽出する関数とテスト追加。画面ボタン、Firestore確定、固定下書きのロック・復旧との接続は未実装。配信済み記録は管理者ごと直近1件の既存方式を使用、旧基準への自動再ベースは未対応。最新CI未確認、実環境変更なし。


- ea1acae パーツ・お知らせの独立公開ボタンと固定下書きロック、配信済み復旧を接続。選手は基本登録・表示変更のみ、Firestore選手原本と下書き確定開始を同一トランザクションで更新。確定トークンをWorkerで照合し、配信完了後の下書き削除とトークン解除を一括処理。Rulesで確定中の他経路の編集・削除を防止。ログイン設定・選手削除・既存レート対象変更・競合自動再ベースは未対応。本番変更なし。最新CI未確認。

- 公開競合の方針変更: 対象系統を問わず先にR2のETagで予約を取得した管理者を優先し、後続は409 publication-busyで時間をおいて再操作する案内。大会計算・選手Firestore確定より前に予約。15分の期限と所有者/トークン照合、候補確定時に解除。旧経路も有効予約中の確定を拒否。古い基準の自動再ベース・確定済み下書きの競合復旧は未対応。本番変更なし。

- 手動再実行の基準更新: 下書きに編集開始時の対象比較キーを保存。大会は対象revision、お知らせは対象1件の内容、パーツはマスター全体、選手は既存の確定原本キーで照合。最新基準へ移すのは未確定かつ比較一致時のみ。公開ボタン再操作または再読込で最新基準へ移し、再度の明示的な公開操作を要求。古い比較キーなしの大会・パーツ・お知らせと確定開始済み下書きは保護のため停止。Firestore Rules変更あり。本番未変更、CI未確認。

- 異常終了時の復旧: Worker確定ロックにも予約と同じ期限を設定し、期限後の再予約と古いロック除去を同一ETagで実施。期限切れWorkerの候補切替は拒否。Worker確定中はブラウザから予約を解除しない。確定開始済みマスターは別公開が先行した場合も同じ下書きトークンで再試行可能（お知らせ/パーツは比較キー一致、選手はFirestore確定トークンを再照合）。配信中の外部API異常終了と大会確定開始後の依存版変更は別途復旧が必要。本番未変更。

- 大会の確定開始後復旧: 読込失敗画面から固定申請IDで再試行するボタンを追加。新しい本人予約と現在の配信基準を検証し、対象大会のrevision・編集権限を再照合して最新レート履歴でブラウザ再計算。旧計算値の確定は拒否。対象大会自体の競合は保持・停止。本番未変更。

- 配信API異常終了復旧: 15分の配信処理リースをアップロード/切り替えの各段階で設定。期限切れアップロードは同じ候補から再取得し、旧処理の切り替えをETagで防止。切り替え開始済みは実配信版を照合するだけで、同じ版なら配信成功記録を確定、異なる版ならactivation-uncertainで停止。外部POSTの結果が不明なまま再送しない。旧期限なしロックは手動確認が必要。本番未変更。

- 負荷計測の初期実装: Cloudflare専用CIで大会総数10/50/100、更新数1/10/100の5ケースを合成データで計測。現行の系統別候補から計算入力取得と確定のNode CPU/経過時間、RSS、R2 GET/PUT・原本操作、UTF-8バイト数を記録。実Worker CPU・実ブラウザ計算・実配信API負荷は未測定。原本PUT数=更新大会数をテストで検証。CI結果未確認、本番未変更。

- 復旧方針: 途中成果を原則引き継がず、確定済み入力/公開候補を起点に手動再実行する。配信準備と外部切り替えPOST直前の確定記録を分離。POST前の失敗・期限切れは未配信バージョンを参照から外して再準備。POST後の結果不明のみ実配信版の照合を優先し、未確認の切り替えは自動再送しない。旧公開は維持し、確定候補・下書きは保持する。本番未変更。

- 合成負荷計測の結果（44180d0）: 全100大会/更新1大会で入力GET107、確定GET118、原本GET各100、確定PUT5。確定候補にWorker生成の軽量原本一覧を追加し、申請・確定の原本取得を対象に限定。旧候補は全件照合して次回確定から新形式。ブラウザ統計計算用の入力は引き続き全大会取得、対象外原本の実在は入力取得時に検証（確定時に再取得しない）。ベンチマークで確定時原本GET=更新大会数を検証。本番未変更、変更後CI未確認。

- 9de96d8再計測: 全100大会/更新1大会の確定GET118→19（原本100→1）、入力GET107は未改善。大会別統計入力をパーツマスター非依存の参加者単位勝敗・ベイ登録・母数へ共通化し、原本走査を大会ごと1回に集約。全大会/各月/累計は同一集計関数で生成。既存公開統計形式は維持。次段階で確定候補へ保存して計算入力を軽量化する。本番未変更。

- 大会別統計入力を非公開候補のsnapshot-catalogへ保存。初回全体公開および大会確定時にWorkerが検証済み原本から生成し、未変更大会の入力は引き継ぐ。旧形式は次回大会確定時に全原本を一度取得して移行。マスター更新は一覧を保持。次の段階でブラウザ計算APIの軽量入力に接続する。本番未変更。

- 軽量計算APIを管理ブラウザへ接続。compact=1対応クライアントかつ全統計入力を保存済みの場合、更新大会の原本のみ取得、先頭大会は参加者・イベントキー照合用要約、統計は全大会の圧縮入力を返す。要約が確定履歴と不一致なら再計算せず停止。旧クライアント/旧候補は従来の全件入力。合成負荷測定はcompact経路に変更、原本GET=更新数を入力/確定両方で検証。本番未変更、CI未確認。

- e68148b再計測: 全100大会/更新1大会で入力GET8、確定GET19、原本GET各1（計2、当初200）。次段階は統計差分: 新ブラウザの全体生成で期間の完全性を確認した候補のみ差分許可。変更大会と旧/新開催月の既存期間だけを端末で生成し、累計は全圧縮入力から正確に再集計。Workerは未変更期間を保持し、開催月消滅を処理する。旧クライアントは全生成、差分基準変更時は再実行。実環境未変更。

- 新管理ブラウザの統計入力生成: browser-statistics=1で変更大会の圧縮統計入力を端末WebWorkerで生成し、公開統計と同時に返す。旧候補は全原本から初回入力を端末生成。Cloudflareは対象ID・版・登録ベイ・件数範囲を照合し、勝敗集計を再計算しない。後続大会のレート変更だけなら統計入力を再利用。旧ブラウザ・初期全体公開互換経路では従来生成を維持。統計差分合流は未変更期間の保護のためWorkerに残す。本番未変更。

- 通常大会確定の原本をversion:2へ変更（大会・試合・大会固有のレート変動のみ）。全体レート/統計は候補の公開ファイルと非公開レート履歴に保持、原本へ複製しない。旧version:1原本は読み取り互換、更新対象のみ新形式化。旧全体公開の保存APIは従来形式を維持し、v2原本IDの誤使用を明示拒否。旧原本のstatistics専用APIは維持、v2原本には存在しない統計を返さず404。新旧混在・次回確定・暗号化公開内容の互換性をテスト追加。本番未変更。

- Cloudflare版はv2原本に統一し、互換は移行境界だけに残す方針。既存公開候補の一括変換API POST /api/preview/publications/migrate-snapshots（スーパー管理者限定、body: {"expected-revision": 現在の公開番号, "mode":"dry-run" または "apply"}）。公開済み・ロックなしの場合のみ、全大会とレート履歴を検証し、新原本および候補を書き込んだ後、公開ファイルが完全一致することを確認してCAS切替。旧候補・旧原本はバックアップとして残す。公開番号、レート、RD、統計、公開配信は変更しない。未生成の統計入力だけ移行時に抽出。全体公開経路も確定時にv2へ変換。実R2でdry-run/apply未実施。移行確認後に通常経路のv1読み取り・旧クライアント互換を削除する。

- Cloudflare通常大会公開APIを新形式専用に変更。候補にsnapshot-format:2を付け、移行・全体公開で全原本を新形式化した場合のみ設定。通常の計算入力/確定は未移行候補を拒否し、端末生成の統計入力・大会JSON・試合別レート復元基礎を必須とする。ブラウザの旧計算経路を削除。旧全体公開の移行入力および内部互換テストは今回残す。実R2は未移行のためデプロイ前後に専用移行APIを実行する必要がある。本番未変更。


## Static Assets正本化（新方針）
- 全データの確定保存先をStatic Assetsに統一する。R2は移行元、通常運用から段階的に外す。大会と詳細対戦を同一配信先に置く場合は共通のDOで直列化する。
- SQLite-backed PublicationCoordinatorを追加。状態はrevision、実配信版、予約owner/token/fence/phase/期限、確定直前のversion ID、直近の復旧記録だけ。外部通信はトランザクション外。準備段階の期限切れは再取得、activation段階は自動解除・再POST禁止、実配信版照合だけで確定。
- 新runnerは既存Static Assets配信関数を利用。現段階は内部基盤であり、通常API・R2経路はまだ変更しない。次は全ファイルの安全な取得・マニフェスト継承、鍵分離、移行・認可付き更新APIを接続する。
- 一般用鍵と管理用鍵を分離する。匿名者本名・非公開管理情報を一般用鍵で暗号化しない。既存の公開済み暗号文は鍵切替で自動的に失効しないため、既存配信内容の確認も必要。
- 本番・実データ未変更。DOの実Cloudflare環境検証と移行は未実施。

- Static Assets正本用のcatalog.jsonを追加。全パス・Cloudflareハッシュ・サイズを管理し、catalog自身のSHA-256だけをDOに保存して実配信版と照合する。変更パスだけハッシュ計算し、未変更ファイルは参照を維持。Cloudflareから要求された場合のみ旧ファイルを取得して再照合する。管理用JSONは /data/admin/ 以下に分離し、Worker secret STATIC_ADMIN_KEYS（{"active-key-id":"admin-v1","keys":{"admin-v1":"32バイトのBase64鍵"}}）でAES-GCM暗号化、パスをAADに使用。一般鍵とのID・鍵本体重複を拒否。鍵は管理者ブラウザにも渡さない。通常API・移行の接続、一般公開用大会JSONから運営情報を取り除く処理は別途必要。従来APIの本番動作・Firestore rulesは未変更。

- R2確定済み大会のStatic Assets変換処理とスーパー管理者専用 dry-run API `/api/preview/static-migration/dry-run`（POST expected-revision）を追加。旧公開JSONの公開部分・暗号化領域を原本と照合し、管理権限・運営フラグを一般用暗号化領域から除外。大会原本、履歴、計算属性、統計入力は管理用暗号化JSONとして別保存できる形式へ変換。既存公開レート・統計・マスター・大会一覧は維持。管理用大会原本の読み取り関数は所有者・共同管理者・スーパー管理者のみに制限するが通常APIへの接続は未実施。dry-runは件数のみ返し、R2・DO・配信に一切書き込まない。選手の本名等のFirestore原本と詳細対戦の移行、通常公開APIの接続、実環境の検証が残るため切替不可。

- 選手移行をdry-runに追加。スーパー管理者のFirebaseトークンで全選手をページ取得し、公開済み公開名・有効状態・計算属性と全IDを厳密に照合する。匿名者本名・ログイン紐付けを管理専用暗号化players.jsonへ保存する準備を実装。未公開変更/追加・日時欠損は移行を停止し、勝手に補正しない。管理者の他選手閲覧は既存仕様を維持、ただし他担当選手のログインIDとFirebase UIDは新APIから除外。新しい認証済みGET /api/preview/static/{players,rating-history,tournaments/<id>}?revision=... を追加。DO/静的catalog一致を必須としR2へフォールバックしない。ブラウザ未接続、書き込み未接続、実データ未移行。旧Firestoreの認証関連の紐付けはまだ保持。切替前に旧書き込み停止と最終照合が必要。

- Static Assets新形式の公開APIとして詳細対戦POST `/api/preview/static/battle-analysis/batches` とスーパー管理者のお知らせPOST `/api/preview/static/notices` を追加。全体catalog/実配信版照合→対象差分作成→共通DO予約→差分アップロード→配信確定。大会一覧の全体revisionは同期し、それ以外の未変更ファイルはハッシュ参照を維持。詳細対戦の新一覧は `/data/battle-analysis/index.json`、月/投稿ID.json。ブラウザのCloudflare設定時だけこの新静的形式を使用し、旧Firebase版は維持。既存投稿の移行とDO初期化が終わるまで新経路は有効化しない。旧R2投稿経路は移行完了後削除予定。本人またはスーパー管理者による照合POST `/api/preview/static/reconcile` を追加。一般ユーザーに管理鍵は渡さない。大会書込・管理画面お知らせ接続・実データ移行は未実施。

- 新Static Assetsパーツ追加・選手表示更新/新規追加APIを追加（POST `/api/preview/static/parts`, `/api/preview/static/players/display`, `/api/preview/static/players/add`）。既存の固定下書きで確定した選手をFirestoreから1件照合し、公開名・管理用原本を同じ静的配信版で更新する。認証設定/所有者/計算属性の変更は独立更新の対象外。パーツ採番処理は旧経路と共通。移行時の大会要約に使用済み全パーツIDを保持し、過去に使用されたIDの再利用を原本全件読取りなしで拒否する。新大会公開でもこの要約を更新する必要がある。ブラウザ接続・確定応答回復のマスター下書き連携・大会公開・初回切替は未実施。Firebase認証関連と旧経路は維持。

- Static Assets大会計算入力と確定の専用POST APIを追加。申請本文は永続化せずDOにハッシュ・予約・固定時刻を保持し、確定時に同じ申請と基準版を照合する。要約と履歴から必要な原本のみ復号し、既存ブラウザの統計入力・レート差分検証を再利用。管理用原本と一般用鍵から運営情報を除いた端末生成公開JSONを同時確定する。日付移動時の旧パス除去、使用済みパーツ要約更新も行う。管理画面の新API接続、予約解除・復旧UI、初期データ移行・実環境試験は未実施。
- ブラウザ計算入力の asset-format=static-v1 に対応する共通WebWorker生成処理を追加。旧計算入力は従来形式を維持し、新APIは一般鍵から運営情報を除いたJSONだけを受理する。API呼び出し元の切替は次工程。

- 管理画面接続用の静的公開状態GET /api/preview/static/status と予約解除POST /api/preview/static/release を追加。DOの管理者別の直近確定記録（対象ID/下書きトークン/revision）を配信確定と同一トランザクションで保存する。他人の確定記録や詳細対戦投稿によって上書きされない。予約解除は本人の計算中のみで、配信処理中・結果不明時は拒否する。
- 管理画面用の新APIクライアント staticPublicationClient.ts と通信テストを追加。計算・確定・マスター更新・公開状態・照合・解除・履歴取得を新URLへ限定し、旧R2へフォールバックしない。既存コントローラの公開操作と管理情報復元は次工程で接続する。

- 管理用大会の取得可能ID一覧と、固定マスター下書きの事前予約APIを追加。画面は許可された大会のみ管理用原本を取得し、他大会は公開用データを閲覧する。新クライアントに両APIを追加。

- 管理画面のCloudflare経路をStatic Assets専用APIへ接続。固定下書きから計算・確定、マスター事前予約・確定、本人の配信成功記録を使う復旧、実配信照合のみの再試行を使用する。旧R2の申請・deployを呼ばない。Firebase版の動作は維持。管理画面の大会編集権は認可済み原本で復元する。選手の認証連携・Firestore一時保存は維持している。移行完了までこのブランチのCloudflare版を稼働させない。

- 一括移行dry-runに詳細対戦のFirestore/R2 v1・v2・v3統合を追加。v3一覧外の原本も列挙して回収し、同一ID異内容・参照欠落・不正暗号文は停止。件数・シュート数・各ソースの存在/件数を返す。v2実物の形式とキー、Firestore読取り権限は実環境未確認。移行元を凍結する手順と初回配信処理は未実装。

## Static Assets初回配信（実環境未実行）
- 旧公開Workerの更新を止めるため、初回移行用設定 STATIC_MIGRATION_FREEZE=true を使用する。設定が有効なら旧 /api/preview/ APIを拒否する。移行後も解除しない。旧Firebase版のFirestore投稿、選手編集、旧公開Actions、別Worker/R2直接書き込み、手動Cloudflareデプロイはこの設定では止まらない。運用者が別途停止し、実行中処理の完了を確認すること。並行運用で新旧データを別々に更新することは禁止。
- Workerのコード更新自体が既存静的ファイルを消す可能性があるため、wrangler deployをそのまま実行しない。既存配信版とデータを退避し、静的ファイルを維持するコード更新手順を確認してから移行する。
- スーパー管理者 POST /api/preview/static-migration/dry-run に expected-revision（旧確定番号）を送信。source-digest・expected-active・各ソース件数・総シュート数を取得し、バックアップと比較する。v2の実形式も確認する。
- 同じfreeze済み配信版で POST /api/preview/static-migration/apply に expected-revision、source-digest、expected-active、migration-token（UUID）、confirmation="PUBLISH_VERIFIED_STATIC_MIGRATION" を送る。dry-runと同じ移行元のみ許可。旧公開番号から+1の一覧を作成、DOを初回登録、同じ公開runnerで配信する。配信切替直前にも選手・投稿・R2の基準を再確認する。旧データは削除しない。
- 配信結果不明時は既存 /api/preview/static/reconcile で実配信版照合のみ行う。再POSTや手動切替禁止。配信済みなら /api/preview/static-migration/verify に新revisionを送り、実配信版と全ファイルハッシュを照合する。旧移行元の復元やDOの手動修正は別途運用手順が必要。
- 実環境でのfreeze、初回コード配信、apply、verify、旧R2依存削除は未実施。Worker無料枠CPU/サブリクエスト/メモリ上限は全件移行時に別途測定する。

## 初回DO導入のためのコード更新・静的ファイル退避
- Cloudflare公式のDO migrationsの仕様上、初回DO導入時は `wrangler deploy` が必要。通常のコード更新とは区別する。今回追加の bootstrap-worker-cli は旧R2の確定候補と配信中の全公開JSON・ヘルスチェックを照合し、既存_headersをそのまま別フォルダに退避する。R2 GETとCloudflare version/deployment GETのみ使用し、書き込み・削除はしない。R2の記録版と実配信版の不一致、予約、DO導入済み版、未知のパス、ファイル欠落で停止する。
- Windowsの認証済み端末で環境変数 CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN を設定（Workers読み取り・R2読み取りが必要。トークンはログやGitに出さない）。旧R2確定番号を指定し、Git外の新規フォルダに `node cloudflare-data/bootstrap-worker-cli.mjs prepare C:\\beyrate-bootstrap <旧revision>` を実行。既存フォルダの上書き不可。
- 旧管理画面・旧Firebase投稿/選手編集・旧公開Actions・手動R2更新/Cloudflareデプロイを停止し、実行中の処理がないことを確認。 `node cloudflare-data/bootstrap-worker-cli.mjs check C:\\beyrate-bootstrap <旧revision> LEGACY_WRITES_STOPPED` で、退避ファイルの全内容と最新R2/配信状態を再照合する。チェック後も停止状態を維持。
- まだ実行しないこと: 初回更新の実環境手順は `npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.jsonc --assets C:\\beyrate-bootstrap\\assets --keep-vars --var STATIC_MIGRATION_FREEZE:true --dry-run` で検証し、結果確認後だけ --dry-run を外す。必要な管理用Secret設定・権限を確認してから実行する。旧ヘッダーと全JSONを同梱し、元のリポジトリ内assetsは配信しない。手動チェックとdeployの間に他の更新を行わないこと。
- 更新後は `node cloudflare-data/bootstrap-worker-cli.mjs verify C:\\beyrate-bootstrap <旧revision>` でDO/Assets binding・新バージョン・全旧JSON・ヘッダー・R2の不変を照合する。その後のみ初回Static Assets移行のdry-runへ進む。現段階では実行環境でのWrangler動作・管理用Secret継承は未検証。DO初期化後の通常コード更新は別の排他制御付き経路を実装するまで禁止。

## DO初期化後のコード更新（実環境未検証）
- 通常のWorkerコード更新は新しいコード専用予約 reserve-code を使用し、データ公開と直列化する。公開リビジョン、catalogの元バイト列、全ファイルハッシュ、管理者の確定記録を維持し、配信版IDだけ更新する。既存設定・ヘッダー・Secretを基準版から継承。Assets bindingは明示的に type=assets を使用。
- GET /api/preview/static/code-update/base で基準版を取得、POST /api/preview/static/code-update で単一のESMバンドルのBase64を送る。スーパー管理者のFirebaseトークンに加え、別管理の32バイト乱数のHMAC鍵 STATIC_CODE_UPDATE_KEY で署名が必須。管理用暗号鍵や一般鍵とは別に管理し、初回配信前の設定時にSecretとして投入する。ソースコードはDOに保存しない。署名対象は codeUpdateMessage の固定配列。実行者は信頼済みコードを用意すること（署名鍵保持者はWorker上で任意コードを実行できるため、アカウント管理者相当の権限）。バンドルのBase64上限2MiB。配信後の復旧は既存reconcileを使う。
- 実環境APIの継承・DO binding・コード更新後のヘルス/JSON照合は未検証。通常のwrangler deployや外部の手動切替は禁止。新しいbinding追加・DO schema migrationはこの経路の対象外。ローカル実行CLIは別途追加する。

## 通常コード更新CLI（移行済み専用）
- `static-code-cli.mjs plan <計画JSON> <単一ESMバンドルJS>` で配信版・catalog・バンドルSHA256を固定。計画ファイルは上書きしない。コード・秘密鍵・Firebaseトークンは計画に保存しない。
- `apply <計画JSON> <バンドルJS> PUBLISH_VERIFIED_CODE` で同一バンドル・同一基準のみ署名して送信。環境変数 FIREBASE_WEB_API_KEY、STATIC_CODE_UPDATE_KEY（32バイトBase64）、標準入力の管理者資格情報JSON（login-id/password）を利用。認証情報はCLI引数やログに出さない。コードは依存モジュールを内包した単一ESMバンドル（外部ファイルなし、事前にビルド・テスト済み）が必須。CLIはバンドル生成自体は行わない。
- `receipt <計画JSON>` は当該トークンの確定記録だけ、`reconcile <計画JSON>` は配信再送せず実配信照合、`verify <計画JSON>` は確定記録と現配信版、全静的JSONの照合。後続データ更新でも直近コード更新記録を保持するが、次のコード更新で上書きされる。verifyは後続公開があれば中止。CLIは固定のpreview Worker以外に認証情報や署名を送らない。
- 選手の現状: useWorkspaceControllerのrefreshData/下書き復元/端末復元ではloadCommittedPlayersでFirestore全選手を読む。Firebase players.tsには共有ログインIDのグルーピング・既発行UID照合・accounts更新があり、他管理者のログイン属性を除外するStatic APIへ機械的に切替えると認証紐付けが破損する可能性がある。確定表示マスター取得とログイン発行処理の分離、固定下書きの公開前後の整合性、共有ログインの権限検証を先に設計する。今回選手関連コードは変更しない。

- Cloudflare版の選手マスターの通常読取（refreshData・下書き復元・端末復元）を認可済みStatic Assets APIへ変更。公開リビジョンを照合し、他担当のログイン属性を受理しない。Firebase版の全選手取得・共通ログイン発行は維持。Cloudflare版の選手追加/表示更新は引き続きFirestore対象1件の確定・トークン照合・削除時のトークン解除を使用する。認証発行・共有ログインのCloudflare版実装は未対応。Firestore playersの削除やrules変更は行っていない。

- Cloudflare版の選手新規/表示更新はFirestore playersへの事前確定を廃止。本人の固定済みworkspace-draftsをWorkerでGETし、kind/id/token/commit-started/基準版/全フィールドを検証、現在の暗号化選手原本と保存時比較値を照合した上でStatic Assetsだけに確定する。既存レート・計算属性・所有者・ログイン属性の保護は維持。配信成功後は下書きだけ削除。旧方式の選手確定トークン付き下書きは切替前に解消必須（現行Rulesで削除拒否）。Firebase版・認証用players/accounts・control-users・Rulesは変更しない。既存認証用playersの表示情報は新マスターと同期しなくなるため、ログイン後の表示名取得と初回UID紐付け、共有ログイン管理の分離は残作業。Cloudflare版のログイン発行・認証属性変更は未対応。

- 個人戦績・ログイン後統計の閲覧範囲を共通化し、Cloudflare版は VITE_STATIC_PERSONAL_API_BASE_URL を設定した場合に新GET /api/preview/static/personal-scope?revision=... のみを利用。管理者は暗号化原本から担当大会/共同管理大会を判定、一般利用者は有効accountsと本人UID・is-login-enabled=trueのFirestore players認証紐付けで判定。表示名は確定Static Assetsから取得し、応答はID/名前/許可大会ID/roleのみ。一般ユーザーの新規UID紐付けもFirestoreが基準。旧Firestoreのis-login-enabled欠損レコードは明示trueのクエリ対象外になるため切替前に確認・必要なら補正する。Firestore複合条件のRules/実環境クエリは未検証。新ログイン発行・認証属性同期・Rules移行は残作業。Firebase版の既存経路を維持。

- 認証用選手レコードの投影関数と共有ログイン整合性検査を追加。表示名・匿名設定・レート属性を認証用レコードから除外する準備のみで、Firestoreへの書き込みは未接続。Static Assets初回移行時にログインID/UIDを持つ旧レコードのis-login-enabled欠損・user-idのみの旧形式・ログインIDの大小文字差・複数UID衝突・異なるIDへの同一UID紐付けを検出して停止する。初回設定待ちの空UID・共有内の無効選手は許容する。個人戦績の有効選手は現在のFirestore照会だけを信頼し、静的原本の古い認証フラグによる誤除外をなくす。認証原本の書き込み・accountsとの照合・管理画面の発行接続・Static Assetsから認証属性を除去するスキーマ移行・Rules変更は残作業。本番・実データは未変更。

- 認証設定の独立更新計画・Firestore RESTトランザクションを追加（player-auth-change / player-auth-transaction）。公開済みStatic選手の所有者とFirestore認証原本、編集開始時の認証状態を照合し、任意UID入力・発行済みログインID変更・担当外選手の変更を拒否。新規IDは空UIDで発行、既存共有IDは現在のUIDを対象選手1件だけに設定。accounts代表選手IDを維持し、紐付け済み有効選手が一人でもいれば有効。選手/アカウント更新を同一Firestoreトランザクションに入れ、旧表示項目をマスクで維持。通常管理者は担当外選手を含む共有グループを変更せずスーパー管理者に委ねる（暫定制限）。全選手の認証投影を読取るため移行後の実負荷確認が必要。全認証項目の明示化が前提で欠損・旧公開トークン・accounts不一致は停止。新規Firebase Auth生成・初回設定の再送改善・管理API/UI接続・Rules整備・実Firestore検証は未実施。本番・実データ変更なし。

- 初回パスワード設定をFirestoreトランザクション化。Auth作成後の障害時はUIDを削除せずサインアウトし、同じID/パスワードで再試行する。認証項目だけから共有選手の紐付けを計画し、無効選手も含むUID衝突を拒否、既存有効accountsと代表選手IDを維持、無効accountsを再有効化しない。本人の単一accounts GETを欠損/無効時も許可するRulesソース変更を追加（鍵・他人・一覧・更新権限は従来どおり）。新クライアントより先にRulesをデプロイする必要があるが、本番Rulesは未変更。個人戦績画面では初回設定中の認可読み込みを抑止。対象一覧取得後に追加された選手の自動追跡は行わず再試行/管理者の追加処理に委ねる。未登録IDのAuth作成や確定前の障害で未紐付けAuthが残る場合もUIDを自動削除しないため、運営による孤立アカウントの確認が必要。初回設定の本人確認強化（既存のログインID配布運用以上の招待方式等）は未実装。Worker管理API/UI接続は残作業。本番・実データ未変更。

- 認証専用GET/POST /api/preview/static/players/<id>/auth?revision=... を接続。確定静的原本の選手ID/所有者、現在のFirestore認証原本、基準版、編集開始時の認証状態を照合し、認証変更のみではStatic Assetsを再公開しない。WorkerのSTATIC_PLAYER_AUTH_ENABLED=trueとSTATIC_MIGRATION_FREEZE=trueを必須（既定無効）。旧静的原本に認証属性があるのにFirestore認証原本が欠落した場合は再発行拒否。現行Rulesは管理者の直接書込みを許すためWorkerの検査だけではセキュリティ境界にならない。Rules/認証書込方式、認証専用データ移行、実環境照合が完了するまで有効化しない。管理画面は別途接続。本番・実データ未変更。

- Cloudflare管理画面に認証専用フォームを接続。選手マスターとは別フォームで現在の認証状態を明示取得して保存し、競合時は再取得を要求する。確定済み選手かつ一時保存なし・編集権限ありの場合に限り表示。VITE_STATIC_PLAYER_AUTH_ENABLED=trueが必要（既定無効）。旧静的認証属性によるログイン一覧状態と、未対応のログイン設定/削除ボタンはCloudflare版で非表示。新規選手は公開後にID発行し、初期パスワードは本人設定のみ。Firebase版の既存画面は維持。管理者権限付与画面の認証属性取得と新認証用Rules・データ移行・実環境検証は残作業。本番変更なし。
- 認証専用画面のクライアント/フォームテストを追加。応答の対象・リビジョン・属性不一致、初回取得前の保存不可、発行済みID変更不可、競合後の再取得を検査。選択切替時の認証対象の権限は選択中の確定選手を基準に判定。

- Cloudflare版の管理者権限付与画面は確定選手マスターと現在のFirestore players/accountsをサーバー取得して合成。古い静的UID・有効状態は使用しない。認証情報取得失敗時は候補表示を停止し、再読込可能。管理者一覧もサーバー取得。既存の権限付与トランザクションを維持し、対象選手IDの一致も検証する。旧Firebase版の選手一覧取得は維持。実データ・本番未変更。

- 認証専用モードのRules切替を追加。IAM/管理SDKでのみ作成できるsystem-config/player-auth-modeの存在を基準に旧管理者ブラウザのplayers/accounts書込を停止。専用Firebase AuthユーザーのUIDとplayer-auth-writer=trueクレームを両方要求。専用ユーザーは認証項目のみ作成/更新し、既発行UID/ログインID・所有者の変更、削除、accounts代表ID変更、管理者権限付与、共通鍵アクセスは禁止。本人初回設定は維持し、認証専用モードでは有効な確定後accountsと認証項目のみの原本を必須にする。Rulesソースのみ変更。切替文書・専用ユーザー/クレーム発行・Worker専用トークン取得/接続・実データ整理は未実施。切替文書作成で現在のWorkerの管理者トークン書込みも拒否されるため、接続と移行完了前に作成しない。専用ユーザーはcontrol-usersに登録しない。管理者の読取り権限は現行維持。実環境未変更。

- Worker認証専用APIを専用Firebase Authトークンへ接続。管理者トークンは操作者の認証・管理用原本の復号キー取得にのみ使用し、認証原本のGET/POSTには渡さない。Worker Secret (PLAYER_AUTH_WRITER_API_KEY, PLAYER_AUTH_WRITER_UID, PLAYER_AUTH_WRITER_EMAIL, PLAYER_AUTH_WRITER_PASSWORD) で専用アカウントを指定し、選手とは別ドメイン @beyrate-worker.invalid・32文字以上のパスワードを要求。必要時にGoogle固定認証APIで取得したIDトークンを署名/発行元/プロジェクト/UID/email/専用クレーム/残存期限で検証し、Rulesで専用UIDだけがGET可能なsystem-config/player-auth-modeも照合。失敗時は停止し、トークンやGoogleの生エラーを応答しない。トークンの永続化・キャッシュ・自動再送なし。専用アカウント実発行、Secret設定、切替文書作成、本番Rules適用は未実施。権限付与の競合/取消しと静的所有者の変更に対するトランザクション境界は別途検証が必要。現行管理者の認証原本の直接読取り権限は残る。移行用スクリプトとデータ照合が完了するまで有効化しない。

- 前回edd39c0の全体CIは通常テスト349件成功、Rulesコンパイル失敗（L174 Unexpected function）。正規表現末尾のドル記号と引用符が文字列置換で解釈され、専用認証のRulesブロックが途中欠落していた。ブロックを文字列連結で復元し、Rulesのコンパイルと認可テストを再実行する。初期化失敗時のテスト後処理も修正。本番適用なし。

- 認証専用移行の読取専用CLI player-auth-migration-cli.mjs を追加。確定済みStatic Assetsのバックアップ（data/catalog.json、data/players.json、data/admin/players.json、data/admin/publication-state.json）を、事前の確定配信照合で得たrevision/catalog-digestと管理専用鍵で検証。既存ローカルfirebase-admin環境とサービスアカウントでFirestore players/accountsをreadOnlyトランザクションで取得し、対象UID/メールだけAuth getUsersで照合。表示属性・所有者一致、未知フィールド/公開トークンなし、共有ID/UID/代表選手/有効状態一致が必須。旧静的認証値は正としない。未紐付けAuthは自動変更せず件数のみ報告。2回の取得でsource-digestを比較し、認証専用レコードのtarget-digestを計算。報告は件数と照合値のみ、原本ファイル生成や書き込みモードなし。実行構文: node cloudflare-data/player-auth-migration-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir>。static-dirはdataディレクトリの親。移行前の更新停止と最新確定バックアップが必要。SDKの実環境接続、既存アカウントの実データ検証、バックアップ保全・実適用と適用後照合、切替手順は未実施。確認済みの静的バックアップと実際の現行DO版が一致することは呼出側で検証する。CLI単体はライブ配信を確認しない。本番・実データ未変更。
- ローカル静的バックアップの実ファイルを用いた暗号文・公開選手・計算属性・カタログハッシュ照合テストを追加。CLIの失敗出力は固定メッセージのみ（外部SDKや原本の任意文字列を出力しない）。

- 認証原本の実移行用CLIを読み取り専用CLIから分離して追加。事前dry-runのsource/target-digest、確定カタログdigest、専用UID、独立した32バイトBase64バックアップ鍵、新規保存先、明示確認文字列を必須とする。匿名選手名を含む元データはAES-256-GCMで暗号化して排他的にファイル作成・同期・復号照合する。バックアップ後にAuth再照合、トランザクション内で選手/accounts/モードとdry-run値を再照合して、全playersを認証項目だけで置換し、system-config/player-auth-modeをphase=migration-pendingで同時作成。450人超は停止。accounts/Authは書込対象外。移行後全件/アカウント/Auth照合後も運用再開せず停止。Rulesのmigration-pendingは専用Workerと本人紐付けを禁止（既存の読取は維持）。結果不明時も自動再送・ロールバックなし。専用アカウント実発行、最新配信・Rules配備の確認、旧管理画面停止、バックアップ鍵の別保管、復旧/運用再開CLI、実環境での検証が必要。今回のapply CLIはまだ実行しない。実行者が最新Rules配備と更新停止を確認する必要があり、CLI単独ではライブ配信・Rules配備状態を証明しない。Firebase AuthはFirestoreと同一トランザクションに含められないため外部操作停止と前後照合が必要。バックアップ鍵を同一ファイル/公開場所に置かない。本番・実データ未変更。

- 移行後のverify/activate/rollback用CLIを追加。暗号化バックアップ復号、project/revision/catalog-digest/元データdigest/変換digest/確定静的原本一致、現在のphase=migration-pendingとplayers/accounts/Auth一致が必要。verifyは読取のみ。activateは専用Authユーザー/クレーム/管理者・一般アカウント未登録も確認し、トランザクション内で再照合してphase=activeだけを設定。rollbackは移行直後の完全一致が条件で、元playersを復元し切替文書を同時に削除する。accounts/Authは変更しない。active後や認証値変更後の巻き戻しは禁止（不一致時は手動調査が必要）。RulesとWorkerはphase=active以外を停止として扱う。旧フェーズなし文書も停止扱い。専用モードは本番未作成。CLI構文: node cloudflare-data/player-auth-migration-finish-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <backup-path> <backup-key-file> <verify|activate|rollback> <confirmation>。確認文字列は VERIFY_PENDING_PLAYER_AUTH / ACTIVATE_VERIFIED_PLAYER_AUTH / RESTORE_VERIFIED_LEGACY_PLAYERS。実行前に旧/新管理画面・静的公開・Auth管理操作を停止し、現在配信版とRules適用・Worker Secretを別途確認すること。CLIはライブ配信確認やRules/Secretの実地確認を自動化していない。再開後は認証値が変化し得るため古いdigestでの自動復旧は行わない。実データ未変更。

- 管理用静的選手原本の平文スキーマをv2へ変更（暗号化外装は従来のv1 AES-256-GCMのまま）。表示属性8項目（所有者任意）だけ保存し、login-id/firebase-uid/is-login-enabledは暗号文内部にも保存しない。初回静的移行・選手表示更新/追加の生成は常にv2。旧v1読取りは互換維持し、次回選手原本生成時にv2へ変換。既存PlayerRecord型の互換用に読取り時だけ空login-id/UIDと新規下書き既定trueを付与し、実際の認証状態はFirestore専用API/管理者候補照合を使用。認証値の画面表示にこの既定値を使用しない。初回静的移行のsource-digestは従来通り認証属性を含む全原本、復号後は表示属性のみ照合。匿名名の管理専用暗号化・公開代替名は維持。旧v1の下書きがv2切替をまたぐ場合は基準不一致で再作成が必要。既に配信済みのv1ファイルは今回のコード変更だけでは削除されない。配信前後で原本を照合する必要あり。v2では欠落した既存認証原本と未発行新規選手の区別が静的認証属性からできなくなるため、移行済みIDの欠落検出・認証原本の削除防止と競合制御を追加検証する。実データ未変更。

- 認証原本の登録済みIDを system-config/player-auth-registry に分離（選手管理IDの配列とlast-added-idのみ、氏名/ログインID/UIDは含まない）。移行と同じトランザクションで初期作成、再照合時も全件一致必須、移行中の復旧時は同時削除。新規認証原本は登録一覧と同じトランザクションで作成し、Rulesは新規ID1件の追記と対応する新規原本作成を相互に要求。既存IDの再作成・一覧の削除/短縮・単独追記禁止。認証更新時は全原本と一覧の完全一致を確認し、操作管理者のcontrol-usersを同一トランザクションで取得して取消し・役割変更を検出。専用Workerにcontrol-usersの単件getのみ追加し、一覧取得・書込みは禁止。GETも権限と登録済みIDを確認。登録一覧は4000IDで停止する保守的な上限を設ける。全件照合は選手数に比例し、GETは追加2読取、POSTは追加2読取と新規時の一覧書込みが発生。認証原本作成済みIDの欠落はv2原本でも拒否する。IAMによる両方の削除や配信版切替との競合、本人初回設定との実環境競合、通常管理者の読取権限縮小は別途確認。専用モードの旧試験文書にはregistryが必要だが本番は未切替。実データ未変更。

- 認証専用モードの通常管理者はFirestore players/accountsの管理者としての直接取得権限を停止。担当選手も専用Worker API経由で取得・編集する。スーパー管理者の管理者候補一覧と権限付与、専用Worker、本人のlogin-id一致検索・UID/有効状態による戦績検索・本人account取得は維持。旧Firebase版（切替文書なし）は従来通り。現行Cloudflare版のworkspaceはloadStaticPlayers、個人戦績はstatic personal-scope、管理者候補はスーパー専用loadCurrentAdminPlayersを使用することを確認。匿名名の管理画面での閲覧範囲は変更しない。本人ログインとしての共有ID取得は管理者にも残る。旧Firebaseフロントを認証専用モードで使うことは想定しない。既存キャッシュ/旧v1配信/過去の取得済み情報を遡及消去するものではない。実環境での切替・同時更新検証は未実施。

- 静的公開/コード更新/認証更新の競合対策: 既存のPublicationCoordinatorにkind=authの専用予約を追加。POST認証APIだけが内部ランダムtokenで予約し、予約されたDOカタログをハッシュ照合して選手/所有者を取得。Firestoreトランザクション開始後、commit直前にstart-auth-commitでフェンス確認と6分の保護期限設定（Firestore公式トランザクション上限270秒 https://firebase.google.com/docs/firestore/quotas）。予約の流用・一般下書き解除・二重確定を禁止。成功またはcommit前エラーはrelease-auth、commit応答不明時は自動再送せず期限まで公開/認証更新を停止。期限切れ後は古いフェンス拒否。確定成功時の解放応答喪失でも成功結果は維持、期限で復旧。公開revision/receipt/静的JSONは変更しない。GETや一般閲覧は従来の読み取り経路のまま。既存の公開予約枠を共用するため認証更新中は他の公開/コード更新も待機が必要（通常短時間、応答不明時は最大6分程度、commit前のWorker中断時は既存15分リース）。外部ダッシュボード等の直接デプロイ、IAM直操作はDOで排他できないため運用で禁止。初回パスワード設定はDO経由ではなくFirestoreトランザクション/Rulesで競合管理。実環境の並行試験・負荷計測は未実施。本番未変更。

- 専用Auth発行CLI player-auth-writer-provision-cli.mjs を追加。prepareはローカルのみ、128bit乱数の専用UID/別ドメインメール、256bit乱数パスワード、Firebase Web APIキーをAES-256-GCM暗号化保存（移行バックアップとはAAD用途分離、鍵も別保管推奨）。既存ファイル上書き不可、Git作業ツリー外限定、復号照合後にUIDだけ表示。provisionは同じ暗号化資格情報で明示実行、beyrate-prod限定。既存UID/メール一致・専用クレーム以外なし・未無効化・players/accounts/control-users未紐付け・切替モード一致を確認し、新規Auth作成または既存パスワードによる署名済みトークン確認後に未設定クレームを付与。再実行はUID/パスワードを変更せず、他クレーム上書きや削除なし。verifyはAuth/Firestore読取とサインインのみ、アカウント未発行やクレーム未設定で停止。active時はverifyのみ。prepare構文: node cloudflare-data/player-auth-writer-provision-cli.mjs prepare <api-key-file> <encrypted-credentials> <encryption-key-file> PREPARE_PLAYER_AUTH_WRITER。provision/verify構文: node cloudflare-data/player-auth-writer-provision-cli.mjs <provision|verify> <service-account-json> <firebase-admin-installed-dir> <encrypted-credentials> <encryption-key-file> <PROVISION_PLAYER_AUTH_WRITER|VERIFY_PLAYER_AUTH_WRITER>。パスワード/APIキー/トークン/SDK任意エラーの標準出力なし。ローカル鍵ファイルは32バイト乱数のBase64、OSアクセス権・バックアップ鍵との分離・安全な保存場所は運用者が確保する。Windowsでは0600だけでACLを保証しない。AuthとFirestoreは別サービスのため実行中のIAM操作を停止する。Secret反映は未実装: wrangler secret bulk/put等の直接配信変更を実行しない。既存のDO/実配信版照合・全静的データ維持を含む配信処理で反映する必要あり。実環境での専用Auth発行・Secret更新・デプロイは未実施。

- 専用認証Secretの初回設定専用API/CLIを追加。既存のコード更新署名鍵を利用し別用途のHMAC（基準版/カタログ/一意token/専用資格情報全体）で署名し、スーパー管理者かつ鍵所持者のみ。暗号化資格情報をローカルで復号しTLS固定URLへ送信する。計画JSONには照合値のみ、Secret/トークンは出力・DO保存しない。既存のコード更新と同じreserve-code/配信確定記録を使用し、公開番号・全manifest・コード・既存Secretを維持。4項目だけsecret_textで未配信の版へ追加し、基準版に一つでも既存同名bindingがあれば拒否。Cloudflare公式Workers versions API https://developers.cloudflare.com/api/resources/workers/subresources/beta/subresources/workers/subresources/versions/methods/create/ のSecretText仕様に従う。STATIC_PLAYER_AUTH_ENABLEDは変更しない（有効化は別工程）。署名検証済み専用Authのサインインを確認。CLI: node cloudflare-data/static-writer-secret-cli.mjs plan|apply <plan-json> <encrypted-credentials> <encryption-key-file> [INSTALL_VERIFIED_PLAYER_AUTH_SECRETS]、receipt|verify|reconcile <plan-json>。既存コード更新CLIと同じ標準入力の管理者認証、FIREBASE_WEB_API_KEY、STATIC_CODE_UPDATE_KEYが必要。verifyは実配信版と全静的ファイルを照合するがSecret実行時の値の確認は別途必要。HTTP本文に資格情報を含むため、運用時はリクエスト本文を記録するログ/プロキシ/トレースを無効化し、手元の資格情報と署名鍵を保護する。Secretローテーション・認証機能の有効化は未実装。Cloudflare APIの実環境動作・権限・Secret反映は未検証。外部からの直接配信変更は引き続き禁止。本番未変更。

- 認証機能の初回有効化API/CLIを追加。移行後pendingの専用UID/移行元・変換先SHA256/確定カタログを、稼働中WorkerのSecretによる署名済みサインインで直接照合。pending中は専用Workerの切替文書getのみ許可し、認証原本・一覧読取/書込は禁止したまま（一覧GET 403を実地確認）。署名付き有効化は既存reserve-code/receiptを使用し、4 Secretを継承、STATIC_PLAYER_AUTH_ENABLED=trueの固定plain_textだけ変更。配信切替直前もpendingの照合値を再確認。公開revision/JSON/コードを維持。CLI node cloudflare-data/static-auth-activation-cli.mjs status | plan <plan-json> | apply <plan-json> ENABLE_VERIFIED_PLAYER_AUTH | receipt|verify|reconcile <plan-json>。既存CLIと同じスーパー管理者資格情報の標準入力、FIREBASE_WEB_API_KEYとapply時STATIC_CODE_UPDATE_KEYが必要。verifyは確定記録・全JSON・実配信中フラグ・pendingの照合値を確認。finish CLIのactivateもスーパー管理者資格情報を標準入力で受け取り、実配信中のpending照合に成功しない限りFirestoreをactiveにしない。active後のstatusは専用登録一覧の読取成功を確認（移行時と異なる公開revisionも許可）。切替順: Rules配備→Secret設定→移行dry-run/apply→有効化plan/apply/verify→finish activate→status→フロント切替/総合検証。旧管理画面・公開操作・Auth/IAM操作は全工程停止すること。別サービス間の原子的切替ではなく、実配信照合直後の外部変更を完全に防ぐものではない。フロントのVITE_STATIC_PLAYER_AUTH_ENABLED設定は別途必要。実環境の切替/書込試験は未実施。本番未変更。

- R2依存の段階的分離: static-worker.mjs/static-entry.mjsを通常運用専用入口とし、旧R2公開/旧対戦投稿/再移行dry-run/applyを410で終了。static-migration/verifyは静的全件照合なので維持。旧worker.mjsは初回移行・旧検証専用に残し、新APIは同じstatic-workerへ委譲、認証/CORS/エラーをworker-http.mjsで共通化。静的版生成の必須bindingからTOURNAMENT_R2を外す（旧公開専用createPreviewAssetVersionだけは引き続き必須）。wrangler.static.jsoncはR2 bindingなしのビルド用設定。同じ本番候補名のため直接wrangler deployは禁止（静的原本消失の危険）。実切替は全データ移行・認証切替の完了後、署名付きバージョン更新でR2 bindingの継承を明示的に外して行う。今回の変更では既存バケット/配信済みbindingを削除しない。静的モジュールが旧モジュール内の共通関数を参照する箇所やフロント旧APIは次工程で分離・監査。R2のない環境でのルート遮断と版生成をモック検証する。実環境の切替未実施。

- R2切離し用署名付きAPI/CLIを追加。認証専用モードactive・Worker有効化・旧経路停止・実配信版とDO一致・全静的JSON照合が条件。通常コード更新とは別のHMAC用途で署名し、通常運用用static-entryのバンドルと既知のTOURNAMENT_R2/BATTLE_ANALYSIS_R2の2接続解除を同一未配信版にまとめる。未知のR2 bindingや片方欠落は拒否。新規版を再取得し、R2なし・残りの全binding名・コード/ヘッダー一致を確認してから既存の予約/確定記録で配信し、配信直前に専用Writer認証を再確認。verifyは全JSON/実配信コードSHA256/実配信R2なしを照合。CLI: node cloudflare-data/static-r2-retirement-cli.mjs status | plan <plan-json> <static-entry-bundle> | apply <plan-json> <static-entry-bundle> RETIRE_VERIFIED_R2_BINDINGS | receipt|verify|reconcile <plan-json>。スーパー管理者認証標準入力・FIREBASE_WEB_API_KEY・apply時STATIC_CODE_UPDATE_KEYが必要。運用者がwrangler.static.jsoncで生成した単一JSバンドルを指定する（署名は内容を固定するが、任意バンドルが正しいソースから生成されたことまでは証明しない）。本処理はWorkerの接続解除のみ、バケット/オブジェクト/APIトークンの権限は変更しない。旧Worker版からの直接rollbackやダッシュボード操作は禁止。実環境ではCloudflare versions APIのbinding型・継承・未配信版再取得の動作確認が必要。旧R2は移行元バックアップとして維持。実データ未変更。

- 通常運用Workerの旧R2依存整理: publication-errors（共通エラー型と全体公開権限）、rating-history-validation、battle-analysis-codec、tournament-proposal-validation、tournament-commit-validation、part-additions、notice-updateを旧永続化モジュールから分離。旧公開側のexportを維持し、同じ検証・暗号化・採番処理を共用する。static-entryから相対import/exportを再帰検査するCIテストで旧R2保存/移行モジュールへの依存を拒否。通常運用のHTTP競合応答も409を維持。管理画面controllerのCloudflare分岐はstaticPublicationClient、詳細対戦投稿はstatic/battle-analysis/batchesを使用することを確認。旧cloudflarePreviewPublisherの未使用関数・型および全フロント参照の棚卸しは別途実施する（旧Firebase版は維持）。実バンドルサイズ・実配信検証は未実施。

- フロントの共通通信・公開状態パーサーをcloudflarePublicationProtocol.tsへ分離し、Static Assetsクライアントと認証専用APIは旧cloudflarePreviewPublisher.tsへ依存しない。旧R2クライアントは移行期間中の保存と既存テストにのみ残す。npm run verify:source（build前）で両フロントの通常TS/TSXソースを走査し、旧クライアント名および直接記載された旧APIパスを検出した場合はビルドを停止する。テスト・旧クライアント自身は除外。分割文字列や動的生成URLの完全な解析ではない。env.exampleのStatic Assets配信先コメントとCloudflare管理画面API変数を補完。

- 確定配信版の読み取り専用退避CLI static-backup-cli.mjs を追加。固定プレビューオリジンの基準版/カタログSHA256を取得し、manifest内の全JSON（暗号化済み管理原本を含む）をパスごとにサイズ・ハッシュ照合してGit作業ツリー外の新規フォルダassetsへ保存。ディスクから全件再照合し、Workerの全件verifyと最新基準版が一致した場合だけreport.jsonを生成。暗号鍵・復号済み原本・認証資格情報は保存しない。既存フォルダを上書きしない。途中失敗時のreportなしフォルダは使用禁止。node cloudflare-data/static-backup-cli.mjs <new-backup-directory> （FIREBASE_WEB_API_KEY、スーパー管理者認証標準入力）。認証移行CLIのstatic-dirには完成退避先/assetsを指定。実配信の退避は未実施。

- 初回静的移行用CLI static-migration-cli.mjs を追加。plan <plan-json> <legacy-revision> は停止済み旧経路のdry-runのみで、件数・配信版・source-digest・詳細対戦由来を計画へ固定。apply <plan-json> PUBLISH_VERIFIED_STATIC_MIGRATION は再dry-run一致を必須とし、確定要求1回のみ。応答喪失時は再送禁止。現状の全工程を docs/CLOUDFLARE_CUTOVER_RUNBOOK.md に整理。最初のDO導入は旧配信退避とdry-run結果の個別確認が必要。旧Firebase版と認証原本を共有しているため旧クライアント停止を必須条件とし、詳細対戦旧同期・削除ワークフローも停止対象に明記。実環境切替は未実施。
