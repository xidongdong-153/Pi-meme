import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'
import { copyBuiltinSkillsPlugin } from '../../scripts/copy-builtin-skills.mjs'

const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig(({ forgeConfigSelf }) => {
  return {
    define: { __PI_MEME_VERSION__: JSON.stringify(version) },
    // 多个入口共享输出目录，只由 Host 构建复制技能，避免并发创建同一目录。
    plugins:
      'entry' in forgeConfigSelf && forgeConfigSelf.entry === 'src/main/host-process.ts'
        ? [copyBuiltinSkillsPlugin()]
        : [],
    build: {
      rollupOptions: {
        external: ['@earendil-works/pi-coding-agent', 'esbuild', 'jiti'],
      },
    },
  }
})
