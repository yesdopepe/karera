import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const tests = ["**/*.test.{ts,tsx,mjs,cjs}", "**/test/**", "**/test-fixtures/**", "**/e2e/**", "**/fixture-postgres.ts"];

// Product code must never reach for test data. A screen that shows invented
// records looks finished when it is not.
const noFixtures = {
  group: ["**/test-fixtures/**", "**/*fixture*", "**/*.mock", "**/__mocks__/**", "**/evaluation/**"],
  message: "Product code must not import fixtures or mocks.",
};

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/.next/**", "**/next-env.d.ts", ".karera-db/**", ".claude/**", "apps/web/drizzle/**", "docs/**", "**/.venv/**", "**/playwright-report/**", "**/test-results/**"] },
  js.configs.recommended,
  { languageOptions: { globals: { ...globals.node } }, linterOptions: { reportUnusedDisableDirectives: "error" } },
  // Input sanitizers match control characters on purpose.
  { rules: { "no-control-regex": "off" } },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [...tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports", disallowTypeAnnotations: false }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: { "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }] },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/contracts/src/**/*.ts"],
    extends: [{
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    }],
    rules: {
      // A lost promise here is a lost send, submission or audit record.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
      "eqeqeq": ["error", "always", { null: "ignore" }],
      "no-eval": "error",
      "no-implied-eval": "error",
    },
  },
  {
    files: ["apps/web/**/*.tsx", "apps/web/app/**/*.ts"],
    plugins: { "react-hooks": reactHooks, "@next/next": next },
    settings: { next: { rootDir: "apps/web" } },
    languageOptions: { globals: { ...globals.browser } },
    rules: { ...reactHooks.configs.recommended.rules, ...next.configs.recommended.rules, ...next.configs["core-web-vitals"].rules },
  },
  {
    files: ["apps/web/{app,server,lib,worker}/**/*.{ts,tsx}"],
    ignores: tests,
    rules: {
      // Raw console output bypasses masking. Use server/observability/logger.
      "no-console": "error",
      "no-restricted-imports": ["error", { patterns: [noFixtures] }],
    },
  },
  { files: ["packages/ats-browser/**"], languageOptions: { globals: { ...globals.browser } } },
  { files: ["evaluation/load/**"], languageOptions: { globals: { __ENV: "readonly" } } },
  {
    files: tests,
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
