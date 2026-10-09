# レート戦 Web v5.9.0

BEYRate の公開サイト・運営サイト・データを、**静的 JSON を中心にした構成**へ整理した Web 版です。

v5.3.0 でも Firestore を大会データの正本として使いません。

- 公開サイト: TOP / お知らせ / ランキング / 大会履歴 / ログイン後マイページ / 利用規約等
- 運営サイト: 選手 / パーツ / 大会 / 採用ベイ / 結果 / 帳票 / お知らせ / 公開
- 大会編集中: ブラウザ IndexedDB
- 公開データ: データ専用 Firebase Hosting の静的 JSON
- 非公開データ: 月別大会 JSON 内の AES-GCM 暗号文
- Firestore: 管理者権限 / ログインアカウント紐付け / 共通復号鍵


## v5.9.0 現行機能

- 統計画面をダッシュボード化し、Chart.jsで採用率・勝率を可視化します。
- ログインユーザーには全体統計の下へ「あなたの分析」を追加し、自分・大会開始時の同レート帯・全体を比較できます。
- 同レート帯は±50 / ±100 / ±200 / 任意範囲を切り替えられます。
- Blade / Blade+Ratchet / Blade+Bit / 完成カスタム / Ratchet / Bitごとに、登録デッキへ含めていた試合の勝率を自分・同レート帯・全体で比較できます。
- マイページ上段を個人ダッシュボード化し、現在レート、全体順位・上位率、直近成績、Chart.jsによるレート推移をまとめて表示します。
- 復号済み大会データはブラウザのメモリ上だけで集計し、分析結果を保存しません。

## v5.8.3

- マイページに個人分析ダッシュボードを追加し、対戦相手の大会開始時レート、6種類の登録構成傾向、対戦相手別成績を端末内で集計します。
- 1つのログインIDを複数ブレーダーで共有でき、ログイン後にブレーダーネームを切り替えられます。
- 初回ログイン時は運営から発行されたログインIDに対して利用者自身がパスワードを設定できます。
- Firestoreは認証・選手・アカウント紐付け・共通復号鍵に限定し、大会データの正本にはしません。

---

### v5.4.0 選手マスター更新

- 過去大会参加履歴なし + Firebase Auth未発行の選手だけ削除可能。削除後に「Firestoreに反映」で `players` からも削除し、次の「公開」で公開JSONからも除外します。
- 過去大会参加者と `firebase-uid` 発行済み選手は物理削除できません。
- 大会参加候補、レーティング公開対象、BEYRateログイン可否を別々に管理します。
- レーティング公開OFFでも内部計算と大会履歴は維持し、公開 `rating-state.json` と月別大会のレーティング欄からだけ除外します。
- 選手画面では公開中 `rating-state.json` の Rating / RD / Volatility / 欠席回数 / 順位を確認できます。




## v5.3.0 の追加機能

- TOPオープニングは使用する全画像の読み込み・デコード完了を待ってから開始します。
- 準備中はメカニカルな `NOW LOADING...` 表示を出し、画像の準備完了枚数に応じて0〜100%の進捗を表示します。
- 読み込みにかかった時間はオープニング本編の約5.4秒には含めず、低速端末でも黄色装飾やY下装飾など後半レイヤーの描画が間に合うようにしました。

---

## v5.2.0 の追加機能

- 大会作成は参加予定人数を先に決め、人数・リーグ数・試合数だけで人名欄が空欄の総当たり表を事前生成・印刷できます。
- 印刷用紙は `A1` / `A2` / `B1` ... の枠番号を表示し、参加者名は現地で手書きします。対戦順も同じ枠番号で表示します。
- 参加者を選択した後、管理画面で各枠へ手動配置し、その配置を実際の予選グループ・対戦生成に使用します。
- 大会修正時もグループ配置を手動変更できます。

- TOPのお知らせ欄に最新5件を表示し、6件以上は「もっと見る」から全件一覧へ移動します。
- お知らせページをハンバーガーメニューへ追加しました。
- 運営サイトからお知らせの追加・編集・削除ができ、公開操作で `/data/notices.json` をHostingへ反映します。
- TOPのSNS予定枠をリンク一覧へ変更し、管理者XとTwiPla大会エントリーページを掲載しました。
- 利用規約、プライバシーポリシー、このサイトについて、お問い合わせを追加しました。
- reCAPTCHA v3、ブラウザ保存機能、認証情報の取扱いを現在の実装に合わせてプライバシーポリシーへ記載しました。
- データ・文章・画像・集計結果等の大量取得、無断転載・再配布・データベース化等を禁止する規定を利用規約へ追加しました。

---

## v4.0.1 の公開サイト

- BEYRateロゴを基準に、黒・白・オレンジ、稲妻、斜めカット、外周メカニカルラインで統一しています。
- ヘッダーは左ロゴ / 右MENU固定、MENUは画面全体を使うオーバーレイです。
- TOP、ランキング上位、通常ランキング、大会履歴、ログイン / マイページで同じ形状ルールを使用します。
- TOPへ遷移した時は、BEYRateロゴを各素材1枚だけで組み上げる約5.4秒のフルスクリーンOPを再生します。
- OP終盤は白文字・黄色装飾・大きい稲妻を別々のタイミングで不規則点滅させ、最後に全面暗転してから完成ロゴをゆっくり再表示します。
- 大きい稲妻はロゴ構成要素の最背面に置き、追加の蛇行・分岐稲光は描画しません。
- 注意書き・補足・仕様説明はデータ表のセルへ混在させず、表外の見出し・本文領域で表示します。

---

## v3.5.0 の大会形式

- 参加人数の上限は設けず、2名以上で作成できます。
- 予選リーグ数は大会ごとに1〜3を管理者が選択します。各リーグは均等人数とし、余りはA→B→Cの順に1名ずつ加えます。
- 参加者は管理画面で `A1` / `A2` / `B1` ... の各枠へ手動配置し、その並びを予選グループと対戦生成に使用します。
- 1人あたり予選試合数 `n` はデフォルト6です。全リーグで全員同数にできる値だけ選択でき、6が不可能な場合は6以下の最大有効値を初期値にします。
- 予選カードは完全総当たりから均等な削除レイヤーを作り、順位差が小さいレイヤーから削除します。偶数人数は1レイヤーで1試合/人、奇数人数は1レイヤーで2試合/人を削除します。
- 1リーグ決勝は上位8名を `1-8 / 4-5 / 2-7 / 3-6` に配置し、不足枠はBYEです。
- 2リーグ通常はA上位最大6名を優先し、8枠に足りない分をB上位から補填します。均等モードは各リーグ上位4名です。
- 3リーグ通常は従来のA優先ブラケットを使用し、A5/A6など不足枠はBYEです。均等モードは各リーグ上位3名で、`C3-B3` の勝者がA1と対戦します。

---

## v3.5.0 のデータ境界

```text
ブラウザ IndexedDB
└─ 大会の編集中データ

Firebase Hosting
├─ players.json
├─ parts.json
├─ rating-state.json
└─ tournaments/
   ├─ index.json
   ├─ 2026-09.json
   ├─ 2026-10.json
   └─ ...

Firestore
├─ control-users/{firebaseUid}
├─ players/{player-id}
├─ accounts/{firebaseUid}
└─ private-config/private-data
```

`ranking.json`、大会個別 JSON、Firestore の大会 / 対戦 / レートスナップショット / 本人戦績チャンクは v3.5.0 では使いません。

---

## 1. 選手データ

### players.json

一般公開してよい選手情報だけを持ちます。

```json
{
  "version": 1,
  "generated-at": "...",
  "players": [
    {
      "player-id": "0001",
      "public-name": "おがテツ",
      "is-active": true
    }
  ]
}
```

匿名設定の選手は公開名を `ユーザー001` のような「ユーザー + 3桁ID」へ変換して出力します。実名は静的JSONへ出しません。

ログイン ID、Firebase UID、パスワードは静的 JSON へ出しません。

### Firestore `players/{player-id}`

運営用の選手マスターとログインアカウント紐付けを保持します。一般ユーザーからは読み書きできません。

```json
{
  "management-id": "0001",
  "player-name": "おがテツ",
  "is-anonymous": false,
  "login-id": "ogatetsu",
  "firebase-uid": "Firebaseが発行したUID",
  "is-active": true,
  "is-rating-participant": true,
  "is-login-enabled": true
}
```

### ユーザー登録

選手登録画面では次を設定します。

```text
ユーザー名      手入力
識別ID          0001, 0002... を自動採番・編集不可
ログインID      任意
パスワード      ログインを発行する場合のみ入力
パスワード確認  同上
Firebase UID    画面入力なし
大会参加候補     ON/OFF
レーティング公開 ON/OFF
BEYRateログイン  Auth発行済みの場合にON/OFF
```

ログインアカウントを作らない選手も登録できます。

ログインIDは運営画面で登録します。Auth未発行のログインIDは、公開サイトの「初回パスワード設定」で利用者が最初のパスワードを設定した時点で Firebase Authentication と紐付きます。同じログインIDを複数ブレーダーへ設定した場合は、同一Firebase UIDへまとめて紐付けます。

ログイン ID `ogatetsu` は内部で次の疑似メールアドレスに変換します。

```text
ogatetsu@rate-sen.invalid
```

Firebase UID は次のように紐付けます。

```text
Firebase Authentication
└─ ogatetsu@rate-sen.invalid
   └─ UID: abc...

Firestore
└─ accounts/abc...
   ├─ player-id: "0001"
   └─ enabled: true
```

パスワードは Firestore / IndexedDB / Hosting の JSON へ保存しません。Firebase Authentication が管理します。

管理画面で新規 Auth ユーザーを作る際は、管理者自身のログイン状態を切り替えないよう、ユーザー作成専用の別 Firebase App / Auth インスタンスを使用します。

### 選手編集の反映方式

1件変更するたび Firestore へ書き込みません。

```text
選手を追加・編集
↓
端末内の下書きへ反映
↓
複数件編集可能
↓
「Firestoreに反映」
↓
Auth作成が必要な選手はAuth作成
↓
players / accounts をFirestoreへまとめて反映
```

選手の物理削除は「過去大会参加履歴なし」かつ「Firebase UID未発行」の場合だけ可能です。削除後に「Firestoreに反映」を実行すると `players/{management-id}` も削除され、次回の「公開」で `players.json` と `rating-state.json` からも削除されます。過去大会参加者またはAuth発行済み選手は削除できません。

`is-active` は大会参加候補だけを制御します。`is-rating-participant` をOFFにすると内部レート計算と過去大会結果は維持したまま、公開 `rating-state.json` と月別大会JSONのレーティング欄から除外します。`is-login-enabled` は `accounts/{uid}.enabled` へ反映され、Firebase Authenticationのユーザー自体を削除せずBEYRate側のログイン利用だけを停止・再開できます。


ログインアカウント発行前のパスワードだけは永続保存せず、画面セッション中のメモリに保持します。

---

## 2. パーツマスター

`parts.json` が唯一の正本です。Firestore にパーツマスターは置きません。

初期種類順:

```text
Lo    ロックチップ
OvBl  オーバーブレード
MeBl  メタルブレード
MaBl  メインブレード
AsBl  アシストブレード
Bl    ブレード
RaBl  ラチェット一体型ブレード
Ra    ラチェット
RaBi  ラチェット一体型ビット
Bi    ビット
```

初期パーツ:

```text
Lo-0001    ワルキューレ
OvBl-0001  P(ピーク)
MeBl-0001  フォートレス
MaBl-0001  ブラスト
AsBl-0001  W(ウィール)
Bl-0001    ウィザードロッド
RaBl-0001  バレットグリフォン
Ra-0001    1-60
RaBi-0001  Tr(ターボ)
Bi-0001    FB(フリーボール)
```

- パーツ ID: `{type-id}-{4桁連番}`
- 新規 ID は種類内の最大値 + 1
- 欠番は再利用しない
- パーツ名変更時も ID は維持
- 使用済みパーツの物理削除は禁止、無効化のみ
- 未使用パーツは削除可能
- 1ベイ内で同じ `type-id` を複数使用不可
- 複数ベイ間で同じ `part-id` を再使用不可
- 「変更を保存」は端末下書き、「公開」は Hosting 反映

---

## 3. rating-state.json

現在の Glicko-2 状態の唯一の正本です。

```json
{
  "version": 1,
  "last-tournament-id": "t-0024",
  "updated-at": "...",
  "players": {
    "0001": {
      "rating": 1798.42,
      "deviation": 72.18,
      "volatility": 0.0598,
      "absence-count": 0
    }
  }
}
```

RD / volatility も暗号化しません。通常 UI では表示しなくても、Hosting の URL を直接取得すれば読めるデータとして扱います。

公開ランキングは `rating-state.json` を rating 降順に並べ、`players.json` から表示名を解決して生成します。そのため `ranking.json` はありません。

大会終了時の表示用レート / 変動値は月別大会 JSON にも保持します。

---

## 4. tournaments/index.json

全大会を探すための軽量インデックスです。

```json
{
  "version": 1,
  "generated-at": "...",
  "tournaments": [
    {
      "tournament-id": "t-0024",
      "tournament-name": "BEYRate Vol.4",
      "held-on": "2026-09-27",
      "month": "2026-09",
      "participant-ids": ["0001", "0002", "0003"],
      "top-four": ["0001", "0005", "0008", "0002"]
    }
  ]
}
```

本人ページでは `participants` から本人が参加した大会を抽出し、必要な月の JSON だけ取得します。

---

## 5. tournaments/YYYY-MM.json

物理ファイルは月単位、論理データは大会単位です。

```json
{
  "version": 1,
  "month": "2026-09",
  "tournaments": {
    "t-0023": {
      "tournament-name": "BEYRate Vol.3",
      "held-on": "2026-09-13",
      "participant-ids": ["0001", "0002"],
      "placement-player-ids": ["0001", "0002"],
      "matches": [
        {
          "match-id": "m-0001",
          "player-1-id": "0001",
          "player-2-id": "0002",
          "phase": "preliminary",
          "group": "A",
          "match-order": 1
        }
      ],
      "ratings": [
        {
          "player-id": "0001",
          "rating": 1752,
          "rating-change": 24
        }
      ]
    }
  },
  "private-data": {
    "key-id": "private-v1",
    "iv": "...",
    "ciphertext": "..."
  }
}
```

公開部分には次を含めます。

- 大会名 / 日付 / 参加者 / ベスト4
- 対戦カード
- 予選 / 決勝 / グループ / ラウンド / 対戦順
- 大会終了時レート / レート変動

**スコアと採用ベイは公開部分へ置きません。**

### 月単位 private-data

`private-data` はその月の非公開情報をまとめて AES-GCM で1回暗号化します。

復号前の論理構造:

```json
{
  "tournaments": {
    "t-0023": {
      "results": {
        "m-0001": [7, 4]
      },
      "bey-entries": {
        "0001": [
          ["Lo-0001", "Ra-0001", "Bi-0001"],
          ["Bl-0002", "Ra-0003", "Bi-0004"],
          ["RaBl-0001", "RaBi-0001"]
        ]
      }
    }
  }
}
```

スコアと採用ベイは同じ共通鍵を使います。

`key-id` / `iv` / `ciphertext` は公開 Hosting に置いて構いません。**実際の AES 鍵は Hosting やフロントエンド環境変数へ置きません。**

---

## 6. Firestore

v3.5.0 の通常利用で使うコレクション / ドキュメントは次だけです。

```text
control-users/{firebaseUid}
players/{player-id}
accounts/{firebaseUid}
private-config/private-data
```

### control-users/{firebaseUid}

管理者権限です。

```json
{
  "enabled": true
}
```

### accounts/{firebaseUid}

Firebase Auth アカウントと player-id の紐付けです。

```json
{
  "player-id": "0001",
  "enabled": true,
  "updated-at": "..."
}
```

### private-config/private-data

月別 `private-data` の共通復号鍵を保持します。

```json
{
  "active-key-id": "private-v1",
  "keys": {
    "private-v1": "実際のAES鍵"
  }
}
```

`key-id` は月別 JSON に公開しますが、実鍵は Firestore のこのドキュメントだけに保存します。

将来鍵を変更する場合に備え、月別 JSON には `key-id` を残します。

### Security Rules の境界

- 未ログイン: Firestore 全拒否
- 管理者: `control-users/{uid}.enabled == true` なら選手 / accounts / private-config を管理可能
- 有効な登録ユーザー: 自分の `accounts/{uid}` と `private-config/private-data` を Read 可能
- 通常ユーザー: `players` や鍵を書き換え不可
- 旧 `tournaments` / `rating-state` / `rating-snapshots` / `history-chunks` は Read/Write 不可

共通鍵はログイン済み登録ユーザーのブラウザへ渡るため、登録ユーザー自身が取得済みの鍵や復号後データを保存することまでは防げません。目的は一般公開領域からスコア / 採用ベイを切り離すことです。

---

## 7. 大会編集中のデータ

大会作成後の作業データは IndexedDB に自動保存します。

```text
大会名・開催日・参加予定人数を入力
→ リーグ数 / 1人あたり試合数を決定
→ 人名欄が空欄の総当たり表・対戦順を事前印刷
→ 参加者を選択
→ A1 / A2 / B1... の各枠へ参加者を手動配置
→ 配置を確定して大会・対戦順を生成
→ 印刷済み用紙へ参加者名を手書き
→ 参加者全員の3ベイ登録
→ 予選結果入力
→ 予選順位確定
→ 決勝
→ 大会確定
→ ローカルでレート再計算
→ 「公開」で月別JSONをHostingへ反映
```

総当たり表は選手名を自動印字せず、`A1` / `A2` / `B1` ... の枠番号だけを印字します。
対戦順も同じ枠番号で表示するため、参加者確定前に用紙を準備できます。
管理画面では参加者確定後に各枠へ選手を割り当て、その配置を実際の予選グループ・試合生成に使用します。

大会中の参加者 / 対戦 / スコア / 採用ベイを Firestore へ逐次書き込みません。

大会確定後にブラウザ下書きが消えていても、v3.5.0 形式で公開済みの月別 JSON と `rating-state.json` から管理画面を復元できます。復号には管理者が Firestore から共通鍵を取得します。

### レート再計算

v3.5.0 ではレートスナップショットを Firestore に持ちません。

大会数が小規模であることを前提に、確定大会のスコア訂正 / 削除 / 開催順変更があった場合は、確定大会を開催順に先頭から再計算します。

- 採用ベイだけの修正: レート再計算なし
- 大会名 / ベスト4修正: レート再計算なし
- スコア修正: レート再計算
- 参加者 / グループ配置変更: 未確定へ戻して組み合わせ再生成 + レート再計算
- 開催日変更: 確定大会の開催順に従って再計算
- 確定大会削除: 残った確定大会を再計算

---

## 8. 本人マイページ

ログイン後は次の順で表示します。

```text
Firebase Authenticationでログイン
↓
accounts/{uid} から player-id を取得
↓
private-config/private-data から共通鍵を取得
↓
tournaments/index.json から本人参加月を抽出
↓
必要な tournaments/YYYY-MM.json だけ取得
↓
各月の private-data を1回だけ復号
↓
公開 matches + 復号した results を結合
↓
本人の試合結果 / 勝率などを計算
```

個人別戦績ファイルや Firestore の戦績チャンクは作りません。

採用ベイも同じ復号済み月データから取得します。

共通鍵方式なので、**有効な登録ユーザーは技術的にはその月の全参加者のスコアと採用ベイを復号できます。** UI 上の本人戦績表示は本人の試合だけに絞ります。

---

## 9. スコア / 順位 / 帳票

### スコア

- 保存形式: `[player-1, player-2]`
- 0〜10 の整数
- 同点不可
- 大きい方が勝ち
- 勝敗は保存せず得点から導出

### 予選順位

1. 勝数
2. 得失点差
3. 合計得点
4. 完全同率はじゃんけん

### 帳票

1リーグ = A4横1枚です。

- 左: 総当たり表
- 右: 同リーグの対戦順
- 対戦番号: 各グループごとに1から採番
- 集計: ①勝数 / ③合計得点 / 合計失点 / ②得失点差 / 順位
- CSV出力はなし
- 「A4横で印刷・PDF保存」のみ

---

# セットアップ

## 1. 必要環境

- Node.js 22.13 以上
- npm
- Firebase CLI
- Firebase Authentication の Email/Password 有効化
- Firestore `(default)` 作成済み

## 2. `.env.local`

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

必要な設定:

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_APP_CHECK_SITE_KEY=

VITE_WORKSPACE_ENTRY_PATH=/十分長いランダムパス

VITE_DATA_SITE_BASE_URL=https://<データ用HostingサイトID>.web.app
VITE_DATA_HOSTING_SITE_ID=<データ用HostingサイトID>
VITE_GOOGLE_OAUTH_CLIENT_ID=<Google OAuth Web Client ID>

VITE_PUBLIC_DATA_CACHE_TTL_MS=600000
```

AES 共通鍵は `.env.local` に書きません。Firestore `private-config/private-data` に保存します。

Windows PowerShell で `.env.local` を作る場合、先頭キーが読めなくなることを避けるため BOM なしで保存してください。ASCII だけなら `Set-Content -Encoding ascii` でも構いません。

## 3. Hosting

```text
public-site     公開Web
workspace-site  秘密入口の運営Web
data-site       静的JSON専用
```

公開 / 運営サイトの target:

```powershell
npx firebase target:apply hosting public-site beyrate-prod
npx firebase target:apply hosting workspace-site <運営用サイトID>
```

データ用 Hosting サイトを作成:

```powershell
npx firebase hosting:sites:create <データ用サイトID>
```

データサイトの JSON は運営画面の「公開」から Hosting REST API で更新します。

## 4. Google OAuth Web Client

運営画面の公開処理では Google Identity Services で短時間アクセストークンを取得します。

許可 JavaScript origin の例:

```text
https://<運営用サイトID>.web.app
http://localhost:5173
```

Firebase Hosting API も対象プロジェクトで利用可能にしてください。

固定アクセストークンやサービスアカウント秘密鍵をフロントへ埋め込む必要はありません。

## 5. インストール / 検証

```powershell
npm install
npm test
npm run lint
npm run build
```

Firestore Rules を Emulator で検証する場合:

```powershell
npm run test:rules
```

## 6. ローカル運営画面

```powershell
npm run dev:workspace
```

ルート `/` は意図的に404です。

```text
http://localhost:5173/<VITE_WORKSPACE_ENTRY_PATH>
```

localhost で Firebase Auth を使う場合は Authentication の承認済みドメインに `localhost` が必要です。

## 7. Web / Rules のデプロイ

```powershell
npm run build
npx firebase deploy --only hosting:public-site,hosting:workspace-site,firestore
```

静的 JSON の更新では Firebase CLI の Hosting deploy は不要です。運営画面の「公開」からデータ Hosting を更新します。

## 8. v3.0.x からの注意

v3.5.0 はデータ配置を大きく変更しています。

旧 Firestore の次のデータは通常処理で参照しません。

```text
tournaments/*
rating-state/*
rating-snapshots/*
accounts/*/history-chunks/*
publish-state/*
```

v3.5.0 で必要なのは `control-users` / `players` / `accounts` / `private-config/private-data` です。

本番データが旧構成に残っている場合は、削除前に移行または退避してください。

また、旧版フォルダへ上書きすると削除済みファイルが残ることがあります。**v3.5.0 ZIP は新しい空フォルダへ展開して使用してください。**
