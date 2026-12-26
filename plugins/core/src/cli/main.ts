import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { packPlugin, readPluginManifest } from '../runtime/package'

function printUsage(): void {
  console.log('用法:')
  console.log('  validate [dir]           校验插件清单、入口与资源（默认当前目录）')
  console.log('  pack [dir] [outFile]     打包插件为 .pim 归档（默认 dist/plugin.pim）')
}

async function main(): Promise<void> {
  const [command, dirArg, outArg] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h') {
    printUsage()
    return
  }

  const targetDir = path.resolve(dirArg ?? '.')
  if (command === 'validate') {
    const manifest = await readPluginManifest(targetDir)
    const resourceCount =
      manifest.resources.themes.length + manifest.resources.skills.length + manifest.resources.assets.length
    console.log(
      `校验通过：${manifest.id}@${manifest.version}（入口：${manifest.entry ?? '无'}，资源：${resourceCount}）`,
    )
    return
  }

  if (command === 'pack') {
    const outFile = path.resolve(targetDir, outArg ?? 'dist/plugin.pim')
    const archive = await packPlugin(targetDir)
    await mkdir(path.dirname(outFile), { recursive: true })
    await writeFile(outFile, archive)
    console.log(`打包完成：${outFile}（${archive.length} 字节）`)
    return
  }

  console.error(`未知命令：${command}`)
  printUsage()
  process.exitCode = 1
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(message)
  process.exitCode = 1
})
