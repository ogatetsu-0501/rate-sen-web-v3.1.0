# 未使用コードの確認（Phase 2 No.07）

対象はDraft #38 の `9849d31`。追跡ファイルをGitHub treeと照合し、Knipのファイル・export・型の検査、TypeScriptの未使用検査、シンボルとモジュール入口の参照調査を組み合わせた。名前が一致するだけでは使用とみなさず、逆に、JSからの参照がないだけでは設定で読み込まれる入口や外部の保守CLIを不要とみなさない。

前回の5件のモジュール内部化に続き、残り61候補のうち15件を、宣言／実装の対応を保って削除または内部化した。これ以外にも候補の再公開だけに使っていた型2件を、型を使うモジュールの内部に限定した。未使用の `ControlUserRecord` は定義と再公開を除いた。レート計算・順位決定・匿名表示・旧移行の処理や値は変更しない。

維持した46候補は未使用検査から隠していない。旧経路・CLIの一部はリポジトリ内の呼び出しがなくても、保守および復旧の互換入口として維持する。配信中の版を照合してから判断する旧方式の撤去（No.01/02/03/98）、配備、外部の利用確認はこの監査の外。型宣言は対応するJSの公開契約や構造上の型を保つ。

| 判断 | 監査候補数 |
| --- | ---: |
| 削除・内部化 | 15 |
| 維持: 旧経路・復旧の互換 | 16 |
| 維持: 設定から呼ばれる実行入口 | 2 |
| 維持: CLI・移行の既存入口／互換 | 11 |
| 維持: 共有 .mjs の型宣言と契約 | 17 |

## 監査した候補（ファイル別）

### 削除・内部化

- `cloudflare-data/auth/player-auth-writer-provision.mjs`: `WRITER_PROJECT`
- `cloudflare-data/migration/initial-migration-source.mjs`: `SOURCE_URL`
- `packages/shared/src/initial-rating-state.d.mts`: `INITIAL_DEVIATION`, `INITIAL_VOLATILITY`
- `packages/shared/src/initial-rating-state.mjs`: `INITIAL_DEVIATION`, `INITIAL_VOLATILITY`
- `packages/shared/src/public-player-name.d.mts`: `ANONYMOUS_DISPLAY_PREFIX`
- `packages/shared/src/public-player-name.mjs`: `ANONYMOUS_DISPLAY_PREFIX`
- `packages/shared/src/types.ts`: `ControlUserRecord`, `RatingReplayCheckpoint`, `PublicMatchEntry`
- `packages/shared/src/types/identity.ts`: `ControlUserRecord`
- `packages/tournament-core/src/glicko2.ts`: `GlickoUpdate`
- `packages/tournament-core/src/rating.ts`: `TournamentRatingPeriodResult`
- `packages/tournament-core/src/standings.ts`: `GroupStanding`

### 旧経路・復旧の互換

- `apps/workspace-web/legacy/cloudflarePreviewPublisher.ts`: `loadCloudflarePreviewRatingHistory`, `submitScopedTournament`, `loadScopedTournamentCalculation`
- `cloudflare-data/legacy/battle-analysis-storage.mjs`: `encryptAnalysisBatch`, `decodeAnalysisBatch`, `decryptAnalysisPayload`
- `cloudflare-data/legacy/rating-history.mjs`: `validStates`, `ratingHistoryEventKeys`
- `cloudflare-data/legacy/scoped-notice-publication.mjs`: `updateNoticeDocument`
- `cloudflare-data/legacy/scoped-parts-publication.mjs`: `appendParts`
- `cloudflare-data/legacy/scoped-publication.mjs`: `mergeProposal`, `calculationRange`
- `cloudflare-data/legacy/scoped-tournament-publication.mjs`: `selectStates`, `readRatingUpdates`, `assertBrowserCommit`, `readBrowserStatisticsInputs`

### 設定から呼ばれる実行入口

- `cloudflare-data/entry.mjs`: `default`, `PublicationCoordinator`

### CLI・移行の既存入口／互換

- `cloudflare-data/migration/official-static-migration-command.mjs`: `buildOfficialAssets`
- `cloudflare-data/migration/player-auth-migration-command.mjs`: `snapshotRows`
- `cloudflare-data/migration/static-r2-retirement-command.mjs`: `readR2RetirementStatus`
- `cloudflare-data/official-resync-cli.mjs`: `loadResyncDirectory`, `reconcileOfficialResync`
- `cloudflare-data/official-static-migration-cli.mjs`: `buildOfficialAssets`
- `cloudflare-data/player-auth-migration-apply-cli.mjs`: `assertMigrationWriter`
- `cloudflare-data/player-auth-migration-cli.mjs`: `snapshotRows`, `readMigrationSource`
- `cloudflare-data/static-auth-activation-cli.mjs`: `inspectLiveAuthActivation`
- `cloudflare-data/static-r2-retirement-cli.mjs`: `readR2RetirementStatus`

### 共有 .mjs の型宣言と契約

- `packages/shared/src/asset-manifest.d.mts`: `buildAssetManifest`, `AssetManifestResult`
- `packages/shared/src/initial-rating-state.d.mts`: `INITIAL_RATING`, `createInitialRatingState`
- `packages/shared/src/public-player-name.d.mts`: `publicPlayerName`
- `packages/shared/src/rating-event-order.d.mts`: `ratingTournamentEventOrder`, `ratingResetEventOrder`, `compareRatingEvents`
- `packages/shared/src/static-publication-paths.d.mts`: `STATIC_PUBLICATION_ROOT`, `STATIC_PUBLICATION_PATHS`
- `packages/shared/src/statistics-input.d.mts`: `STATISTICS_REGISTERED_BEY_COUNT`, `collectTournamentStatisticsInput`
- `packages/shared/src/tournament-asset.d.mts`: `buildTournamentAsset`, `buildStaticTournamentAsset`, `buildTournamentIndexEntry`, `TournamentAssetInput`, `TournamentAssetResult`

関連: [旧方式の撤去と運用照合](LEGACY_CODE_RETIREMENT.md)。
