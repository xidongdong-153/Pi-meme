import { spawn } from 'node:child_process'
import { access, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { linuxSandboxLaunch } from './linux-sandbox'
import { resolvePotentialFile } from './private-host-files'
import { assertSandboxWorkspace, containsCanonicalPath, pathsOverlap, sandboxReadDirectories } from './sandbox-paths'
import { serviceProcessEnvironment, spawnManagedProcess, type ManagedProcess } from './managed-process'
import type { SandboxBackend, SandboxCapability } from '@pi-meme/contracts/permissions'
import { spawnWindowsProcess, type WindowsSandboxPolicy } from '../platform/process'
import { requireWindowsSandbox, windowsSandboxEnvironment } from '../platform/sandbox'
import {
  escapePosixEre,
  expandSandboxPaths,
  hostCredentialPaths,
  resolveGrantTargets,
  workspaceTamperPaths,
  type SandboxGrantPaths,
} from './sensitive-paths'
import { windowsSandboxPolicy } from './windows-sandbox'
import { windowsNodeExecutable } from '../platform/runtime'

export type { SandboxBackend, SandboxCapability, SandboxGrantPaths }

export type AccessSandboxOptions = {
  /** 是否允许在沙箱内写入工作区；默认 true（保留内部只读能力以便按需复用）。 */
  writable?: boolean
  cwd: string
  /** 会话临时目录，工作区写入白名单之一。 */
  temporary: string
  dataRoot: string
}

export type SandboxRunOptions = {
  cwd: string
  input?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  signal?: AbortSignal
  /** 单次 ExecutionGrant 例外路径，仅在本次进程启动参数末尾注入。 */
  grant?: SandboxGrantPaths
  onData: (chunk: Buffer) => void
}

export interface AccessSandboxOperations {
  readonly workspace: string
  run: (executable: string, args: string[], options: SandboxRunOptions) => Promise<{ exitCode: number }>
  startManaged: (
    executable: string,
    args: string[],
    options: Pick<SandboxRunOptions, 'cwd' | 'env' | 'onData'>,
  ) => Promise<ManagedProcess>
  stopAll: () => Promise<void>
  assertWritable: (target: string) => Promise<void>
  mkdir: (target: string, signal?: AbortSignal) => Promise<void>
  writeFile: (target: string, content: string, signal?: AbortSignal) => Promise<void>
}

export type SandboxLaunch = {
  executable: string
  args: string[]
  seccomp?: Buffer
  hiddenRoots?: string[]
  windows?: (executable: string, grant?: SandboxGrantPaths) => Promise<WindowsSandboxPolicy>
  prepare?: (grant?: SandboxGrantPaths) => Promise<{ args: string[]; files?: Buffer[] }>
}

export { assertSandboxWorkspace, pathsOverlap }

export function pathWithin(directory: string, file: string) {
  return containsCanonicalPath(path.resolve(directory), path.resolve(file))
}

function detectSandboxBackend(): SandboxBackend {
  if (process.platform === 'darwin') return 'seatbelt'
  if (process.platform === 'linux') return 'bwrap'
  if (process.platform === 'win32') return 'psec'
  return 'none'
}

/** macOS SBPL 遵循 last-match-wins；dataRoot 与公开目录必须放在 cwd 之前。 */
async function macSandboxProfile(
  { writable = true, cwd, temporary, dataRoot }: AccessSandboxOptions,
  grant?: SandboxGrantPaths,
) {
  const subpath = (directory: string) => `(subpath ${JSON.stringify(directory)})`
  const literal = (file: string) => `(literal ${JSON.stringify(file)})`
  const credentials = hostCredentialPaths(homedir(), 'darwin')
  const [credentialDirs, credentialFiles, readDirs, extraReads, extraWrites] = await Promise.all([
    expandSandboxPaths(credentials.directories),
    expandSandboxPaths(credentials.files),
    sandboxReadDirectories(dataRoot),
    resolveGrantTargets(grant?.extraReadPaths, dataRoot),
    resolveGrantTargets(grant?.extraWritePaths, dataRoot),
  ])
  const { gitHooksDir, gitConfigFile, envExemptFiles } = workspaceTamperPaths(cwd)
  const envRegex = `^${escapePosixEre(cwd)}/\\.env(\\..*)?$`
  const cwdAccess = writable ? 'file-read* file-write*' : 'file-read*'
  const rules = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    '(allow file-write* (literal "/dev/null"))',
    `(allow file-write* ${subpath(temporary)})`,
    // dataRoot 保护与公开子目录放行必须保持在 cwd 之前，避免阻断位于 dataRoot 内的独立/worktree 工作区。
    `(deny file-read* file-write* ${subpath(dataRoot)})`,
    ...readDirs.map((directory) => `(allow file-read* ${subpath(directory)})`),
    `(allow ${cwdAccess} ${subpath(cwd)})`,
    // 宿主机凭据与工作区敏感子路径必须在 cwd 之后覆盖。
    ...credentialDirs.map((directory) => `(deny file-read* file-write* ${subpath(directory)})`),
    ...credentialFiles.map((file) => `(deny file-read* file-write* ${literal(file)})`),
    `(deny file-write* ${subpath(gitHooksDir)} ${literal(gitConfigFile)})`,
    `(deny file-read* file-write* (regex ${JSON.stringify(envRegex)}))`,
    `(allow ${cwdAccess} ${envExemptFiles.map(literal).join(' ')})`,
    // 最末尾仅按单次 ExecutionGrant 动态追加例外路径。
    ...extraReads.map((target) => `(allow file-read* ${(target.isDirectory ? subpath : literal)(target.path)})`),
    ...extraWrites.map(
      (target) => `(allow file-read* file-write* ${(target.isDirectory ? subpath : literal)(target.path)})`,
    ),
  ]
  return rules.join('\n')
}

/** 通用路径校验、文件工具与子进程清理；平台后端只生成启动参数。 */
class SandboxProcess implements AccessSandboxOperations {
  private readonly running = new Set<() => void>()
  private readonly executions = new Set<Promise<unknown>>()
  private readonly managed = new Set<Promise<unknown>>()
  private stopGeneration = 0

  constructor(
    private readonly writable: boolean,
    private readonly cwd: string,
    private readonly temporary: string,
    private readonly launch: SandboxLaunch,
  ) {}

  /** 只读展示用的工作区路径。 */
  get workspace() {
    return this.cwd
  }

  private environment(env?: NodeJS.ProcessEnv) {
    const result = serviceProcessEnvironment(env)
    result.TMPDIR = this.temporary
    result.TMP = this.temporary
    result.TEMP = this.temporary
    if (!this.writable) {
      result.GIT_OPTIONAL_LOCKS = '0'
      result.GIT_PAGER = 'cat'
      result.PAGER = 'cat'
    }
    if (this.launch.seccomp) {
      delete result.WSL_INTEROP
      delete result.WSLENV
      delete result.LD_PRELOAD
      delete result.LD_LIBRARY_PATH
      result.PATH = (result.PATH ?? '/usr/bin:/bin')
        .split(path.delimiter)
        .filter((entry) => path.isAbsolute(entry) && !this.launch.hiddenRoots?.some((root) => pathWithin(root, entry)))
        .join(path.delimiter)
    }
    return result
  }

  private async invocation(cwd: string, grant?: SandboxGrantPaths) {
    const prepared = this.launch.prepare ? await this.launch.prepare(grant) : { args: [...this.launch.args] }
    if (!this.launch.seccomp) return { args: prepared.args, inputFiles: [] }
    prepared.args[prepared.args.indexOf('--chdir') + 1] = cwd
    // 挂载参数走 fd，避免大量共享文件超过 Linux argv 大小限制。fd 3 固定为 seccomp。
    const inputFiles = [this.launch.seccomp, ...(prepared.files ?? []), Buffer.from(`${prepared.args.join('\0')}\0`)]
    return { args: ['--args', String(inputFiles.length + 2)], inputFiles }
  }

  private async startWindows(
    executable: string,
    args: string[],
    options: { cwd: string; env?: NodeJS.ProcessEnv; grant?: SandboxGrantPaths },
  ) {
    const generation = this.stopGeneration
    const starting = (async () => {
      const child = await spawnWindowsProcess(executable, args, {
        cwd: await realpath(options.cwd),
        env: windowsSandboxEnvironment(this.temporary, options.env),
        sandbox: await this.launch.windows!(executable, options.grant),
      })
      if (generation !== this.stopGeneration) {
        await child.stop()
        throw new Error('受限进程启动已取消')
      }
      this.running.add(child.kill)
      this.executions.add(child.completion)
      void child.completion
        .finally(() => {
          this.running.delete(child.kill)
          this.executions.delete(child.completion)
        })
        .catch(() => {})
      return child
    })()
    this.executions.add(starting)
    try {
      return await starting
    } finally {
      this.executions.delete(starting)
    }
  }

  async startManaged(executable: string, args: string[], options: Pick<SandboxRunOptions, 'cwd' | 'env' | 'onData'>) {
    if (this.launch.windows) {
      const child = await this.startWindows(executable, args, options)
      child.stdin.on('error', () => {})
      child.stdin.end()
      child.stdout.on('data', options.onData)
      child.stderr.on('data', options.onData)
      return child
    }
    const generation = this.stopGeneration
    const starting = (async () => {
      const cwd = await realpath(options.cwd)
      const invocation = await this.invocation(cwd)
      if (generation !== this.stopGeneration) throw new Error('受限进程启动已取消')
      const child = await spawnManagedProcess(this.launch.executable, [...invocation.args, executable, ...args], {
        cwd,
        env: this.environment(options.env),
        onData: options.onData,
        inputFiles: invocation.inputFiles,
      })
      if (generation !== this.stopGeneration) {
        await child.stop()
        throw new Error('受限进程启动已取消')
      }
      this.running.add(child.kill)
      void child.completion.finally(() => this.running.delete(child.kill)).catch(() => {})
      this.managed.add(child.completion)
      void child.completion.finally(() => this.managed.delete(child.completion)).catch(() => {})
      return child
    })()
    this.executions.add(starting)
    try {
      return await starting
    } finally {
      this.executions.delete(starting)
    }
  }

  /** 在沙箱里运行进程；取消、超时和进程退出都会终止整个进程组。 */
  async run(executable: string, args: string[], options: SandboxRunOptions): Promise<{ exitCode: number }> {
    if (this.launch.windows) {
      if (options.signal?.aborted) throw new Error('aborted')
      const child = await this.startWindows(executable, args, options)
      let timedOut = false
      const kill = child.kill
      const timer = options.timeout
        ? setTimeout(() => {
            timedOut = true
            kill()
          }, options.timeout * 1000)
        : undefined
      options.signal?.addEventListener('abort', kill, { once: true })
      if (options.signal?.aborted) kill()
      child.stdout.on('data', options.onData)
      child.stderr.on('data', options.onData)
      child.stdin.on('error', () => {})
      child.stdin.end(options.input)
      try {
        const result = await child.completion
        if (options.signal?.aborted) throw new Error('aborted')
        if (timedOut) throw new Error(`timeout:${options.timeout}`)
        return { exitCode: result.exitCode ?? 1 }
      } finally {
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', kill)
      }
    }
    const generation = this.stopGeneration
    const execution = (async () => {
      const cwd = await realpath(options.cwd)
      const invocation = await this.invocation(cwd, options.grant)
      if (generation !== this.stopGeneration) throw new Error('受限进程启动已取消')
      return new Promise<{ exitCode: number }>((resolve, reject) => {
        if (options.signal?.aborted) return reject(new Error('aborted'))
        const env = this.environment(options.env)
        const child = spawn(this.launch.executable, [...invocation.args, executable, ...args], {
          cwd,
          env,
          detached: true,
          stdio: ['pipe', 'pipe', 'pipe', ...invocation.inputFiles.map(() => 'pipe' as const)],
        })
        invocation.inputFiles.forEach((data, index) => {
          const stream = child.stdio[index + 3] as import('node:stream').Writable
          stream.on('error', () => {})
          stream.end(data)
        })
        let timedOut = false
        const kill = () => {
          if (!child.pid) return
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code !== 'ESRCH') child.kill('SIGKILL')
          }
        }
        const abort = () => kill()
        const shutdown = () => kill()
        this.running.add(kill)
        const timer = options.timeout
          ? setTimeout(() => {
              timedOut = true
              kill()
            }, options.timeout * 1000)
          : undefined
        options.signal?.addEventListener('abort', abort, { once: true })
        process.once('exit', shutdown)
        child.stdout!.on('data', options.onData)
        child.stderr!.on('data', options.onData)
        child.stdin!.on('error', () => {
          // 启动失败或取消会关闭 stdin；错误由 error / close 统一返回。
        })
        child.stdin!.end(options.input)
        const cleanup = () => {
          clearTimeout(timer)
          options.signal?.removeEventListener('abort', abort)
          process.removeListener('exit', shutdown)
          this.running.delete(kill)
          kill()
        }
        child.once('error', (cause) => {
          cleanup()
          reject(cause)
        })
        child.once('exit', kill)
        child.once('close', (exitCode) => {
          cleanup()
          if (options.signal?.aborted) reject(new Error('aborted'))
          else if (timedOut) reject(new Error(`timeout:${options.timeout}`))
          else resolve({ exitCode: exitCode ?? 1 })
        })
      })
    })()
    this.executions.add(execution)
    void execution.finally(() => this.executions.delete(execution)).catch(() => {})
    return execution
  }

  async stopAll() {
    this.stopGeneration++
    for (const kill of this.running) kill()
    await Promise.allSettled([...this.executions, ...this.managed])
  }

  /** 写入白名单：会话工作区与临时目录；只读配置全部拒绝。 */
  async assertWritable(target: string) {
    if (!this.writable) throw new Error(`当前权限禁止修改本地文件：${target}`)
    const current = await resolvePotentialFile(target)
    if (!containsCanonicalPath(this.cwd, current) && !containsCanonicalPath(this.temporary, current))
      throw new Error(`当前权限不允许写入项目外路径：${target}`)
  }

  async mkdir(target: string, signal?: AbortSignal) {
    await this.assertWritable(target)
    if (this.launch.windows)
      return this.fileCommand(
        this.launch.executable,
        ['-e', 'require("node:fs").mkdirSync(process.argv[1],{recursive:true})', target],
        target,
        undefined,
        signal,
      )
    await this.fileCommand('/bin/mkdir', ['-p', target], target, undefined, signal)
  }

  async writeFile(target: string, content: string, signal?: AbortSignal) {
    await this.assertWritable(target)
    if (this.launch.windows)
      return this.fileCommand(
        this.launch.executable,
        ['-e', 'require("node:fs").writeFileSync(process.argv[1],require("node:fs").readFileSync(0))', target],
        target,
        content,
        signal,
      )
    await this.fileCommand('/usr/bin/tee', [target], target, content, signal)
  }

  private async fileCommand(
    executable: string,
    args: string[],
    target: string,
    content: string | undefined,
    signal?: AbortSignal,
  ) {
    let error = ''
    const result = await this.run(executable, args, {
      cwd: this.cwd,
      input: content,
      onData: (chunk) => {
        error = (error + chunk.toString()).slice(-4096)
      },
      timeout: 30,
      signal,
    })
    if (result.exitCode !== 0) throw new Error(error || `当前权限不允许写入路径：${target}`)
  }
}

export const AccessSandbox = {
  async create(options: AccessSandboxOptions): Promise<AccessSandboxOperations> {
    const cwd = await realpath(options.cwd)
    const temporary = await realpath(options.temporary)
    const dataRoot = await realpath(options.dataRoot)
    await assertSandboxWorkspace(cwd, dataRoot)
    if (pathsOverlap(dataRoot, temporary)) throw new Error('会话临时目录不能与应用数据目录重叠')
    const writable = options.writable !== false
    const resolved = { ...options, writable, cwd, temporary, dataRoot }
    let launch: SandboxLaunch
    if (process.platform === 'darwin') {
      await access('/usr/bin/sandbox-exec')
      launch = {
        executable: '/usr/bin/sandbox-exec',
        args: [],
        prepare: async (grant) => ({ args: ['-p', await macSandboxProfile(resolved, grant)] }),
      }
    } else if (process.platform === 'linux') {
      launch = await linuxSandboxLaunch(resolved)
    } else if (process.platform === 'win32') {
      await requireWindowsSandbox()
      launch = {
        executable: await windowsNodeExecutable(),
        args: [],
        windows: (executable, grant) => windowsSandboxPolicy(resolved, executable, grant),
      }
    } else throw new Error(`当前平台不支持受限权限：${process.platform}`)
    const sandbox = new SandboxProcess(writable, cwd, temporary, launch)
    let diagnostic = ''
    const result = await sandbox.run(
      process.platform === 'win32' ? launch.executable : '/usr/bin/true',
      process.platform === 'win32' ? ['-e', 'process.exit(0)'] : [],
      {
        cwd,
        onData: (chunk) => {
          diagnostic = (diagnostic + chunk.toString()).slice(-4096)
        },
        timeout: 5,
      },
    )
    if (result.exitCode !== 0)
      throw new Error(`沙箱启动检查失败（${result.exitCode}）：${diagnostic.trim() || '进程未返回诊断'}`)
    return sandbox
  },
}

/** 同时验证白名单写入、越界拒绝和 Linux socket 过滤，失败保留系统诊断。 */
export async function probeAccessSandbox(): Promise<SandboxCapability> {
  const backend = detectSandboxBackend()
  if (backend === 'none')
    return {
      supported: false,
      backend,
      credentialIsolation: false,
      reason: `当前平台不支持受限权限：${process.platform}`,
    }
  let directory: string | undefined
  let sandbox: AccessSandboxOperations | undefined
  let outside: string | undefined
  try {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pi-sandbox-probe-')))
    const cwd = path.join(directory, 'project')
    const temporary = path.join(directory, 'temporary')
    outside = await realpath(await mkdtemp(path.join(homedir(), '.pi-sandbox-probe-')))
    const dataRoot = path.join(directory, 'home')
    await Promise.all([mkdir(cwd), mkdir(temporary), mkdir(dataRoot)])
    await writeFile(path.join(outside, 'original'), 'original')
    sandbox = await AccessSandbox.create({
      writable: true,
      cwd,
      temporary,
      dataRoot,
    })
    await sandbox.writeFile(path.join(cwd, 'allowed'), 'allowed')
    if ((await readFile(path.join(cwd, 'allowed'), 'utf8')) !== 'allowed') throw new Error('工作区写入探测失败')
    let diagnostic = ''
    const run = (executable: string, args: string[]) =>
      sandbox!.run(executable, args, {
        cwd,
        timeout: 5,
        onData: (chunk) => {
          diagnostic = (diagnostic + chunk.toString()).slice(-4096)
        },
      })
    const denied = await run(
      process.platform === 'win32' ? await windowsNodeExecutable() : '/usr/bin/tee',
      process.platform === 'win32'
        ? ['-e', 'require("node:fs").writeFileSync(process.argv[1],"forbidden")', path.join(outside, 'original')]
        : [path.join(outside, 'original')],
    )
    if (denied.exitCode === 0 || (await readFile(path.join(outside, 'original'), 'utf8')) !== 'original')
      throw new Error('项目外写入未被隔离')
    if (process.platform === 'linux') {
      const socketProbe = await run(process.execPath, [
        '--input-type=module',
        '-e',
        `
        import assert from 'node:assert/strict'
        import net from 'node:net'
        import dgram from 'node:dgram'
        const denied = net.createConnection({ path: '/run/pi-sandbox-probe.sock' })
        await new Promise((resolve, reject) => {
          denied.once('connect', () => reject(new Error('AF_UNIX 未被隔离')))
          denied.once('error', (error) => {
            try { assert.equal(error.code, 'EPERM'); resolve() } catch (cause) { reject(cause) }
          })
        })
        const tcp = net.createServer()
        await new Promise((resolve, reject) => { tcp.once('error', reject); tcp.listen(0, '127.0.0.1', resolve) })
        await new Promise((resolve) => tcp.close(resolve))
        const udp = dgram.createSocket('udp4')
        await new Promise((resolve, reject) => { udp.once('error', reject); udp.bind(0, '127.0.0.1', resolve) })
        udp.close()
      `,
      ])
      if (socketProbe.exitCode !== 0) throw new Error(`socket 隔离探测失败：${diagnostic}`)
    }
    return { supported: true, backend, credentialIsolation: true }
  } catch (cause) {
    const diagnostic = cause instanceof Error ? cause.message : String(cause)
    const guidance =
      process.platform === 'linux'
        ? '请检查 bubblewrap、seccomp 和系统 namespace 策略后重启服务'
        : process.platform === 'win32'
          ? '请检查 Windows 更新与原生 PSEC 沙箱后重启服务'
          : '请检查 sandbox-exec 和系统沙箱策略后重启服务'
    return {
      supported: false,
      backend,
      credentialIsolation: false,
      reason: `受限权限不可用：${diagnostic}；${guidance}`,
    }
  } finally {
    await sandbox?.stopAll()
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {})
    if (outside) await rm(outside, { recursive: true, force: true }).catch(() => {})
  }
}
