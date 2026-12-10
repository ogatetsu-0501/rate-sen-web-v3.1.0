# 本番運用ブランチの整理・読み取り専用照合（#26 / No.137）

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
