# CHANGELOG

## 3.1.0 - 2026-08-18

### Static-first data architecture

- `ranking.json` を廃止し、`rating-state.json` を最新レート状態の唯一の正本へ変更
- 大会公開データを `tournaments/{id}.json` から `tournaments/YYYY-MM.json` の月別ファイルへ統合
- `tournaments/index.json` に大会の `month` を追加し、参加履歴から必要な月だけ取得できる構成へ変更
- 月別JSONの公開大会データと非公開データを同一ファイルへ格納
- スコアと採用ベイを月単位の1つの `private-data` として AES-GCM 暗号化
- `private-data` に `key-id` / `iv` / `ciphertext` を保持し、将来の鍵変更に対応できる形式へ変更
- 実際のAES鍵は Hosting / `.env` に置かず `private-config/private-data` のみで管理

### Firestore reduction

- 大会 / 対戦 / レート状態 / レートスナップショット / 本人戦績チャンクを Firestore の通常保存対象から削除
- Firestore の役割を `control-users` / `players` / `accounts` / 共通復号鍵へ縮小
- Firestore Rules を新しい境界へ更新し、旧大会・戦績パスを既定拒否
- Firestore index exemptions を不要化し、空の index 定義へ整理

### Browser workspace

- 大会編集中データを IndexedDB `rate-sen-workspace-v3.1` へ自動保存
- 大会作成 / 参加者 / 採用ベイ / スコアを1操作ごとに Firestore へ書かない方式へ変更
- 確定大会の訂正 / 削除 / 開催順変更では、確定大会を開催順に先頭から再計算する単純なレート再計算方式へ変更
- ローカル下書きがない場合、公開済み月別JSON + `rating-state.json` から運営データを復元可能に変更
- 非同期処理ヘルパーで処理本体を2回実行していた重複呼び出しを修正

### Player / login account registration

- 選手登録を端末内下書き → 明示的な「Firestoreに反映」の2段階へ変更
- 識別IDを `0001`, `0002`... の自動採番・編集不可として継続
- 任意のログインID / パスワード / パスワード確認入力を追加
- ログインIDを `<login-id>@rate-sen.invalid` に変換して Firebase Authentication へ登録
- Firebase UID は Auth アカウント作成時に自動発行し、管理画面の手入力を廃止
- パスワードを Firestore / IndexedDB / 静的JSONへ保存しない構成へ変更
- 管理者セッションを切り替えずにユーザーを作成するため、ユーザー作成専用の Firebase App / Auth インスタンスを使用
- ログインなしの選手を許可し、後からログインアカウントを発行可能に変更

### Public / personal pages

- 公開ランキングを `rating-state.json` からフロント側で生成
- 大会履歴詳細を月別大会JSONから取得
- 本人戦績は個人別保存を廃止し、参加月の月別JSONを各月1回復号して公開 match 情報と score を結合して算出
- 採用ベイも同じ月別復号データから取得

## 3.0.2 - 2026-08-17

- 採用ベイ登録画面のデスクトップ / スマホCSSを整理し、選手一覧・3ベイカード・パーツ選択の視認性を改善
- 予選の対戦番号をグループごとに1から採番する方式へ変更
- 総当たり表CSV / 対戦順CSVの出力機能と関連コアコードを削除
- A4横帳票の集計欄に順位決定優先度を表示（1: 勝数、2: 得失点差、3: 合計得点）
- 予選順位計算の第3比較条件を合計失点の少なさから合計得点の多さへ変更し、帳票表示と一致
- Firestore index exemption のハイフン付きfieldPathをバッククォート付きパスへ修正
- 初期読み込み失敗時に「読み込み中…」で停止せず、エラーと再読み込みボタンを表示

## 3.0.1 - 2026-08-17

- TypeScript 5.9 / DOM型でWeb Cryptoへ`Uint8Array<ArrayBufferLike>`を直接渡した際の型エラーを修正
- AES-GCMとSHA-256へ渡すバイト列を通常の`ArrayBuffer`へ正規化
- 本人戦績読み込み時にFirebase UserのUIDを非同期処理前に確定し、nullable型エラーを修正

## 3.0.0 - 2026-08-17

### Public data architecture

- 一般公開ランキング / 大会履歴を Firestore から分離し、データ専用 Firebase Hosting の静的 JSON へ変更
- `players.json`, `ranking.json`, `parts.json`, `tournaments/index.json`, `tournaments/{id}.json` に分割
- 大会個別 JSON から大会名・開催日・参加者・ベスト4の重複を排除
- 大会個別 JSON に対戦メタデータ、全登録者の大会終了時レート / 変動を出力
- 一般公開の通常閲覧で Firestore Read を不要化

### Encrypted bey data

- 参加者全員の採用ベイを AES-GCM で暗号化して大会個別 JSON へ格納
- 復号鍵を `private-config/bey-data` に保存
- 有効な登録ユーザーだけが復号鍵を取得可能
- ログイン後に自分 / 対戦相手の採用ベイとパーツ採用統計を表示

### Parts master

- パーツマスターを Firestore から外し `parts.json` を正本化
- 管理画面へ「パーツ」追加
- 既存種類 / 新規種類の追加、自動採番、重複・種類ID衝突チェック
- 使用済みパーツの物理削除を禁止、無効化を許可
- パーツ名変更でIDを維持
- 種類の表示順変更
- 「変更を保存」→「公開」の2段階化
- 初期10種類 / 10サンプルパーツを追加

### Tournament flow

- 大会作成 → 総当たり表 / 対戦順生成 → 参加者全員の3ベイ登録 → 結果入力、の順へ変更
- 1ベイのパーツ数を可変化
- 3ベイ間の同一part-id重複を禁止
- 1ベイ内の同一type-id重複を禁止
- 大会情報の修正UIを追加
- 参加者変更時は対戦構造を再生成して未確定へ戻す
- 確定大会削除 / スコア修正時に本人戦績とレート系列を更新
- 採用ベイだけの修正ではレート再計算しない
- 開催日変更は開催順が変わる場合のみ影響位置以降を再計算

### Rating

- `rating-state/current` に最新Glicko-2状態を保存
- `rating-snapshots/{tournamentId}` に大会終了時状態を保存
- 通常の最新大会は今回分だけ増分計算
- 過去修正は直前スナップショットから影響範囲だけ再計算

### Personal history

- 本人戦績を `accounts/{uid}/history-chunks/{chunk}` へ移行
- 1大会あたり `tournament-id` と `match-id -> [player-1, player-2]` を中心に保存
- 勝敗は得点から導出し保存しない
- 1チャンク最大1500参加大会
- 大きな履歴 / レート Map 等を Firestore index exemption 対象に追加
- マイページの初期統計として試合数・勝数・勝率を追加

### Score / UI

- スコア範囲を 0〜10 へ拡張
- 同点結果を拒否
- v2.0.2 の総当たり表順結果入力、決勝自動遷移、A4横1リーグ1枚帳票を継承

### Publish

- 管理画面へ「公開」を追加
- Google Identity Services の OAuth token model で短時間アクセストークンを取得
- Firebase Hosting REST API でデータ専用 Hosting の新 Version を公開
- 固定PAT / サービスアカウント秘密鍵をブラウザへ埋め込まない構成

## 2.0.2

- 予選結果入力を総当たり表順へ変更
- 対戦者名表示、決勝自動遷移を追加
- A4横の総当たり表 + 右端対戦順帳票へ変更
