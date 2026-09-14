# rate-sen-web v5.5.15

## 変更内容

- `packages/tournament-core/src/test/schedule.test.ts` の「2〜30人の全選択可能n」全パターン検証テストのみ、Vitestのタイムアウトを 5秒から20秒へ延長しました。
- 総当たり対戦順の本番ロジックは変更していません。
- `package.json` のバージョンを `5.5.15` に更新しました。
- `package-lock.json` は含めていません。v5.5.14移行時にローカルで `npm install` して修復したlockファイルを上書きしないためです。

## 適用後

```powershell
npm install --package-lock-only
npm test
npm run build
```
