import { spawnSync } from 'node:child_process'
import path from 'node:path'

const args = process.argv.slice(2)
const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const cliEntry = path.join(repoRoot, 'plugins/core/src/cli/main.ts')

const result = spawnSync('pnpm', ['exec', 'tsx', cliEntry, ...args], {
  cwd: process.cwd(),
  stdio: 'inherit',
})

if (result.error) {
  console.error(`无法启动插件 CLI（${cliEntry}）：${result.error.message}`)
  console.error('请在仓库根目录运行：pnpm exec tsx plugins/core/src/cli/main.ts validate|pack [dir] [outFile]')
  process.exitCode = 1
} else {
  process.exitCode = result.status ?? 0
}
