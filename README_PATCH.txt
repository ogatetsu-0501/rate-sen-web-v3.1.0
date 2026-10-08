v5.6.2 menu scroll test hotfix

NavigationScrollStyles.test.ts だけを修正します。
Vitest/Vite環境で import.meta.url が file: URL にならず readFileSync(new URL(...)) が失敗するため、
process.cwd() を基準に対象CSSを読むように変更しています。

機能側の navigation-scroll-fix.css / main.tsx に変更はありません。
