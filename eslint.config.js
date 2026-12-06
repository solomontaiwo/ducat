import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default [
  { ignores: ['dist', 'coverage', 'test-results', 'playwright-report', 'functions/node_modules', 'src-tauri/target', 'src-tauri/gen', 'ios/App/App/public', 'ios/App/build', 'ios/App/DerivedData', 'build', 'packages/*/dist', 'apps/*/dist', 'apps/*/release', 'apps/mobile/.expo', 'apps/mobile/android', 'apps/mobile/ios', 'apps/mobile/metro.config.js', 'apps/mobile/babel.config.js'] },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    settings: { react: { version: 'detect' } },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react/jsx-no-target-blank': 'off',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    files: ['*.config.js', 'scripts/**/*.mjs', 'functions/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: globals.node,
      parserOptions: { sourceType: 'module' },
    },
    rules: js.configs.recommended.rules,
  },
  {
    files: ['src/context/**/*.{js,jsx}', 'src/utils/notificationUtils.jsx', 'src/router/RouterProvider.jsx'],
    rules: {
      // Context providers intentionally export their matching hooks from the same module.
      'react-refresh/only-export-components': 'off',
    },
  },
]
