# データ変更・副作用の対応表

「画面で編集」「端末に保存」「共有下書きに保存」「公開を確定」は別の状態。計算やプレビューが成功しても自動で公開は確定しない。以下は現行候補の境界で、実配備を調査した記録ではない。

| 操作 | 入口・担当 | 保存先／実際に変わるもの |
| --- | --- | --- |
| 公開ページを見る・再読込 | [公開データ取得](../apps/public-web/src/lib/publicData.ts) | 公開JSONを取得。公開ページの端末キャッシュだけ更新し、配信データは変更しない。 |
| 管理画面の大会・試合・選手の編集 | [管理コントローラー](../apps/workspace-web/src/app/useWorkspaceController.ts) | 画面の編集中データを更新。状態の読み込みが整っていると[下書き自動保存](../apps/workspace-web/src/features/workspace-drafts/useWorkspaceDraftAutosave.ts)が[UID別の端末保存](../apps/workspace-web/src/lib/workspaceStore.ts)に反映する。旧共通キーの引継ぎはその保存層のスーパー管理者向け処理に限定。 |
| 大会・マスターの共有下書き保存／復元 | [大会下書き](../apps/workspace-web/src/features/tournament-drafts/firestoreDrafts.ts)・[作業下書き](../apps/workspace-web/src/features/workspace-drafts/firestoreDrafts.ts) | 本人が扱えるFirestore下書き。保存や復元は確定済み公開JSONを上書きしない。 |
| 端末復元 | [端末復元の準備](../apps/workspace-web/src/app/loadTerminalRestoreSnapshot.ts)・管理コントローラー | 公開版と接続条件を確認して端末の作業状態を再構築。実行する側が管理者を確認する。 |
| 空欄リーグ表・印刷 | [帳票フック](../apps/workspace-web/src/features/tournaments/useBlankLeagueSheets.ts) | 合成した表を画面に置き、印刷操作で一時的にDOMクラスを変更してブラウザの印刷を呼ぶ。大会データは書き込まない。 |
| レート・統計・公開用データの計算 | [端末計算処理](../apps/workspace-web/src/workers/workspaceCalculations.ts) | Workerまたは端末内で入力から結果を作る。Firestore・Worker APIへ書き込まず、保存や公開は呼出元が決める。 |
| 大会・マスターの確定公開 | [大会公開](../apps/workspace-web/src/features/publish/publishWorkspaceTournament.ts)・[マスター公開](../apps/workspace-web/src/features/publish/publishWorkspaceMaster.ts) → [Worker管理ルート](../cloudflare-data/routes/admin-routes.mjs) | 認可、下書きトークン、公開リビジョンを照合してStatic Assetsを確定。Durable Objectsは排他と状態を管理。処理完了後に対応する下書きを確認する。 |
| 公開結果が分からないとき | [公開復旧](../apps/workspace-web/src/features/publish/recoverTournamentPublication.ts) | 確定済み版と下書きを照合。応答がなかったことだけを理由に確定を再送しない。 |
| 旧Hosting または運用者専用操作 | [接続モード](../apps/workspace-web/src/lib/workspaceConnection.ts)・[Worker運用ルート](../cloudflare-data/routes/operations-routes.mjs) | 明示された接続・環境でのみ実行。現行の通常操作に混ぜない。コード反映や切替は別の承認済み手順。 |

レビューでは、処理が画面だけ／ローカルだけ／共有先を変更するのかを最初に確認する。共有データの更新箇所には、許可エラー、失敗後の再実行の扱いと合成テストを添える。配備と実データの復旧は[運用手順](WORKER_RECOVERY.md)を参照。
