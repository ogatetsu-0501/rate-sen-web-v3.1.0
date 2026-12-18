# 本番運用ブランチの整理・読み取り専用照合（#26 / No.137）

## 最新の読み取り結果（2026-12-17 JST）

| 対象 | 確認済み | 残る確認 |
| --- | --- | --- |
| 公開・管理 Pages Production | 両方とも `feat/cloudflare-data-worker-preview` の `42d9bad` を配信。両プロジェクトで同ブランチの自動配備が有効。両方の直前成功 Production は `fbd67c0`。 | 実行前には両プロジェクトの履歴から配備の組を再確認する。 |
| GitHub | default は `main`。Pages本番ブランチだけに[保護ルール](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/settings/rules/29766020)が有効。直接push・強制push・削除を禁止。PR必須、必須チェックはGitHub Actionsの `validate` と `quality-audit`、迂回設定なし。レビュー承認は必須ではない。 | Draft #38 は #37 向け。本番反映に使うPRと、そのSHAの必須チェックを別途確認する。 |
| 画面とWorkerの互換性 | 旧画面 `fbd67c0` と候補Worker `826b4aa` の組で、公開の個人情報・管理の公開状態を合成データで読み取れた。異なる公開版の個人情報は拒否された。回帰テストは Draft #38 に収録。 | 稼働版Workerとその配備バンドルのソース照合、旧画面と稼働版の互換性、本番バックアップの有効性は未確認。候補での成功を代用しない。 |

### 障害時に画面だけ戻す手順（未実行）

1. 公開・管理それぞれの Pages の **Production** 履歴で、現在の配備と同じコミットを使う直前成功の組を確認する。Preview を戻し先にしない。表のSHAは確認時点の記録であり、実行時に使う配備の固定指定ではない。
2. 進行中の配備や管理操作がないことを確認し、実際に切り戻す承認を得る。承認後は両画面を同じコミットへ戻す。片方しか完了しなければ、管理操作を再開せず状況を照合する。
3. ダッシュボードで両画面の配備IDとコミットを確認し、公開トップ・順位表、管理の読み取り、配布済みQRの転送を確認する。Worker、公開JSON、大会データ、レートはこの手順では戻さない。
4. Pagesの切り戻しはGitの参照を変えない。本番ブランチからの次回配備で原因が再発しないよう、修正または取り消しを保護ルールのあるPRで行う。直接pushで回避しない。

`fbd67c0` は公開直後の版ずれを待つ修正が入る前の版なので、通常の反映先ではなく緊急時の候補とする。配布済みQRの旧Firebase URLと現行サイトへの転送は維持する。この記録は切り戻し・再配備・設定変更・旧経路の停止を許可するものではない。以下は日付時点の履歴で、古いSHAや計画を現行の確認に流用しない。

## GitHub上の確認結果（2026-12-07）

default branchはmain。27ブランチを確認し、mainとCloudflare運用候補は祖先関係（Cloudflare側328コミット先・遅れ0）。確認時点で一覧のprotected表示はfalse。実際のRuleset・配備先の自動連携は未確認。GitHubのdeployments APIは利用できないため、配備状態はCloudflare/Firebase側で確認する。

| ブランチ | 確認時点のSHA | 用途 |
| --- | --- | --- |
| main | 87e975c0cd6792d803047ca487c1caa8459b1a7f | 旧Firebase構成・現default。変更しない |
| feat/cloudflare-data-worker-preview | 355f98365539591875689df7bc117b64f4b8ad3d | 現行運用ソース候補・監査起点 |
| refactor/product-quality | 10e114f2a2cfcf0b60247e27316906d48c0c6943 | Phase 1候補・PR #34 |
| refactor/product-quality-phase-2 | ac263964dea5e1a16a7da5739f3028004eaf3cdc | Phase 2候補・PR #35 |
| その他23ブランチ | 各履歴 | 既存feature/fix等。削除・改変しない |

既存の運用候補は固定SHAで記録し、余分な複製ブランチは作らない。現default変更、旧ブランチ削除、保護設定変更、PRマージは実配信と自動配備設定を確認してから別途承認する。

## GitHub上の再照合（2026-12-11 JST）

| 確認した参照 | 2026-12-11 時点 | 分かること |
| --- | --- | --- |
| `main` → Cloudflare運用候補 | `87e975c` → `355f983`（328先行・0遅れ） | 運用候補は依然として `main` の子孫。現在の本番配信元とは未照合。 |
| Cloudflare運用候補 → [Draft #38](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/pull/38) | `355f983` → `2346c89`（323先行・0遅れ） | 監査起点を含む改善候補。 |
| [Draft #37](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/pull/37) の先端と Draft #38 | `6687130` と `2346c89`（#38側が270先行・1遅れ、共通祖先 `3d7f2a8`） | #38の向き先は#37のブランチで、`main` への直接PRではない。#37だけにある1件はテスト7ファイルの配置整理。統合後の組み合わせで改めてCIを確認する。 |

#38のこのSHAで4つの検証ワークフローと公開・管理の両Pagesプレビューチェックが成功した。プレビューが成功しても、本番Pagesの配信コミット、Workerの実配信版、各サービスの自動配備条件が同じとは判断しない。GitHubの配備履歴・適用Rulesetはこの読み取り確認では取得できず、未確認扱いとする。

| 次に照合する場所 | 変更せずに確認する証拠 |
| --- | --- |
| Cloudflare Pages（公開・管理それぞれ） | Productionの直近成功配備、指定ブランチ、表示されるコミット。Previewと区別し、手動配備でSHAがない場合は不明と記録する。 |
| Cloudflare Workerと管理者の手元 | アクティブ版と対応する計画・再現ビルドが一致するか、配備の書き込みなしで照合する。退避の存在と復旧手順は別に確認する。 |
| GitHubのリポジトリ設定と配備先 | 統合先のRuleset・必須CI・配備トリガー。PRのチェック成功とは区別する。旧方式の判断は[撤去前チェック](LEGACY_CODE_RETIREMENT.md#候補コードで止まる経路と撤去前に残る確認no01020398)も参照。 |

本番コミットが判明するまで、統合先を `main` と決め打ちしない。ここでは読み取り結果のみを記録し、正式マージ・配備・ブランチ設定変更の前に別途承認する。

## マージと旧処理停止は別々に判定する（2026-12-11 JST）

読み取った実参照は #37 `6687130`、#38 `2e4c252`。共通祖先 `3d7f2a8` から #38 側が271先行、#37側に1件あり、#38は`main`への直接PRではない。`355f983` → `2e4c252` は324先行・0遅れ。CI 4本とCloudflare Pagesプレビュー2件の成功はこの版の検証結果だけを示す。統合候補のCIや本番配信の証拠として流用しない。

`main`（`87e975c`）、Cloudflare運用候補（`355f983`）、#38（`2e4c252`）の3参照で、詳細対戦の公開・削除ワークフローのファイルはそれぞれ同一だった。これはソース上の定義であり、定期同期の有効設定や実行中の対象を示さない。

| 対象 | ソースから分かること | 承認前に確認すること |
| --- | --- | --- |
| 公開・管理PagesとWorkerの切替（No.137 / No.04） | 品質CI 4本は検証。Pagesのプレビュー成功は本番の配信元を示さない。 | 公開・管理各PagesのProductionブランチ・配信コミット、Workerのアクティブ版と再現結果を別々に照合する。自動配備の設定を照合するまで統合先を決めない。 |
| 旧公開の停止（No.01 / No.02） | 旧Hostingと旧大会R2公開は、詳細対戦R2同期とは別経路。 | 旧公開の利用有無・既存の復旧依存を経路別に確認。次の詳細対戦の同期が止まっていても、旧大会R2が撤去できる根拠にはしない。 |
| 詳細対戦のR2同期（旧 `publish-battle-analysis.yml`） | 定期または手動起動。定期ジョブは公開フラグが有効なときだけ実行し、変更があるときだけR2へ書き込む。手動起動は別条件。 | フラグの値ではなく有効／無効、対象の環境区分、直近の実行結果を読み取りで別々に記録。定期ジョブが無効でも手動実行可能かを別に扱う。定義を試しに実行しない。 |
| 照合済み詳細対戦のFirestore削除（旧 `cleanup-battle-analysis.yml`） | 手動専用で所定の確認と照合用SHAが必要。同期確認とは独立した削除処理。 | 試しに実行しない。同じ元データの退避・復元を照合し、削除が別途承認されない限り原本を残す。 |
| 移行用API（No.03 / No.98） | 停止候補と、配備・バックアップの照合に必要なverifyは別。 | 稼働Worker版と切替状態を照合し、verifyを保全する。候補のテスト成功だけでは停止・撤去済みにしない。 |

判定の順は **本番の配信元と復旧証拠 → 統合先とCI → 切替判断 → 旧経路の停止判断**。証拠が取れない行は「未確認」と残す。GitHubのDeployments、Environments、Actionsの有効状態一覧は今回の読み取り経路から取得できなかったため、未設定・停止とは判断しない。記録には設定の区分や確認結果だけを残し、認証情報・実データ・内部設定値は添付しない。

> 上の表は当時の記録です。2026-12-18 JSTに、現行と同じ内容であることを照合して旧詳細対戦Worker・旧R2・Firestore旧投稿を撤去しました。旧同期・削除のジョブは再作成・再実行しません。QR転送・現行Worker・認証・復号鍵・下書きは対象外です。

## 配備と検証の境界（2026-12-12 JST）

確認対象はDraft #38の `d1d48087f137c7e285785775c3da311112e82a51`。リポジトリのdefaultは `main`（`87e975c`）、Cloudflare運用候補 `355f983` はそこから328先行・0遅れ。Draft #38は運用候補から351先行・0遅れ。PRの向き先は #37 のブランチで、ブランチの**実参照** `6687130` に対して #38 は298先行・1遅れ（共通祖先 `3d7f2a8`）。確認時の #38 APIの `base.sha` は共通祖先を指しており、`base.sha` のみで #37 の現在の先端や統合結果を判定しない。

| 証拠 | 確認した内容 | 証明しないこと |
| --- | --- | --- |
| GitHubの品質ワークフロー | 検証した版では4本がPRを対象とする。Validateは `main` pushにも反応する。他は `main` pushの定義なし。Browser smokeとPrint smokeの定義は確認時の #38 のみに存在し、#37・運用候補・mainのツリーにはない。 | ブランチ統合後のCIの成功、必須チェック、Cloudflare側の配備を保証しない。 |
| #38の同一SHAのチェック | 4本の品質CIとCloudflare Pagesの公開・管理チェックが成功した。 | そのSHAがProductionに配信されたことや、Previewの接続先・認証状態を証明しない。 |
| Workerと旧Hostingの設定 | 静的Worker定義は運用候補・#37・#38で同一。データWorker定義は運用候補と #38 で同じblobではない。旧Firebase定義と詳細対戦の同期／削除ワークフローは4参照で同一。 | 稼働中のWorker版・配備値、旧経路の停止、R2定期ジョブの有効化を証明しない。 |

Cloudflareの配備詳細はサインイン画面まで確認した。この確認では各Productionのブランチ・直近の成功コミット、稼働Worker版、およびPreviewとProductionの設定区分は取得できていない。最初に公開・管理PagesそれぞれのProductionブランチと直近成功コミット、Workerの現在の版と元コミット（表示される場合のみ）を記録する。続いて設定を [Preview／Productionの表](CLOUDFLARE_CUTOVER_RUNBOOK.md) で照合する。認証情報や実際の設定値は共有しない。3項目（No.137 / No.04 / No.139）の完了扱いにはせず、本番へのマージ・配備・設定変更は行わない。

### Pages の環境別照合票（No.139・部分確認）

各配備の詳細を読み取り専用で開き、想定した環境と照合する。セルには「一致／不一致／未確認」のみを記録し、識別子・設定値・認証情報は転記しない。

| サイト | 配備区分 | ブランチ・直近成功コミット | データ・API接続先 | 認証設定・画面モード | Workerの許可オリジン |
|---|---|---|---|---|---|
| 公開 | Preview | 未確認 | 未確認 | 未確認 | 未確認 |
| 公開 | Production | 未確認 | 未確認 | 未確認 | 未確認 |
| 管理 | Preview | 未確認 | 未確認 | 未確認 | 未確認 |
| 管理 | Production | 未確認 | 未確認 | 未確認 | 未確認 |

Preview は本番の公式データ・管理用資格情報を流用していないことも確認する。管理画面の閲覧専用判定は配備区分ではなく上記の手順書に従う。ビルド成功だけでは各欄を「一致」にしない。不一致でも書込み試験は行わず、設定変更・再配備は別途承認を得る。

## 最後に確認済みの配信記録

2026-12-04の管理者の実行記録では、レート移行専用APIの整理後にrevision 4、43ファイルの照合成功。deploymentId 4dee5a59-2b23-4485-82d9-9fe68c48d884、versionId 2ca8313a-5e33-4eb2-8206-7afbfb7d40cb、catalog-digest c48ad5fac9f508f0ef6f09f25caae4b0408fa9c9e14986d9441b0323d7c0c377。これは過去の証拠であり、現在の配信版やGit SHAとの一致を保証しない。最後の計画JSON・実際のバンドルと照合が必要。

## 管理者端末での確認（すべて読み取り専用またはローカル生成）

既存の作業ツリー・未コミット変更を上書きせず、別の新規worktreeを使う。例ではリポジトリ外の出力先を指定。以前のGet-MigrationCredentials、FIREBASE_WEB_API_KEY、Cloudflare読み取り権限を利用する。鍵やパスワードをログ・Gitへ保存しない。

1. 元の作業ツリーで `git status --short`、`git rev-parse HEAD`、`git branch --show-current` を確認。未コミット変更は捨てない。
2. `git fetch origin` 後、次の固定SHAから新規worktreeを作る。既存の作業ツリーの切替は行わない。
3. 最終applyに実際に使った計画JSONを選び、既存のverifyを実行する。新規plan/apply/reconcileは実行しない。
4. 全静的JSONを新規バックアップ先へ退避し、cutover-preflightを実行する。
5. 固定SHAからWranglerのdry-runでコードバンドルを再生成（必要な依存がない場合は隔離作業ツリー内でnpm ciを先に実行）。最終計画と再生成コードのSHA-256を照合する。バイト単位で再現できない場合は原因を確認し、配信コードとGitを一致と断定しない。
6. Phase 1候補の scripts/verify-production-baseline.mjs で全記録を比較する。このスクリプトはネットワーク通信・配備・データ更新をしない。

PowerShell例（パスは実際の端末に合わせる。最終計画の変数が残っていない場合は正しいファイルを指定する）:

```powershell
Set-Location "C:\beyrate-rating-migration\migration-source"
git status --short
git rev-parse HEAD
git branch --show-current
git fetch origin

$source = "C:\beyrate-quality-baseline-source"
git worktree add --detach $source 355f98365539591875689df7bc117b64f4b8ad3d

$evidence = Join-Path "C:\beyrate-backup" ("quality-baseline-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $evidence -ErrorAction Stop | Out-Null
$plan = $ratingCleanupPlanPath
if (!$plan -or !(Test-Path -LiteralPath $plan -PathType Leaf)) {
    throw "最後にapplyした計画JSONを確認してください。"
}

Get-MigrationCredentials | node cloudflare-data/static-code-cli.mjs verify $plan | Tee-Object -FilePath (Join-Path $evidence "verify.json")
if ($LASTEXITCODE -ne 0) { throw "配信照合失敗" }

Get-MigrationCredentials | node cloudflare-data/static-backup-cli.mjs (Join-Path $evidence "backup")
if ($LASTEXITCODE -ne 0) { throw "静的JSON退避失敗" }

node cloudflare-data/cutover-preflight-cli.mjs | Tee-Object -FilePath (Join-Path $evidence "preflight.json")
if ($LASTEXITCODE -ne 0) { throw "事前点検失敗" }

Push-Location $source
try {
    npx wrangler@4.168.0 deploy --config cloudflare-data/wrangler.static.jsonc --dry-run --outdir (Join-Path $evidence "worker")
    if ($LASTEXITCODE -ne 0) { throw "dry-run失敗" }
} finally {
    Pop-Location
}
```

Phase 1候補を別のworktreeに取得し、そのルートで実行:

```powershell
node scripts/verify-production-baseline.mjs $source $plan (Join-Path $evidence "worker\static-entry.js") (Join-Path $evidence "verify.json") (Join-Path $evidence "backup\report.json") (Join-Path $evidence "preflight.json")
```

確認結果はstatus、source-commit、code-digest、revision、catalog-digest、file-count、active、blockersのみ共有可能。バックアップや計画原本は端末外へ送らない。配信が既に更新済みの場合は旧計画verifyが停止するため、最新の実配信に対応する計画・Gitソースを特定してから照合する。スクリプトの固定監査SHAを勝手に変更して成功扱いにしない。

## 残る運用判断

この検査はWorkerの再現ビルド・公開版・退避の照合を対象とし、公開Web/管理WebのPages配備コミットや旧Firebase停止状況を自動証明しない。Cloudflare Pagesの配備履歴と両サイトの配信元、GitHub自動配備設定、旧Firebase書込み停止を別途確認する。最後に運用ブランチの統合先を決める。現時点でmain変更、運用ブランチ改名、保護設定変更、デプロイは行わない。

## GitHub上の統合前照合（2026-12-15 JST、読み取りのみ）

Draft #38の `52e2671bd9d848101f79c7aba290330174c5c128` と運用候補PR #37の実参照 `6687130a8a394fba1f0351d4ca1fd62f615ca994` を、共通祖先 `3d7f2a88c572e464c7f7281e044dcabe1758d079` からパス・モード・blob SHAで比較した。

運用候補側だけの1コミットはテスト7ファイルの移動・参照修正。運用候補側で変わった14パス（旧7パスの削除と新7パス）について、Draft側にも旧パスがなく、新パスのモードとblobがすべて同じだった。この比較範囲では、運用候補側から追加で持ち込むファイル内容はない。マージ・ブランチ変更は実行していない。将来headが更新されたら同じ3参照で照合し直す。

GitHubでは本番の配備コミットと適用Rulesetの取得経路を確認できていないため、未確認を維持する。次に確認するのは、Cloudflareの公開・管理Pagesの直近の本番配備コミットと、Workerの稼働中の版の読み取りだけ。Previewと取り違えない。秘密情報、設定値、実データは写さない。この照合は本番への書込み、配備、マージ、旧経路の停止または削除を許可・証明するものではない。

## 統合ブランチ反映後の本番候補の絞り込み

2026-12-18時点の比較では、本番ブランチ `42d9bad` に対して、PR #38マージ後の統合 `2fe2039` は81コミット・201ファイルの差分がある。統合ブランチ全体を今回の旧方式整理として扱わず、次の配備に必要な変更・依存・検査を選ぶ。Pagesの本番反映とData Workerの署名付き更新は別作業。配布済みQRの転送と現行の復旧経路は維持する。
