import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';

export default ts.config(
  { ignores: ['**/dist/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ts.configs.recommended,
  { files: ["apps/tv/src/desktop/*.cts"], rules: { "@typescript-eslint/no-require-imports": ["error", { allowAsImport: true }] } },
  { files: ['**/*.{ts,tsx,cts,mts,js,mjs}'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
);
