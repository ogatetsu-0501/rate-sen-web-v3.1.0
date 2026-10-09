v5.8.0 RoundName type hotfix

Vitest は通りますが tsc では PublicMatchEntry.round が RoundName 型のため、テストfixtureの "予選" が不正でした。
shared/constants の PRELIMINARY_ROUND（予選総当たり）を使うように修正します。

適用後:
  npm test
  npm run build

package version は 5.8.0 のままでOKです。
