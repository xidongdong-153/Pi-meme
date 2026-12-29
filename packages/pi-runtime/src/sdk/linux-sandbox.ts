import { access, lstat, readFile, readdir, readlink, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { AccessSandboxOptions, SandboxLaunch } from './access-sandbox'
import { isWithin as pathWithin } from './private-host-files'
import { sandboxReadDirectories } from './sandbox-paths'
import {
  existingHostCredentialPaths,
  existingWorkspaceSensitivePaths,
  resolveGrantTargets,
  type SandboxGrantPaths,
} from './sensitive-paths'

/** mountinfo 中的路径使用八进制转义；按实际 drvfs 挂载识别 Windows 盘。 */
export function windowsMounts(mountinfo: string): string[] {
  return mountinfo.split('\n').flatMap((line) => {
    const [mount, filesystem] = line.split(' - ')
    if (!filesystem || !(/^(?:drvfs|9p) /.test(filesystem) && /drvfs|[a-z]:[\\/]/i.test(filesystem))) return []
    const destination = mount.split(' ')[4]
    return destination
      ? [destination.replace(/\\([0-7]{3})/g, (_, digits) => String.fromCharCode(Number.parseInt(digits, 8)))]
      : []
  })
}

/** Linux seccomp_data 与经典 BPF 的布局固定；未知架构拒绝启用。 */
export function unixSocketFilter(architecture = process.arch): Buffer {
  const native = architecture === 'x64' ? 0xc000003e : architecture === 'arm64' ? 0xc00000b7 : undefined
  if (native === undefined) throw new Error(`Linux 沙箱尚未验证该 CPU 架构：${architecture}`)
  type Instruction = [number, number, number, number]
  const body = (sockets: number[], denyCalls: number[]): Instruction[] => {
    const result: Instruction[] = [
      [0x20, 0, 0, 0],
      [0x45, 0, 1, 0x40000000],
      [0x06, 0, 0, 0x00050001],
    ]
    for (const syscall of denyCalls) result.push([0x15, 0, 1, syscall], [0x06, 0, 0, 0x00050001])
    for (const syscall of sockets)
      result.push(
        [0x15, 0, 4, syscall],
        [0x20, 0, 0, 16],
        [0x15, 0, 1, 1],
        [0x06, 0, 0, 0x00050001],
        [0x06, 0, 0, 0x7fff0000],
      )
    result.push([0x06, 0, 0, 0x7fff0000])
    return result
  }
  // 不允许为只读共享 inode 创建新的可写别名；io_uring 也不能绕过该限制。
  const nativeBody = body(
    architecture === 'x64' ? [41, 53] : [198, 199],
    architecture === 'x64' ? [86, 265, 425] : [37, 425],
  )
  const instructions: Instruction[] = [[0x20, 0, 0, 4], [0x15, 0, nativeBody.length, native], ...nativeBody]
  if (architecture === 'x64') {
    // i386 socketcall 与 io_uring 可绕过直接 socket 参数检查；x32 高位 syscall 全部拒绝。
    const compatible = body([359, 360], [9, 303, 102, 425])
    instructions.push([0x15, 0, compatible.length, 0x40000003], ...compatible)
  }
  instructions.push([0x06, 0, 0, 0x80000000])
  const filter = Buffer.alloc(instructions.length * 8)
  instructions.forEach(([code, yes, no, value], index) => {
    filter.writeUInt16LE(code, index * 8)
    filter[index * 8 + 2] = yes
    filter[index * 8 + 3] = no
    filter.writeUInt32LE(value, index * 8 + 4)
  })
  return filter
}

/** Linux 无法枚举 inode 的全部名称，保守地将所有共享文件挂为只读。每次启动重新收集。 */
export async function linuxReadonlyMounts(writable: string[]): Promise<string[]> {
  const args: string[] = []
  const pending = [...new Set(writable)]
  while (pending.length) {
    const target = pending.pop()!
    // 不跟随符号链接；它指向的真实可写根也必须单独扫描。
    const metadata = await lstat(target)
    if (metadata.isSymbolicLink()) continue
    if (metadata.isDirectory()) {
      const name = path.basename(target)
      if (path.basename(path.dirname(target)) === 'node_modules' && (name === '.pnpm' || !name.startsWith('.'))) {
        // pnpm store 中的硬链接很多，已安装依赖整体只读，保留 .vite 等缓存目录可写。
        args.push('--ro-bind', target, target)
        continue
      }
      for (const entry of await readdir(target)) pending.push(path.join(target, entry))
    } else if (metadata.isFile() && metadata.nlink > 1) args.push('--ro-bind', target, target)
  }
  return args
}

/** 私有 /etc 保留系统配置与链接，DNS 通过独立 fd 快照提供，不依赖被隐藏的 /run 或 WSL 挂载。 */
async function resolverMounts(): Promise<{ args: string[]; files: Buffer[] }> {
  const resolver = await readFile('/etc/resolv.conf')
  const args = ['--tmpfs', '/etc']
  for (const entry of await readdir('/etc', { withFileTypes: true })) {
    if (entry.name === 'resolv.conf') continue
    const target = path.join('/etc', entry.name)
    if (entry.isSymbolicLink()) args.push('--symlink', await readlink(target), target)
    else args.push('--ro-bind', target, target)
  }
  args.push('--ro-bind-data', '4', '/etc/resolv.conf', '--remount-ro', '/etc')
  return { args, files: [resolver] }
}

export async function linuxSandboxLaunch(options: AccessSandboxOptions): Promise<SandboxLaunch> {
  await access('/usr/bin/bwrap')
  const drives = windowsMounts(await readFile('/proc/self/mountinfo', 'utf8'))
  if (drives.some((root) => pathWithin(root, options.cwd) || pathWithin(root, options.temporary)))
    throw new Error('受限工作区和临时目录必须位于 Linux 文件系统，请将 Windows 驱动器上的项目移入 Linux 用户目录')
  const args = [
    '--unshare-user',
    '--unshare-pid',
    '--unshare-ipc',
    '--disable-userns',
    '--cap-drop',
    'ALL',
    '--new-session',
    '--die-with-parent',
    '--ro-bind',
    '/',
    '/',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/run',
    '--tmpfs',
    '/tmp',
    '--tmpfs',
    '/var/tmp',
  ]
  const hiddenRoots = [...new Set([...drives, '/run', '/mnt/wslg'])]
  for (const root of hiddenRoots) {
    try {
      await access(root)
    } catch {
      continue
    }
    if (root !== '/run') args.push('--tmpfs', root, '--remount-ro', root)
  }
  try {
    await access('/init')
    args.push('--ro-bind', '/dev/null', '/init')
  } catch {
    /* 原生 Linux 没有 WSL 入口。 */
  }
  const nodeDirectory = path.dirname(await realpath(process.execPath))
  if (pathWithin('/tmp', nodeDirectory) || pathWithin('/var/tmp', nodeDirectory))
    args.push('--ro-bind', nodeDirectory, nodeDirectory)
  const finish = [
    '--remount-ro',
    '/tmp',
    '--remount-ro',
    '/var/tmp',
    '--remount-ro',
    '/run',
    '--chdir',
    options.cwd,
    '--seccomp',
    '3',
    '--',
  ]
  return {
    executable: '/usr/bin/bwrap',
    args: [],
    seccomp: unixSocketFilter(),
    hiddenRoots,
    prepare: async (grant?: SandboxGrantPaths) => {
      const writable = options.writable !== false
      const [dns, publicDirectories, readonly, credentials, workspaceSensitive, extraReads, extraWrites] =
        await Promise.all([
          resolverMounts(),
          sandboxReadDirectories(options.dataRoot),
          linuxReadonlyMounts([...(writable ? [options.cwd] : []), options.temporary]),
          existingHostCredentialPaths(undefined, 'linux'),
          existingWorkspaceSensitivePaths(options.cwd, 'linux'),
          resolveGrantTargets(grant?.extraReadPaths, options.dataRoot),
          resolveGrantTargets(grant?.extraWritePaths, options.dataRoot),
        ])
      const credentialMasks = [
        ...credentials.directories.flatMap((directory) => ['--tmpfs', directory, '--remount-ro', directory]),
        ...credentials.files.flatMap((file) => ['--ro-bind', '/dev/null', file]),
      ]
      // 工作区防篡改与 .env 遮罩必须追加在 --bind options.cwd 之后。
      const workspaceMasks = [
        ...(workspaceSensitive.gitHooksDir
          ? ['--ro-bind', workspaceSensitive.gitHooksDir, workspaceSensitive.gitHooksDir]
          : []),
        ...(workspaceSensitive.gitConfigFile
          ? ['--ro-bind', workspaceSensitive.gitConfigFile, workspaceSensitive.gitConfigFile]
          : []),
        ...workspaceSensitive.envDirs.flatMap((directory) => ['--tmpfs', directory, '--remount-ro', directory]),
        ...workspaceSensitive.envFiles.flatMap((file) => ['--ro-bind', '/dev/null', file]),
      ]
      const grantMounts = [
        ...extraReads.filter((target) => target.exists).flatMap((target) => ['--ro-bind', target.path, target.path]),
        ...extraWrites.filter((target) => target.exists).flatMap((target) => ['--bind', target.path, target.path]),
      ]
      return {
        args: [
          ...args,
          ...dns.args,
          '--tmpfs',
          options.dataRoot,
          ...publicDirectories.flatMap((directory) => ['--ro-bind', directory, directory]),
          writable ? '--bind' : '--ro-bind',
          options.cwd,
          options.cwd,
          '--remount-ro',
          options.dataRoot,
          '--bind',
          options.temporary,
          options.temporary,
          ...readonly,
          ...credentialMasks,
          ...workspaceMasks,
          ...grantMounts,
          ...finish,
        ],
        files: dns.files,
      }
    },
  }
}
