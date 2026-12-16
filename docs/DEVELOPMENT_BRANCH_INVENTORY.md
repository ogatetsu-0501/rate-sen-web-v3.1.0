# 旧開発ブランチの棚卸し（Phase 8 No.144）

2026-12-14 JSTにGitHubのブランチとオープンPRを読み取り専用で確認した。
対象はリモート30ブランチ・オープンPR11件。既定ブランチは `main`。
この確認ではブランチ削除・PR終了・本番設定変更を行っていない。

## 結論

- **削除候補は0件。** 12ブランチはオープンPRの元または先に使用されている（既定の `main` を含む）。残る18ブランチにはいずれも、下記4つの保持先すべてに存在しないコミットがある。このうち17本はPRの統合結果を `main` の履歴で確認できた。1本（#10）は未統合で閉じたPRで、別扱いとする。
- 新旧のレビュー経路は [#38](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/pull/38) → #37 → #36 → #35 → #34 → #24 → `main`。#37は、#38の参照先であるだけでなく、当時の#38の履歴にないコミットが1件ある。PR画面の比較基準SHAは実ブランチ先端と一致するとは限らない。
- GitHubのValidateワークフローは `feat/cloudflare-data-worker-preview` と `refactor/product-quality` を名前で参照する。GitHub上で他の履歴に含まれているだけでは、配備や外部自動化で使われていない証明にはならない。

## 比較結果

数値は対象ブランチ側にだけあるコミット数（GitHub Compareの `behind_by`。対象SHAをbase、比較先SHAをheadに指定）。0は対象の先端と履歴が比較先側にあることを示す。数字が正でも異なるコミットに同じ修正が入っている可能性があり、製品コードの差分件数ではない。

比較先の順は `main` `87e975c`／運用ソース候補 `355f983`／#37 `6687130`／#38 `5098279`。全120比較をSHA固定で取得（同一SHAは0）。閉じたPRの最終headと実参照は18本とも一致。統合済み17件は、PRの統合結果SHAすべてが同じ固定 `main` の履歴にあることを別途確認した。#10の元コミット12件は#11の履歴にも入っておらず、変更内容の同等性までは確認していない。

| ブランチ | 先端 | 4つの比較先にないコミット数 | 保持理由 |
|---|---|---:|---|
| `feat/battle-analysis-local-json-cache` | `d75fa8c` | 16 / 16 / 16 / 16 | オープンPR #17 |
| `feat/cloudflare-data-worker-preview` | `355f983` | 328 / 0 / 0 / 0 | オープンPR #24、#34 |
| `feat/credential-sharing-hosting-pages` | `8543de0` | 14 / 14 / 14 / 14 | #19 統合結果 `c6673fe` はmainに到達／元履歴あり |
| `feat/credential-sharing-public-admin` | `60b95cb` | 4 / 4 / 4 / 4 | #20 統合結果 `fd198db` はmainに到達／元履歴あり |
| `feat/login-autofill-field-attributes` | `b03fa0f` | 4 / 4 / 4 / 4 | #21 統合結果 `407770e` はmainに到達／元履歴あり |
| `feat/pages-public-data-preview` | `e5b44ba` | 6 / 6 / 6 / 6 | オープンPR #23 |
| `feat/public-data-snapshot-audit` | `76441e4` | 7 / 7 / 7 / 7 | #22 統合結果 `87e975c` はmainに到達／元履歴あり |
| `feat/r2-migration-parallel-read-v1` | `d2535cb` | 33 / 33 / 33 / 33 | オープンPR #18 |
| `feat/2027-april-season-battle-analysis-json` | `c9b4798` | 37 / 37 / 37 / 37 | #16 統合結果 `4022fbc` はmainに到達／元履歴あり |
| `feature/admin-role-grant-existing-player` | `900341d` | 8 / 8 / 8 / 8 | #13 統合結果 `6132c60` はmainに到達／元履歴あり |
| `feature/independent-battle-analysis` | `5f407a1` | 13 / 13 / 13 / 13 | #2 統合結果 `16aa4c8` はmainに到達／元履歴あり |
| `feature/organizer-super-admin-ownership` | `6a0580c` | 66 / 66 / 66 / 66 | #12 統合結果 `0925b08` はmainに到達／元履歴あり |
| `feature/three-bey-order-prediction` | `9d735f2` | 11 / 11 / 11 / 11 | #5 統合結果 `b420f72` はmainに到達／元履歴あり |
| `feature/three-bey-strategy-scenarios` | `3cb7372` | 13 / 13 / 13 / 13 | #7 統合結果 `87cc7c2` はmainに到達／元履歴あり |
| `feature/tournament-finals-qualifiers-and-bey-option` | `447d6eb` | 27 / 27 / 27 / 27 | #8 統合結果 `b957c07` はmainに到達／元履歴あり |
| `feature/tournament-publication-aggregation` | `9c1344e` | 70 / 70 / 70 / 70 | オープンPR #15 |
| `feature/workspace-draft-concurrency-guard` | `e723f5e` | 8 / 8 / 8 / 8 | オープンPR #14 |
| `fix/battle-analysis-combobox-test` | `85ed16a` | 1 / 1 / 1 / 1 | #4 統合結果 `82416a9` はmainに到達／元履歴あり |
| `fix/battle-analysis-integrated-parts-search` | `526332f` | 21 / 21 / 21 / 21 | #3 統合結果 `ef8f04e` はmainに到達／元履歴あり |
| `fix/mobile-bey-registration-layout` | `3979548` | 1 / 1 / 1 / 1 | #1 統合結果 `55f4f50` はmainに到達／元履歴あり |
| `fix/three-bey-test-dynamic-order-count` | `af97796` | 1 / 1 / 1 / 1 | #6 統合結果 `1bd95ba` はmainに到達／元履歴あり |
| `fix/workspace-recovery-and-load-fail-closed` | `c132c00` | 12 / 12 / 12 / 12 | #10 未統合／#11に元の12コミットなし |
| `fix/workspace-recovery-and-load-fail-closed-v2` | `1dd5efa` | 12 / 12 / 12 / 12 | #11 統合結果 `bbc43d2` はmainに到達／元履歴あり |
| `main` | `87e975c` | 0 / 0 / 0 / 0 | 既定ブランチ |
| `refactor/beyrate-phase-1-3-integration` | `6687130` | 382 / 54 / 0 / 1 | オープンPR #37、#38 |
| `refactor/beyrate-phase-4-draft-controls` | `5098279` | 942 / 614 / 561 / 0 | オープンPR #38 |
| `refactor/product-quality` | `50d498e` | 335 / 7 / 0 / 0 | オープンPR #34、#35 |
| `refactor/product-quality-phase-2` | `ac26396` | 355 / 27 / 0 / 0 | オープンPR #35、#36 |
| `refactor/product-quality-phase-3` | `266eb8e` | 370 / 42 / 0 / 0 | オープンPR #36、#37 |
| `refactor/web-workers-analysis-workspace` | `cb0c290` | 19 / 19 / 19 / 19 | #9 統合結果 `6d19b38` はmainに到達／元履歴あり |

## 整理を再開する条件

1. オープンPRをどう統合するか、本番の配備ソースが何かを先に確定する。[本番ブランチの引き継ぎ](PRODUCTION_BRANCH_HANDOFF.md)を参照。
2. 統合済み17本は、元の履歴を保持したままで整理対象にできるか先に確認する。未統合の#10は#11が代わりになると断定せず、変更内容を照合する。いずれも新しいリリース基準から到達できるか、候補を確定する直前に再確認する。
3. Pages・CI・外部参照の残りを確認し、最新SHAと対象名を提示する。削除は別判断として扱う。

### 旧PRのHEADを保全する判断表

| 状態 | 判断 |
|---|---|
| オープンPRの元・先、本番・CI・外部自動化・ローカルで参照中、または参照の有無が不明 | 元のブランチ名と先端を保持。保全コピーを作っても削除条件は満たさない。 |
| 閉じたPRでも固有コミットが残る、またはPRの最終HEADと現在の先端が異なる | マージ表示だけでは廃止しない。元のブランチを保持し、必要ならPR最終HEADと現先端を別々に保全する。 |
| 参照なし・履歴到達を確認し、所有者が対象を承認する見込み | 下記の退避・復旧をローカルで検証してから再判断。削除やリモート操作は別承認。 |

退避が必要になったら、PR番号・元と先のリポジトリ/ブランチ名・PR最終HEADの完全SHA・現先端の完全SHAを保全記録にまとめる。GitHub側のPR用参照や短縮SHAだけをバックアップにせず、必要なコミットを含む独立したGit bundleを承認済みの保管先に置く。空の隔離リポジトリで復元し、両方のSHAを取得できることを照合する。元のリモート参照やPRは変更しない。保管先・SHA・復元のどれかが確認できない、先端が調査中に動いた、または未確認の参照が残る場合は停止する。元のリモート名で復旧する操作は別途承認し、同名の参照が既にあれば上書きしない。

今回の確認は削除の判断材料で、No.144は未完了。Cloudflare本番、外部自動化、各ローカルの参照と、異なるコミットへの取り込みは未検証。

