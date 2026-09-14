# ローカルセットアップ

このZIPは `rate-sen-web v5.5.14` のクリーン完全版です。

## 初回セットアップ

```powershell
npm ci
```

既存環境で使っている `.env.local` は、このフォルダ直下へコピーしてください。
必要に応じて `.firebaserc` も既存環境のものを使用できます。

## 確認

```powershell
npm pkg get version
npm test
npm run build
```

## ローカル起動

```powershell
npm run dev:public
npm run dev:workspace
```

## Hosting デプロイ

```powershell
npm run deploy:hosting
```
