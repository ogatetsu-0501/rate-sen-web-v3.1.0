# 旧方式・移行処理の整理（Issue #27）

## 判定の前提

Phase 1の品質改善ブランチから分岐した候補。稼働中のシステムや本番設定は変更しない。実配信版・端末の変更・公開データの退避は未照合のため、復旧・データ保全に関係する実装や公開APIを一律に削除しない。

## 依存を確認した対象

| 対象 | 現状 | 方針 |
| --- | --- | --- |
| workspaceのcloudflarePreviewPublisher.ts | 旧R2専用クライアント。既存のソース境界チェックで通常画面からの参照を禁止している。専用テストが存在する | src外のlegacyへ隔離。テストを保持し、通常画面からの参照禁止を維持 |
| cloudflarePublicationProtocol.ts | 新しいstaticPublicationClientが利用する共通通信検証 | 維持 |
| hostingPublisher.ts | useWorkspaceControllerから呼ばれる旧Hosting公開経路 | 未使用と断定しない。旧画面の運用終了と接続設定を確認してから整理 |
| useWorkspaceController.ts / WorkspaceShell.tsx | hasPreview有無による旧方式と現行方式の分岐 | 通常運用がStatic Assetsに固定されたことを確認後、旧経路の撤去へ進む |
| features/parallel-preview | 認証移行前の読取専用モード。誤設定時に編集を開始させない役割も持つ | フェイルクローズ要件を確認してから整理 |
| cloudflare-data/entry.mjs / worker.mjs / R2公開群 | 旧R2の入口。通常運用のstatic-entry.mjsからの参照を禁止するテストが存在する | 依存・運用CLI・復旧経路を確認して隔離候補とする |
| /api/preview/static-migration/verify | static-code-cli、static-backup-cli等の全静的JSON照合に使う | **維持必須**。名前が移行用でも撤去しない |
| official-bootstrap / official-resync / auth-activation / r2-retirement | 準備・移行・保守のAPIが現行static-workerに残る | 状態・復旧・CLI依存を個別確認して撤去/維持を判定 |
| static-code-cli / static-backup-cli / writer-secret-update | 現行のコード更新・全データ退避・認証Writer更新 | 維持 |
| Firebase Auth / Firestore下書き / 認証原本 | 現行システムの依存 | 維持 |

## 初回の変更

- 旧R2クライアントを `apps/workspace-web/legacy/cloudflarePreviewPublisher.ts` に移動。
- 対応テストも `legacy/test/` に移動。通常のVitest・型チェック対象に残す。
- `verify-source-boundaries.mjs` から旧クライアントの例外扱いを削除し、旧APIの再接続禁止を維持。
- dependency-cruiserに通常画面からlegacyへの禁止規則を追加。
- API名、型、公開処理、既存の動作、データ形式は変更しない。

実配信・旧経路の停止状況を確認する前に、Hosting公開経路・本番Workerルート・認証・復旧手順は削除しない。旧移行スクリプトは通常運用依存の確認後に別途隔離する。

## 静的解析で確定した不要コードの整理

Phase 1のCIで検出された未使用importを6ファイルのうち該当5ファイルから除去。GuestLeagueSheetの未使用propsは分割代入からのみ除去し、呼び出し側との型互換性は維持。大会作成用の内部関数updateCreateFormatは、既に人数と形式からリーグ数を自動決定しており、未使用だったリーグ数引数を削除して3呼び出し箇所を合わせた。編集用関数のリーグ数引数は使用中のため維持する。公開済みJSONはPrettier対象から除外。validatePlayerの外部公開引数と、Knipが検出したexportは使用箇所を確認してから別途整理する。
