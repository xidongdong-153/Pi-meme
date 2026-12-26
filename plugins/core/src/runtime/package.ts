import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import type { PluginManifest } from '../sdk/plugin'
import {
  assertSafePluginPath,
  listManifestResourceRoots,
  parsePluginManifest,
  safeRelativePath,
  validatePluginResources,
} from './manifest'

const compress = promisify(gzip)
const decompress = promisify(gunzip)

export const maxPluginPackageBytes = 32 * 1024 * 1024
export const pluginArchiveFormat = 'pi-meme-plugin' as const

export type PluginPackage = {
  format: typeof pluginArchiveFormat
  files: Record<string, string>
}

const optionalMetaFiles = ['README.md', 'LICENSE', 'LICENSE.md']

function entryRoot(entry: string | undefined): string | undefined {
  if (!entry) {
    return undefined
  }
  const slash = entry.indexOf('/')
  return slash >= 0 ? entry.slice(0, slash) : entry
}

function isAllowedPackageFile(manifest: PluginManifest, relative: string): boolean {
  if (relative === 'package.json' || optionalMetaFiles.includes(relative)) {
    return true
  }
  const codeRoot = entryRoot(manifest.entry)
  if (codeRoot && (relative === codeRoot || relative.startsWith(`${codeRoot}/`))) {
    return true
  }
  return listManifestResourceRoots(manifest).some((root) => relative === root || relative.startsWith(`${root}/`))
}

/** 读取并校验插件目录的 package.json、代码入口（如声明）及所有资源。 */
export async function readPluginManifest(directory: string): Promise<PluginManifest> {
  const root = await realpath(directory)
  const manifestPath = await assertSafePluginPath(root, 'package.json')
  const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
  const manifest = parsePluginManifest(parsed)
  if (manifest.entry) {
    const entryPath = await assertSafePluginPath(root, manifest.entry)
    if (!(await lstat(entryPath)).isFile()) {
      throw new Error(`插件入口必须是包内文件：${manifest.entry}`)
    }
  }
  await validatePluginResources(root, manifest)
  return manifest
}

/** 将插件目录打包为 gzip 压缩的 JSON 归档（.pim）。 */
export async function packPlugin(directory: string): Promise<Buffer> {
  const root = await realpath(directory)
  const manifest = await readPluginManifest(root)
  const files: Record<string, string> = {}
  let totalBytes = 0

  async function visit(relative: string): Promise<void> {
    if (Object.hasOwn(files, relative)) {
      return
    }
    const target = await assertSafePluginPath(root, relative)
    const info = await lstat(target)
    if (info.isDirectory()) {
      for (const child of await readdir(target)) {
        if (child === 'node_modules' || child.startsWith('.')) {
          continue
        }
        await visit(`${relative}/${child}`)
      }
      return
    }
    if (!info.isFile()) {
      return
    }
    const data = await readFile(target)
    totalBytes += data.length
    if (totalBytes > maxPluginPackageBytes) {
      throw new Error('插件包解压大小不能超过 32 MiB')
    }
    files[relative] = data.toString('base64')
  }

  await visit('package.json')
  const codeRoot = entryRoot(manifest.entry)
  if (codeRoot) {
    await visit(codeRoot)
  }
  for (const resource of listManifestResourceRoots(manifest)) {
    await visit(resource)
  }
  for (const meta of optionalMetaFiles) {
    const exists = await lstat(path.join(root, meta))
      .then(() => true)
      .catch(() => false)
    if (exists) {
      await visit(meta)
    }
  }

  const payload: PluginPackage = { format: pluginArchiveFormat, files }
  return compress(JSON.stringify(payload))
}

/** 解压并校验 .pim 归档到目标目录，返回解析后的插件清单。 */
export async function unpackPlugin(buffer: Buffer, directory: string): Promise<PluginManifest> {
  if (buffer.length > maxPluginPackageBytes) {
    throw new Error('插件包体积不能超过 32 MiB')
  }
  const decoded: unknown = JSON.parse(
    (await decompress(buffer, { maxOutputLength: maxPluginPackageBytes * 2 })).toString('utf8'),
  )
  if (
    !decoded ||
    typeof decoded !== 'object' ||
    !('format' in decoded) ||
    decoded.format !== pluginArchiveFormat ||
    !('files' in decoded) ||
    !decoded.files ||
    typeof decoded.files !== 'object' ||
    Array.isArray(decoded.files)
  ) {
    throw new Error('插件包格式无效')
  }

  const fileMap = decoded.files as Record<string, unknown>
  const entries = Object.entries(fileMap)
  if (entries.length === 0 || entries.length > 10000) {
    throw new Error('插件文件清单无效')
  }
  const rawPackageJson = fileMap['package.json']
  if (typeof rawPackageJson !== 'string') {
    throw new TypeError('插件包缺少 package.json')
  }
  const manifest = parsePluginManifest(JSON.parse(Buffer.from(rawPackageJson, 'base64').toString('utf8')))

  let totalBytes = 0
  const buffers: Array<{ name: string; content: Buffer }> = []
  for (const [name, value] of entries) {
    if (
      !safeRelativePath(name) ||
      !isAllowedPackageFile(manifest, name) ||
      typeof value !== 'string' ||
      value.length % 4 !== 0 ||
      /[^A-Za-z0-9+/=]/.test(value) ||
      (value.includes('=') && !/^={1,2}$/.test(value.slice(value.indexOf('='))))
    ) {
      throw new Error(`插件包文件无效：${name}`)
    }
    const content = Buffer.from(value, 'base64')
    totalBytes += content.length
    if (totalBytes > maxPluginPackageBytes) {
      throw new Error('插件包解压大小不能超过 32 MiB')
    }
    buffers.push({ name, content })
  }

  await mkdir(directory, { recursive: true })
  const root = await realpath(directory)
  for (const { name, content } of buffers) {
    const parts = name.split('/')
    let parent = root
    for (const part of parts.slice(0, -1)) {
      parent = path.join(parent, part)
      try {
        const info = await lstat(parent)
        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new Error(`插件解压目录无效：${name}`)
        }
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw cause
        }
        await mkdir(parent)
      }
    }
    await writeFile(path.join(root, name), content, { flag: 'wx' })
  }

  return readPluginManifest(root)
}
