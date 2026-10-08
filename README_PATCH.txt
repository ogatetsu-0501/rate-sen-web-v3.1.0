BEYRate v5.7.0 アクセス解析パッチ

対象: v5.6.2

実装内容
- Firebase / Google Analyticsを公開Webだけで初期化
- ハッシュSPAの各ページを標準 page_view として記録
- 統計画面の「大会別 / 月別 / 累計」切替を statistics_scope_change として記録
- ローカル開発環境ではAnalyticsを送信しない
- VITE_FIREBASE_MEASUREMENT_ID が未設定ならAnalyticsだけ自動で無効化
- 広告機能 / 広告パーソナライズシグナルを無効化
- page_locationからクエリ文字列を除外
- ログインID、Firebase UID、player-id、ベイ情報をAnalyticsイベントへ送信しない
- プライバシーポリシーへAnalytics利用を追記
- AnalyticsTrackerのテスト2件を追加

適用方法
1. このZIPの中身をrate-sen-webのプロジェクトルートへ展開
2. install-v5.7.0.cmd を実行
   または PowerShell で:
   powershell -ExecutionPolicy Bypass -File .\install-v5.7.0.ps1
3. バージョン更新:
   npm version 5.7.0 --no-git-tag-version
4. .env.local に Firebase WebアプリのMeasurement IDを追加:
   VITE_FIREBASE_MEASUREMENT_ID=G-XXXXXXXXXX
5. テスト・ビルド:
   npm test
   npm run build

※ Firebaseプロジェクト側でGoogle Analyticsを有効化し、WebアプリにMeasurement IDが発行されている必要があります。
※ Measurement IDは秘密鍵ではありませんが、Git管理する実値は既存方針に合わせて.env.local側へ置いてください。
