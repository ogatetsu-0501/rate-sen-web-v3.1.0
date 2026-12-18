# 繰り返し検索の調査・Map / Set 採否（Phase 8）

対象は [Issue #33](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/issues/33) No.130（索引化の検討）。No.129（個別の実装改善）と分ける。

## 調査方法と結果

- 対象コミットは [`06e3a1e`](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/commit/06e3a1e331e1519f64829f6db0509ef47c70c5dc)。公開画面、管理画面、shared、tournament-core、Cloudflare（旧経路・移行コードも含む）の実装396ファイルを構文で調査。テスト、型宣言、生成物は除外。
- ループ本文や配列のコールバック内に直接現れる find / some / includes / filter / indexOf などを抽出。107箇所のうち、予選結果の枠検索4箇所とパーツ分類1箇所を改善済み。残る102箇所を下記の通り分類した。箇所数は構文上の呼び出し位置で、実際の実行回数ではない。
- 代表的な改善は、予選結果の並べ替え（合成21人・63試合で線形検索824→0、42ケースで表示順一致）と、パーツ一覧（全件の種類別再走査を一度の分類に置き換え、旧画面と表示・操作が一致）。基準版では両方のCIを確認済み。
- 最優先の候補は、管理者一覧と選手の紐付け、大会フォームの選択済み照合、パーツ・レートの繰り返し照合。IDの重複で先頭を選ぶ既存挙動、並び順、欠けた値、無効時の状態を保つ。権限・データ保全の境界を単なる性能変更として触らない。
- この調査は静的な検討。別関数を経由する間接呼び出し、実端末の描画時間、Workerの実運用負荷は対象外。候補の実装や実測はNo.129/136などで追跡し、本番には反映しない。

| 分類 | 箇所数 | 判断 |
| --- | ---: | --- |
| 改善候補 | 9 | 可変長の同じ配列を繰り返し検索。既存順・先勝ちを保つ索引を優先する。 |
| 計測して判断 | 24 | 処理回数がデータ量に依存するか、対象の再利用が必要。短い入力・単発操作では索引生成の方が高くつくため、代表データで次に判定する。 |
| 現在の処理を維持 | 36 | 固定候補・小さな入力・文字列検索・設定照合。索引の新規構築は不要か、配備時の単発処理で優先度が低い。 |
| 索引を利用済み | 17 | Map / Setまたは分割済みの索引で照合し、残る走査は対象行を選ぶために必要。別の索引は重複になる。 |
| 単純な索引化の対象外 | 16 | 文字列の部分一致、組合せ・順序計算、任意条件の検査、既存順序に依存する選択。必要なら別の改善として検証する。 |

## 位置と判断

複数の呼び出しが同じ行にある場合も、それぞれの判定を記録する。

| 位置（基準版） | 処理 | 判定 |
| --- | --- | --- |
| [BattleAnalysisView.tsx:325](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/BattleAnalysisView.tsx#L325) | `parts.parts.filter` | 計測して判断 |
| [ThreeBeyOrderView.tsx:58](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/ThreeBeyOrderView.tsx#L58) | `bey.parts.includes` | 現在の処理を維持 |
| [ThreeBeyOrderView.tsx:94](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/ThreeBeyOrderView.tsx#L94) | `bey.parts.filter` | 現在の処理を維持 |
| [ThreeBeyOrderView.tsx:124](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/ThreeBeyOrderView.tsx#L124) | `parts.parts.filter` | 計測して判断 |
| [battleAnalysis.ts:222](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/battleAnalysis.ts#L222) | `parts.parts.find` | 計測して判断 |
| [threeBeyStrategies.ts:58](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/battle-analysis/threeBeyStrategies.ts#L58) | `row.some` | 単純な索引化の対象外 |
| [personalDataLoader.ts:9](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/personal-results/personalDataLoader.ts#L9) | `tournament["participant-ids"].includes` | 計測して判断 |
| [personalStats.ts:157](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/personal-results/personalStats.ts#L157) | `tournament.publicData.ratings.find` | 計測して判断 |
| [personalStats.ts:162](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/personal-results/personalStats.ts#L162) | `tournament.publicData["placement-player-ids"].indexOf` | 計測して判断 |
| [StatisticsView.tsx:65](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/statistics/StatisticsView.tsx#L65) | `definition.sectionKeys .map((key) => byKey.get(key)).filter` | 索引を利用済み |
| [StatisticsView.tsx:154](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/statistics/StatisticsView.tsx#L154) | `period.customs.find` | 現在の処理を維持 |
| [AuthenticatedStatisticsDashboard.tsx:197](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/statistics/components/AuthenticatedStatisticsDashboard.tsx#L197) | `tournament.index["participant-ids"].includes` | 計測して判断 |
| [TeamBuilder.tsx:67](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/public-web/src/features/tools/TeamBuilder.tsx#L67) | `player.name.toLocaleLowerCase().includes` | 単純な索引化の対象外 |
| [AdminUsersView.tsx:140](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/admin-users/AdminUsersView.tsx#L140) | `players.filter` | 改善候補 |
| [BeyRegistrationView.tsx:128](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/beys/BeyRegistrationView.tsx#L128) | `bey.parts.includes` | 現在の処理を維持 |
| [BeyRegistrationView.tsx:167](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/beys/BeyRegistrationView.tsx#L167) | `bey.parts.filter` | 現在の処理を維持 |
| [BeyRegistrationView.tsx:235](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/beys/BeyRegistrationView.tsx#L235) | `partsData.parts.filter` | 計測して判断 |
| [CanvasBrackets.tsx:118](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/export/bracket/CanvasBrackets.tsx#L118) | `slot.includes` | 現在の処理を維持 |
| [playerDraftChanges.ts:70](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/players/playerDraftChanges.ts#L70) | `players.find` | 計測して判断 |
| [playerDraftChanges.ts:71](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/players/playerDraftChanges.ts#L71) | `committedPlayers.find` | 計測して判断 |
| [scopedTournamentCalculation.ts:82](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/publish/scopedTournamentCalculation.ts#L82) | `update["public-ratings"].filter` | 索引を利用済み |
| [TournamentCreateForm.tsx:166](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentCreateForm.tsx#L166) | `participantIds.includes` | 改善候補 |
| [TournamentCreateForm.tsx:167](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentCreateForm.tsx#L167) | `participantIds.includes` | 改善候補 |
| [TournamentEditForm.tsx:214](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentEditForm.tsx#L214) | `editParticipantIds.includes` | 改善候補 |
| [TournamentEditForm.tsx:215](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentEditForm.tsx#L215) | `editParticipantIds.includes` | 改善候補 |
| [TournamentManagersPanel.tsx:52](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentManagersPanel.tsx#L52) | `editManagerUids.includes` | 計測して判断 |
| [TournamentPreliminaryControls.tsx:31](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/TournamentPreliminaryControls.tsx#L31) | `availableLeagueCounts.includes` | 現在の処理を維持 |
| [tournamentEditingModel.ts:37](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/tournamentEditingModel.ts#L37) | `participantIds.includes` | 計測して判断 |
| [tournamentUpdateModel.ts:60](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/tournamentUpdateModel.ts#L60) | `editParticipantIds.includes` | 計測して判断 |
| [tournamentUpdateModel.ts:89](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/tournamentUpdateModel.ts#L89) | `currentSeedPlayerIds.includes` | 計測して判断 |
| [useTournamentCreateDraft.ts:64](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/tournaments/useTournamentCreateDraft.ts#L64) | `options.includes` | 現在の処理を維持 |
| [applyWorkspaceDraftOnLoad.ts:70](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/workspace-drafts/applyWorkspaceDraftOnLoad.ts#L70) | `bundle.matches.some` | 単純な索引化の対象外 |
| [applyWorkspaceDraftOnLoad.ts:70](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/features/workspace-drafts/applyWorkspaceDraftOnLoad.ts#L70) | `Object.values(match).includes` | 単純な索引化の対象外 |
| [players.ts:82](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/lib/firebase/players.ts#L82) | `group.map((player) => player["firebase-uid"]).filter` | 単純な索引化の対象外 |
| [players.ts:90](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/apps/workspace-web/src/lib/firebase/players.ts#L90) | `group .map((player) => credentialMap.get(player["management-id"])).filter` | 索引を利用済み |
| [beyAssembly.ts:36](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/beyAssembly.ts#L36) | `types.includes` | 現在の処理を維持 |
| [bracket.ts:337](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/bracket.ts#L337) | `storedSeedIds.includes` | 計測して判断 |
| [league.ts:80](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/league.ts#L80) | `tournament["participant-ids"].includes` | 計測して判断 |
| [parts.ts:94](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/parts.ts#L94) | `categories.find` | 改善候補 |
| [rating.ts:126](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/rating.ts#L126) | `participantIds.includes` | 改善候補 |
| [rating.ts:142](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/rating.ts#L142) | `participantIds.includes` | 改善候補 |
| [rating.ts:219](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/rating.ts#L219) | `players.filter` | 計測して判断 |
| [rating.ts:231](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/rating.ts#L231) | `players.filter` | 索引を利用済み |
| [ratingReplay.ts:51](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/ratingReplay.ts#L51) | `tournament["participant-ids"].some` | 単純な索引化の対象外 |
| [ratingReplay.ts:65](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/ratingReplay.ts#L65) | `players.filter` | 計測して判断 |
| [roundRobinPairs.ts:128](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/schedule/roundRobinPairs.ts#L128) | `right.findIndex` | 単純な索引化の対象外 |
| [routeOptimization.ts:44](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/schedule/routeOptimization.ts#L44) | `remainingIndexes.filter` | 単純な索引化の対象外 |
| [routeOptimization.ts:133](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/schedule/routeOptimization.ts#L133) | `layerMatchIndexes.findIndex` | 単純な索引化の対象外 |
| [schedule.ts:18](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/schedule.ts#L18) | `matches.filter` | 計測して判断 |
| [standings.ts:142](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/standings.ts#L142) | `calculateGroupStandings(tournament, matches, groupName).filter` | 単純な索引化の対象外 |
| [static-data.ts:120](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/static-data.ts#L120) | `(tournament["public-ratings"] ?? []).filter` | 索引を利用済み |
| [partSections.ts:52](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L52) | `bey.parts .map((partId) => partsById.get(partId)).filter` | 索引を利用済み |
| [partSections.ts:60](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L60) | `SPECIAL_LOCK_CHIP_NAMES.find` | 現在の処理を維持 |
| [partSections.ts:179](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L179) | `bey.parts .map((partId) => partsById.get(partId)).filter` | 索引を利用済み |
| [partSections.ts:182](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L182) | `resolvedParts.some` | 現在の処理を維持 |
| [partSections.ts:183](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L183) | `resolvedParts.some` | 現在の処理を維持 |
| [partSections.ts:189](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/statistics/partSections.ts#L189) | `resolvedParts.filter` | 現在の処理を維持 |
| [validation.ts:81](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/validation.ts#L81) | `seedPlayerIds.includes` | 計測して判断 |
| [validation.ts:102](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/packages/tournament-core/src/validation.ts#L102) | `availableMatchCounts.includes` | 現在の処理を維持 |
| [player-auth-record.mjs:37](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/auth/player-auth-record.mjs#L37) | `loginId.includes` | 現在の処理を維持 |
| [battle-analysis-codec.mjs:27](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/battle-analysis/battle-analysis-codec.mjs#L27) | `SIDES.includes` | 現在の処理を維持 |
| [battle-analysis-codec.mjs:27](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/battle-analysis/battle-analysis-codec.mjs#L27) | `FINISHES.includes` | 現在の処理を維持 |
| [battle-analysis-storage.mjs:35](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/battle-analysis-storage.mjs#L35) | `head.ids.includes` | 単純な索引化の対象外 |
| [initial-migration-stage.mjs:43](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/initial-migration-stage.mjs#L43) | `ids.includes` | 計測して判断 |
| [publication-api.mjs:151](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-api.mjs#L151) | `(snapshot.tournament["public-ratings"] ?? []).filter` | 索引を利用済み |
| [publication-candidate-storage.mjs:110](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-candidate-storage.mjs#L110) | `domains.includes` | 現在の処理を維持 |
| [publication-candidate-storage.mjs:141](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-candidate-storage.mjs#L141) | `Object.entries(previousFiles).filter` | 単純な索引化の対象外 |
| [publication-candidate-storage.mjs:142](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-candidate-storage.mjs#L142) | `Object.entries(domainFiles).filter` | 単純な索引化の対象外 |
| [publication-domain-locks.mjs:8](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-domain-locks.mjs#L8) | `PUBLICATION_DOMAINS.includes` | 現在の処理を維持 |
| [publication-store.mjs:46](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-store.mjs#L46) | `PUBLICATION_DOMAINS.includes` | 現在の処理を維持 |
| [publication-store.mjs:116](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-store.mjs#L116) | `lock.domains.includes` | 現在の処理を維持 |
| [publication-store.mjs:123](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/publication-store.mjs#L123) | `domains.includes` | 現在の処理を維持 |
| [scoped-parts-publication.mjs:26](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/scoped-parts-publication.mjs#L26) | `bey.parts.some` | 索引を利用済み |
| [scoped-player-publication.mjs:154](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/scoped-player-publication.mjs#L154) | `participants.includes` | 計測して判断 |
| [scoped-publication.mjs:145](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/scoped-publication.mjs#L145) | `bundle.tournament["participant-ids"].some` | 索引を利用済み |
| [scoped-tournament-publication.mjs:108](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/legacy/scoped-tournament-publication.mjs#L108) | `update["public-ratings"].filter` | 索引を利用済み |
| [part-additions.mjs:32](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/masters/part-additions.mjs#L32) | `parts.filter` | 改善候補 |
| [static-master-publication.mjs:60](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/masters/static-master-publication.mjs#L60) | `fields.includes` | 現在の処理を維持 |
| [static-master-publication.mjs:73](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/masters/static-master-publication.mjs#L73) | `entry["used-part-ids"].some` | 索引を利用済み |
| [static-master-publication.mjs:133](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/masters/static-master-publication.mjs#L133) | `item.tournament["participant-ids"].includes` | 計測して判断 |
| [bootstrap-worker-command.mjs:26](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/bootstrap-worker-command.mjs#L26) | `path.includes` | 現在の処理を維持 |
| [initial-migration.mjs:123](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/initial-migration.mjs#L123) | `participants.includes` | 計測して判断 |
| [player-auth-migration.mjs:28](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/player-auth-migration.mjs#L28) | `SOURCE_FIELDS.includes` | 現在の処理を維持 |
| [player-auth-migration.mjs:115](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/player-auth-migration.mjs#L115) | `group.some` | 単純な索引化の対象外 |
| [player-auth-migration.mjs:116](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/player-auth-migration.mjs#L116) | `ACCOUNT_FIELDS.includes` | 現在の処理を維持 |
| [player-auth-migration.mjs:117](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/player-auth-migration.mjs#L117) | `group.some` | 単純な索引化の対象外 |
| [static-migration-changes.mjs:68](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/migration/static-migration-changes.mjs#L68) | `(tournament["public-ratings"] ?? []).filter` | 索引を利用済み |
| [official-resync.mjs:45](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/operations/official-resync.mjs#L45) | `old.some` | 索引を利用済み |
| [static-player-master.mjs:29](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/players/static-player-master.mjs#L29) | `DISPLAY_FIELDS.includes` | 現在の処理を維持 |
| [static-player-master.mjs:44](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/players/static-player-master.mjs#L44) | `FIELDS.includes` | 現在の処理を維持 |
| [static-assets-deployment.mjs:54](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L54) | `bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:134](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L134) | `base.bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:147](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L147) | `base.bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:148](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L148) | `base.bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:160](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L160) | `base.bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:187](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L187) | `LEGACY_R2_BINDINGS.includes` | 現在の処理を維持 |
| [static-assets-deployment.mjs:196](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L196) | `base.bindings.some` | 現在の処理を維持 |
| [static-assets-deployment.mjs:206](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L206) | `LEGACY_R2_BINDINGS.includes` | 現在の処理を維持 |
| [static-assets-deployment.mjs:214](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/storage/static-assets-deployment.mjs#L214) | `candidate.modules.some` | 単純な索引化の対象外 |
| [static-tournament-publication.mjs:102](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/tournaments/static-tournament-publication.mjs#L102) | `bundle.tournament["participant-ids"].some` | 索引を利用済み |
| [static-tournament-publication.mjs:196](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/tournaments/static-tournament-publication.mjs#L196) | `update["public-ratings"].filter` | 索引を利用済み |
| [tournament-commit-validation.mjs:39](https://github.com/ogatetsu-0501/rate-sen-web-v3.1.0/blob/06e3a1e331e1519f64829f6db0509ef47c70c5dc/cloudflare-data/tournaments/tournament-commit-validation.mjs#L39) | `bundle.tournament["participant-ids"].some` | 索引を利用済み |
