BEYRate v5.7.1 navigation hotfix

修正内容:
- v5.7.0 適用時に apps/public-web/src/main.tsx から消えてしまった
  ./navigation-scroll-fix.css の import を復元します。
- AnalyticsTracker はそのまま維持します。

適用後:
  npm version 5.7.1 --no-git-tag-version
  npm test
  npm run build

その後:
  git add .
  git commit -m "v5.7.1 ハンバーガーメニューのスクロール修正を復元"
  git push origin main
  npx firebase use beyrate-prod
  npm run deploy:hosting
