import antfu from '@antfu/eslint-config'
import prettier from 'eslint-config-prettier'
import { createPackageBoundaryChecker } from './scripts/check-package-boundaries.mjs'

const checkBoundaries = createPackageBoundaryChecker()
const projectRules = {
  'package-boundaries': {
    create(context) {
      return {
        Program(node) {
          for (const { line, column, message } of checkBoundaries(context.filename, context.sourceCode.text))
            context.report({ node, loc: { line, column }, message })
        },
      }
    },
  },
  'no-explicit-any': {
    create(context) {
      return {
        TSAnyKeyword(node) {
          context.report({
            node,
            message: '请使用契约类型或类型推导。外部数据先接为 unknown，在入口检查字段并收窄类型。',
          })
        },
      }
    },
  },
}

export default antfu(
  {
    ignores: ['**/node_modules/**', '**/.vite/**', '**/out/**', '**/dist/**', '**/*.md', 'pnpm-lock.yaml'],
    typescript: true,
    formatters: false,
    markdown: false,
    node: false,
    test: false,
    rules: {
      'antfu/if-newline': 'off',
      'antfu/curly': 'off',
      curly: ['error', 'all'],
      'style/lines-between-class-members': 'off',
      'antfu/consistent-list-newline': 'off',
      'antfu/no-top-level-await': 'off',
      'import/consistent-type-specifier-style': 'off',
      'jsonc/sort-keys': 'off',
      'no-alert': 'off',
      'no-console': 'off',
      'perfectionist/sort-imports': 'off',
      'perfectionist/sort-named-imports': 'off',
      'pnpm/json-enforce-catalog': 'off',
      'pnpm/yaml-enforce-settings': 'off',
      'regexp/use-ignore-case': 'off',
      'ts/consistent-type-definitions': 'off',
      'yaml/quotes': 'off',
    },
  },
  {
    files: [
      'apps/desktop/src/main/**/*.ts',
      'apps/desktop/tests/**/*.ts',
      'apps/desktop/*.config.mts',
      'packages/*/src/main/**/*.ts',
      'packages/*/src/shared/**/*.ts',
      'packages/*/tests/**/*.ts',
      'packages/*/tests/**/*.tsx',
      'tests/**/*.ts',
      'scripts/test.mts',
      '*.config.mts',
      'packages/pi-runtime/src/**/*.ts',
      'packages/host/src/**/*.{ts,mts}',
      'packages/*/src/{server,agent,shared}/**/*.ts',
      'plugins/core/src/{pi,runtime,cli}/**/*.ts',
      'plugins/*/src/{server,agent,shared}/**/*.ts',
      'plugins/*/tests/**/*.ts',
      'apps/server/**/*.{ts,mts}',
      'apps/mcp/**/*.{ts,mts}',
      'apps/web/*.config.mts',
      'scripts/**/*.{mjs,mts}',
      '*.config.{js,mjs}',
    ],
    languageOptions: {
      globals: {
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        module: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
  },
  {
    files: [
      'apps/desktop/src/renderer/**/*.{ts,tsx}',
      'packages/*/src/renderer/**/*.{ts,tsx}',
      'packages/{client,app-ui,ui}/src/**/*.{ts,tsx}',
      'apps/web/src/**/*.{ts,tsx}',
      'packages/*/tests/**/*.component.test.tsx',
      'tests/fixtures/component-setup.ts',
      'packages/*/src/ui/**/*.{ts,tsx}',
      'plugins/*/src/ui/**/*.{ts,tsx}',
    ],
    languageOptions: { globals: { window: 'readonly', document: 'readonly', HTMLElement: 'readonly' } },
  },
  { files: ['apps/desktop/src/preload/**/*.ts'], languageOptions: { globals: { Electron: 'readonly' } } },
  {
    files: ['{apps,packages,plugins}/**/*.{ts,tsx,mts,cts,mjs}'],
    ignores: ['**/.vitest/**'],
    plugins: { 'pi-meme': { rules: projectRules } },
    rules: { 'pi-meme/package-boundaries': 'error' },
  },
  {
    files: ['{apps,packages,plugins}/*/src/**/*.{ts,tsx,mts,cts}'],
    rules: { 'pi-meme/no-explicit-any': 'error' },
  },
  prettier,
)
