# 認証後の管理画面におけるデータ取得（No.127）

対象は Cloudflare 版の管理画面。以下の相対パスは `apps/workspace-web/src/` 起点。実装上の呼出箇所、既存テストが明示的に検査する回数、配信時の通信数を区別する。別のテストの回数は足し合わせない。実ログイン、実 SDK の再試行、課金対象の読取数、配信時の HTTP 件数は測っていない。

## 起動・再読込と画面切替

- `app/useWorkspaceRefreshLifecycle.ts` の起動時 effect の依存は refreshGate であり、タブ名ではない。`app/prepareWorkspaceRefresh.ts` は端末下書きとサーバーの現行下書きを並行確認し、必要な復旧後に確定版を読む。`app/loadWorkspaceRefreshSnapshot.ts` は通常の確定版では履歴と選手を並行取得し、一覧・レートの両方が未作成の場合はこの組を呼ばない。パーツ読取後の版照合は、異なる版を混ぜないための再確認であり、最初の状態取得と統合しない。
- `app/test/useWorkspaceControllerRefresh.test.tsx` の競合ケースでは最初の下書き待ちの時点で現行下書き取得1回、スナップショット取得0回。後発の再読込を含めてスナップショット取得1回、古い下書き適用0回。これはサービスのモックであり、開始済み通信の取消しを示さない。
- `app/WorkspaceScreens.tsx` の画面別コードの遅延読込はデータ取得と別。選手・パーツは渡されたデータから編集状態を作る。タブだけの変更は上記の全体再読込の契機ではないが、全タブ往復で HTTP 追加0件と測定したものではない。
- 例外は `features/admin-users/StaticAdminUsersView.tsx`。マウント、利用者・名簿参照の変更、明示再試行で候補の認証原本を再取得し、成功時に `AdminUsersView.tsx` が管理者一覧を取得する。古い候補を戻さないための読取と一覧取得は目的が違う。同内容でも名簿オブジェクトの参照が変わる場合や配信時の反復回数は未計測。古い結果の破棄を通信削減に数えない。

## 下書きの一覧・復元・保存

- `features/workspace-drafts/firestoreDrafts.ts` では現行下書きの取得1呼出につき getDocFromServer の呼出箇所が1つ。マスターの一覧と個別取得はそれぞれ現行1件を読んで照合する。別端末更新の可能性があるため、一覧取得結果を個別取得に無条件で流用しない。
- `features/tournament-drafts/test/TournamentDraftPicker.test.tsx` は一覧失敗後に手動再読込して一覧関数計2回。`test/tournamentDraftRoundTrip.test.ts`（同機能内）は通常の保存・復元でストレージの書込1回、読取1回、再計算1回。再計算失敗後の再試行では書込1回、読取2回、再計算2回。再試行は自動重複ではない。
- `features/workspace-drafts/test/masterDraftSave.test.ts` はトランザクションを合成し、同内容の通常保存で set 0回、現行トークンによる同内容の公開予約で set 1回。後者はロック作成が必要。書込0回は transaction.get 0回を意味しない。

## 公開準備・再確認

- `features/publish/publishWorkspaceTournament.ts` は未確定なら公開準備前に停止。通常は現行下書き、公開状態、確定版の順に照合し、下書き保護後に計算・確定へ進む。確定開始済みの固定申請は復旧へ分岐。`features/publish/test/publishWorkspaceTournament.test.ts` は新版検出時の下書き保存1回と確定なしを検証。
- `features/publish/test/staticPublicationClient.test.ts` は計算と確定を個別に呼ぶ合成ケースで fetch 先が tournament-calculation と tournament-commit の順に各1回。事前の照合や後処理を含む公開全体が2通信という意味ではない。
- `features/publish/test/publishWorkspaceMaster.test.ts` は別端末更新時にトークン取得・保存なし。公開基準の進行時は refreshData 1回、予約・公開とも0回。利用者の再確認を必要とする更新であり、削減のために省かない。

## 初回読込と名簿切替の合成確認

- `lib/test/publishedWorkspace.test.ts`：同月の2大会を `loadInitialPublishedWorkspaceData` で復元。一覧・レート・お知らせ（404）は各1回。旧形式 v1 は月別1回で計4回、v2 は大会別に各1回で計5回の fetch。両形式とも鍵取得関数は1回で、2大会とも復元した。鍵取得はモックのため fetch 件数には含まない。
- `features/admin-users/test/AdminUsersView.test.tsx`：旧名簿の原本が新名簿より後に届いても、原本取得は新旧各1回、管理者一覧は計1回。新候補だけを表示し、権限付与・管理者更新は各0回。旧通信自体は開始済み。

## 未計測の扱い

合成認証で初期読込が完了したあと、通常5タブを8回切り替えても、現行下書き・スナップショット・パーツ・版照合の4サービスは各追加0回。明示的な再読込では各1回追加し、新しい公開版に切り替わることを確認した（`app/test/useWorkspaceControllerRefresh.test.tsx`）。管理者画面は、認証原本と管理者一覧が初回は各1回、同じ閲覧者・同じ名簿参照での再描画は各追加0回、離れて再入場すると各1回追加（`features/admin-users/test/AdminUsersView.test.tsx`）。別端末での管理者更新を反映できるよう、再入場時の取得は維持する。

数えたのはサービスのモック呼出で、SDK内の再試行や認証、実配信のHTTP回数ではない。端末復元準備の合成件数を通常の起動回数に転用しない。本番に近い環境での実認証後の測定は別に扱う。
