import tseslint from "typescript-eslint";

// 既存違反は初回監査で計測し、段階的に解消する。型と外部APIの意味は機械的に変えない。
const commonRules = {
  "no-dupe-keys": "error",
  "no-unreachable": "error",
  "no-constant-binary-expression": "error",
};

export default [
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/quality-reports/**"] },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: { ...commonRules, "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }] },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      ...commonRules,
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
];
