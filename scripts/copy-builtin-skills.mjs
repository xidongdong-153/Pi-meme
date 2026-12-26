import { cp, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const skillsRoot = fileURLToPath(new URL('../pi/skills', import.meta.url))

export function copyBuiltinSkillsPlugin() {
  let outputDirectory = ''
  return {
    name: 'copy-builtin-skills',
    /** @param {{ root: string, build: { outDir: string } }} config */
    configResolved(config) {
      outputDirectory = path.resolve(config.root, config.build.outDir)
    },
    // Forge 在 closeBundle 宣告就绪，资源必须在此前完成，避免 Host 读取半复制目录。
    async writeBundle() {
      const entries = await readdir(skillsRoot, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        await cp(path.join(skillsRoot, entry.name), path.join(outputDirectory, 'skills', entry.name), {
          recursive: true,
          filter: (file) => file !== path.join(skillsRoot, 'plugin-creator/dist'),
        })
      }
    },
  }
}
