import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    // `reactHooks.configs['recommended-latest']` is the legacy eslintrc shape (plugins as
    // an array) — flat config needs the `.flat` namespace.
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
    ],
    plugins: { 'react-refresh': reactRefresh },
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        chrome: 'readonly',
      },
    },
    rules: {
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // The scrapers read untyped DOM payloads and LinkedIn's own JSON; `any` is checked
      // at the boundary by hand rather than by the compiler.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['*.config.{ts,js}', 'manifest.config.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
)
