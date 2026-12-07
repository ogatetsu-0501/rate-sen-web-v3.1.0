// 旧Hosting用の直接配備コマンドは互換名だけ残し、実際の配備は行いません。
console.error("旧Firebase Hostingへの直接デプロイは禁止しています。");
console.error("現行の配備・復旧は cloudflare-data/README.md の署名付き更新手順を確認してください。");
process.exitCode = 1;
