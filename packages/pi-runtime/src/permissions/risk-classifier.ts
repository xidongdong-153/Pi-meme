import { realpathSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { PermissionRiskLevel } from '@pi-meme/contracts/permissions'
import { resolvePotentialFile } from '../sdk/private-host-files'
import {
  HOST_CREDENTIAL_DIRECTORIES,
  HOST_CREDENTIAL_FILES,
  MAC_HOST_CREDENTIAL_DIRECTORIES,
  isWorkspaceEnvFile,
} from '../sdk/sensitive-paths'
import type { ParsedCommand, ParsedCommandSegment } from './command-parser'

export type RiskFinding = {
  category:
    | 'catastrophic_command'
    | 'destructive_command'
    | 'workspace_escape_read'
    | 'workspace_escape_write'
    | 'sensitive_config_write'
    | 'sensitive_read'
    | 'outbound_channel'
    | 'sensitive_tainted_egress'
    | 'browser_upload'
    | 'unparsed_shell'
    | 'degraded_shell'
  riskLevel: PermissionRiskLevel
  reason: string
  hardDeny?: boolean
  taintsTurn?: boolean
  sensitiveTainted?: boolean
  exactTarget?: string
}

const FORK_BOMB_PATTERN = /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/
const MKFS_PATTERN = /^mkfs(?:\.[\w+-]+)?$/i
const DD_DISK_TARGET = /^of=\/dev\/(?:r?disk\d+|sd[a-z]\d*|nvme\d+n\d+)$/i
const RM_CATASTROPHIC_TARGETS = new Set(['/', '/*', '~', '~/*', '$HOME', '$HOME/*', '$' + '{HOME}', '$' + '{HOME}/*'])
const WIN_REMOVE_CATASTROPHIC_TARGETS = new Set(['~', '~/*', '~\\', '~\\*', '$env:userprofile', '$env:userprofile\\*'])

const PRIVILEGED_COMMANDS = new Set(['sudo', 'su', 'doas', 'launchctl', 'systemctl'])
const OUTBOUND_COMMANDS = new Set([
  'curl',
  'wget',
  'nc',
  'netcat',
  'ncat',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'gh',
  'dig',
  'nslookup',
])
const SENSITIVE_READ_COMMANDS = new Set([
  'cat',
  'head',
  'tail',
  'less',
  'more',
  'grep',
  'rg',
  'awk',
  'sed',
  'base64',
  'xxd',
  'od',
  'hexdump',
  'cp',
  'scp',
  'rsync',
  'curl',
  'tar',
  'zip',
  'python',
  'python3',
  'node',
])

const SENSITIVE_FILE_SUFFIX_PATTERNS = [/\.pem$/i, /\.key$/i, /id_rsa/i, /id_ed25519/i, /id_ecdsa/i]
const SENSITIVE_CONFIG_FILENAMES = new Set(['hooks.json', 'mcp.json', 'mcp_config.json'])
const SENSITIVE_WORKSPACE_CONFIGS = [
  '.git/hooks',
  '.git/config',
  '.npmrc',
  '.pi/mcp.json',
  '.vscode/tasks.json',
  '.vscode/settings.json',
  'hooks.json',
]
const HOST_RC_FILES = ['.zshrc', '.zprofile', '.bashrc', '.bash_profile', '.profile', '.gitconfig']
const POSIX_SYSTEM_ROOTS = [
  '/etc',
  '/private/etc',
  '/usr',
  '/system',
  '/library',
  '/bin',
  '/sbin',
  '/boot',
  '/dev',
  '/proc',
  '/sys',
  '/root',
  '/applications',
]
const WINDOWS_SYSTEM_ROOTS = ['c:/windows', 'c:/program files', 'c:/program files (x86)', 'c:/programdata']

const RISK_RANK: Record<PermissionRiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
}

export function maxRiskLevel(a: PermissionRiskLevel, b: PermissionRiskLevel): PermissionRiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b
}

function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').normalize('NFC').toLowerCase()
}

function canonicalSyncPath(target: string): string {
  const resolved = path.resolve(target)
  try {
    return realpathSync(resolved)
  } catch {
    const parent = path.dirname(resolved)
    if (parent !== resolved) {
      try {
        return path.join(realpathSync(parent), path.basename(resolved))
      } catch {
        // Fall through to resolved path when parent also does not exist
      }
    }
    return resolved
  }
}

function isWithinNormalized(parent: string, child: string): boolean {
  const p = normalizePath(canonicalSyncPath(parent)).replace(/\/+$/, '')
  const c = normalizePath(canonicalSyncPath(child)).replace(/\/+$/, '')
  return c === p || c.startsWith(`${p}/`)
}

function expandHomeAlias(target: string, home = homedir()): string {
  if (target === '~') return home
  if (target.startsWith('~/') || target.startsWith('~\\')) return path.join(home, target.slice(2))
  if (target.startsWith('$HOME/')) return path.join(home, target.slice(6))
  if (target.startsWith('$' + '{HOME}/')) return path.join(home, target.slice(8))
  return target
}

function isSensitiveCredentialPath(filePath: string, home = homedir()): boolean {
  const expanded = expandHomeAlias(filePath, home)
  const norm = normalizePath(expanded)
  const normHome = normalizePath(path.resolve(home)).replace(/\/+$/, '')

  for (const dir of [...HOST_CREDENTIAL_DIRECTORIES, ...MAC_HOST_CREDENTIAL_DIRECTORIES]) {
    const full = `${normHome}/${dir.toLowerCase()}`
    if (norm === full || norm.startsWith(`${full}/`)) return true
  }
  for (const file of HOST_CREDENTIAL_FILES) {
    const full = `${normHome}/${file.toLowerCase()}`
    if (norm === full || norm.startsWith(`${full}/`)) return true
  }

  const base = path.posix.basename(norm)
  if (isWorkspaceEnvFile(base)) return true
  if (SENSITIVE_FILE_SUFFIX_PATTERNS.some((pattern) => pattern.test(base))) return true
  return false
}

export function isSensitiveFilePath(filePath: string, cwd?: string, home = homedir()): boolean {
  if (isSensitiveCredentialPath(filePath, home)) return true
  if (cwd && !path.isAbsolute(filePath)) {
    const resolved = path.resolve(cwd, expandHomeAlias(filePath, home))
    if (isSensitiveCredentialPath(resolved, home)) return true
  }
  return false
}

export function isSensitiveConfigWritePath(filePath: string, cwd: string, home = homedir()): boolean {
  const expanded = expandHomeAlias(filePath, home)
  const resolved = path.resolve(cwd, expanded)
  const normResolved = normalizePath(resolved)
  const normCwd = normalizePath(path.resolve(cwd)).replace(/\/+$/, '')
  const normHome = normalizePath(path.resolve(home)).replace(/\/+$/, '')

  const base = path.posix.basename(normResolved)
  if (isWorkspaceEnvFile(base) || SENSITIVE_CONFIG_FILENAMES.has(base) || /^mcp(?:[_.-].*)?\.json$/i.test(base)) {
    return true
  }

  for (const rel of SENSITIVE_WORKSPACE_CONFIGS) {
    const full = `${normCwd}/${rel.toLowerCase()}`
    if (normResolved === full || normResolved.startsWith(`${full}/`)) return true
  }

  for (const rc of HOST_RC_FILES) {
    if (normResolved === `${normHome}/${rc.toLowerCase()}`) return true
  }
  const sshDir = `${normHome}/.ssh`
  if (normResolved === sshDir || normResolved.startsWith(`${sshDir}/`)) return true
  return false
}

export function isOutsideWriteRoot(filePath: string, cwd: string, temporary?: string, sandboxActive = true): boolean {
  const expanded = expandHomeAlias(filePath)
  const resolved = path.resolve(cwd, expanded)
  if (isWithinNormalized(cwd, resolved)) return false
  if (sandboxActive && temporary && isWithinNormalized(temporary, resolved)) return false
  return true
}

function hasHiddenPathSegment(resolvedPath: string): boolean {
  const segments = normalizePath(resolvedPath).split('/')
  return segments.some((segment) => segment.length > 1 && segment.startsWith('.') && segment !== '..')
}

function isSystemDirectoryPath(resolvedPath: string): boolean {
  const norm = normalizePath(resolvedPath).replace(/\/+$/, '')
  const dynamicWinRoots = [
    process.env.SystemRoot,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.ProgramData,
  ]
    .filter((entry): entry is string => Boolean(entry))
    .map((entry) => normalizePath(path.resolve(entry)).replace(/\/+$/, ''))
  for (const root of [...POSIX_SYSTEM_ROOTS, ...WINDOWS_SYSTEM_ROOTS, ...dynamicWinRoots]) {
    if (norm === root || norm.startsWith(`${root}/`)) return true
  }
  return false
}

function inspectSensitiveOrSystemOutsidePath(
  resolvedPath: string,
  cwd: string,
  options: { dataRoot?: string; home?: string } = {},
): { sensitive: boolean; reason?: string } {
  const home = options.home ?? homedir()
  if (options.dataRoot && isWithinNormalized(options.dataRoot, resolvedPath)) {
    return { sensitive: true, reason: `路径位于应用私有数据目录内：${resolvedPath}` }
  }
  if (isSensitiveFilePath(resolvedPath, cwd, home)) {
    return { sensitive: true, reason: `涉及敏感凭据或环境变量文件：${resolvedPath}` }
  }
  if (isSensitiveConfigWritePath(resolvedPath, cwd, home)) {
    return { sensitive: true, reason: `涉及敏感配置文件：${resolvedPath}` }
  }
  if (isSystemDirectoryPath(resolvedPath)) {
    return { sensitive: true, reason: `路径位于系统目录内：${resolvedPath}` }
  }
  if (hasHiddenPathSegment(resolvedPath)) {
    return { sensitive: true, reason: `路径包含隐藏目录或隐藏配置文件：${resolvedPath}` }
  }
  return { sensitive: false }
}

async function hasGitAncestor(startDir: string): Promise<boolean> {
  let current = path.resolve(startDir)
  while (true) {
    try {
      await lstat(path.join(current, '.git'))
      return true
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'EACCES') return false
    }
    const parent = path.dirname(current)
    if (parent === current) return false
    current = parent
  }
}

export function classifyOutsideReadSafety(
  filePath: string,
  options: { cwd: string; dataRoot?: string; home?: string },
): { safe: boolean; reason?: string } {
  const home = options.home ?? homedir()
  const resolved = path.resolve(options.cwd, expandHomeAlias(filePath, home))
  const check = inspectSensitiveOrSystemOutsidePath(resolved, options.cwd, options)
  if (check.sensitive) {
    return { safe: false, reason: check.reason }
  }
  return { safe: true }
}

export async function classifyOutsideWriteSafety(
  filePath: string,
  options: { cwd: string; dataRoot?: string; home?: string },
): Promise<{ decision: 'allow' | 'ask'; reason: string }> {
  const home = options.home ?? homedir()
  const resolved = path.resolve(options.cwd, expandHomeAlias(filePath, home))
  const initialCheck = inspectSensitiveOrSystemOutsidePath(resolved, options.cwd, options)
  if (initialCheck.sensitive) {
    return { decision: 'ask', reason: initialCheck.reason ?? `敏感或系统路径写入需确认：${filePath}` }
  }

  let canonical = resolved
  try {
    canonical = await resolvePotentialFile(resolved)
  } catch {
    canonical = resolved
  }
  if (canonical !== resolved) {
    const canonicalCheck = inspectSensitiveOrSystemOutsidePath(canonical, options.cwd, options)
    if (canonicalCheck.sensitive) {
      return { decision: 'ask', reason: canonicalCheck.reason ?? `符号链接指向敏感或系统路径：${filePath}` }
    }
  }

  try {
    const stat = await lstat(canonical)
    const realTarget = stat.isSymbolicLink() ? await realpath(canonical) : canonical
    const realCheck = inspectSensitiveOrSystemOutsidePath(realTarget, options.cwd, options)
    if (realCheck.sensitive) {
      return { decision: 'ask', reason: realCheck.reason ?? `敏感或系统路径写入需确认：${filePath}` }
    }
    const inGitRepo = await hasGitAncestor(stat.isDirectory() ? realTarget : path.dirname(realTarget))
    if (inGitRepo) {
      return { decision: 'allow', reason: '自动权限放行其他 Git 仓库内的可回滚编辑' }
    }
    return { decision: 'ask', reason: `覆盖非版本控制目录中的已有文件需确认：${filePath}` }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
      return { decision: 'allow', reason: '自动权限放行安全路径的非覆盖新建文件' }
    }
    return { decision: 'ask', reason: `无法确认工作区外目标文件状态，需人工确认：${filePath}` }
  }
}

function classifyRmSegment(segment: ParsedCommandSegment): RiskFinding | undefined {
  const exec = segment.executable
  if (exec !== 'rm') return undefined
  let recursive = false
  let force = false
  let afterDoubleDash = false
  const targets: string[] = []
  for (const arg of segment.args) {
    if (!afterDoubleDash && arg === '--') {
      afterDoubleDash = true
      continue
    }
    if (!afterDoubleDash && arg.startsWith('--')) {
      if (arg === '--recursive') recursive = true
      else if (arg === '--force') force = true
      continue
    }
    if (!afterDoubleDash && arg.startsWith('-') && arg.length > 1) {
      const flags = arg.slice(1)
      if (flags.includes('r') || flags.includes('R')) recursive = true
      if (flags.includes('f')) force = true
      continue
    }
    targets.push(arg)
  }
  if (recursive && force && targets.some((t) => RM_CATASTROPHIC_TARGETS.has(t))) {
    return {
      category: 'catastrophic_command',
      riskLevel: 'critical',
      reason: '检测到针对根目录或主目录的递归强删命令',
      hardDeny: true,
    }
  }
  if (recursive || force) {
    return {
      category: 'destructive_command',
      riskLevel: 'high',
      reason: `破坏性删除命令（rm ${recursive ? '-r' : ''}${force ? ' -f' : ''}）`,
    }
  }
  return undefined
}

function classifyWinRemoveSegment(segment: ParsedCommandSegment): RiskFinding | undefined {
  if (segment.executable !== 'remove-item') return undefined
  let recursive = false
  let force = false
  const targets: string[] = []
  for (const arg of segment.args) {
    const lower = arg.toLowerCase()
    if (lower === '-recurse') recursive = true
    else if (lower === '-force') force = true
    else if (!lower.startsWith('-')) targets.push(lower)
  }
  if (recursive && force && targets.some((t) => WIN_REMOVE_CATASTROPHIC_TARGETS.has(t) || /^[a-z]:\\\*?$/.test(t))) {
    return {
      category: 'catastrophic_command',
      riskLevel: 'critical',
      reason: '检测到针对盘符或用户主目录的递归强删命令',
      hardDeny: true,
    }
  }
  if (recursive || force) {
    return {
      category: 'destructive_command',
      riskLevel: 'high',
      reason: '破坏性 PowerShell 删除命令（Remove-Item）',
    }
  }
  return undefined
}

function checkSqlDestructive(raw: string): RiskFinding | undefined {
  if (/\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA|INDEX)|TRUNCATE\s+(?:TABLE\s+)?\w+)\b/i.test(raw)) {
    return {
      category: 'destructive_command',
      riskLevel: 'critical',
      reason: '检测到 SQL 破坏性语句（DROP / TRUNCATE）',
    }
  }
  if (/\bDELETE\s+FROM\s+[`"'[\w.]+\s*(?:;|$|["'])/i.test(raw) && !/\bWHERE\b/i.test(raw)) {
    return {
      category: 'destructive_command',
      riskLevel: 'high',
      reason: '检测到无 WHERE 条件的 SQL DELETE 语句',
    }
  }
  return undefined
}

function segmentMentionsSensitiveSource(segment: ParsedCommandSegment, cwd?: string): boolean {
  const exec = segment.executable
  if (exec === 'env' || exec === 'printenv' || (!exec && segment.wrappersStripped.includes('env'))) return true
  if (exec === 'export' && segment.args.includes('-p')) return true
  if (exec === 'set' && segment.args.length === 0) return true
  if (SENSITIVE_READ_COMMANDS.has(exec) || segment.raw.includes('.env') || segment.raw.includes('.ssh')) {
    for (const arg of segment.args) {
      if (arg.startsWith('-')) continue
      const candidate = arg.startsWith('@') ? arg.slice(1) : arg
      if (isSensitiveFilePath(candidate, cwd)) return true
    }
    if (
      /(?:~|\$home|\$\{home\})\/(?:\.ssh|\.aws|\.gnupg|\.kube|\.git-credentials|\.netrc|\.pypirc|\.npmrc|\.docker\/config\.json|\.config\/gh|library\/keychains)/i.test(
        segment.raw,
      )
    ) {
      return true
    }
    if (/(?:^|[\s/'"])\.env(?:\.(?!example\b|sample\b|template\b)[\w.-]+)?(?:$|[\s'"/;])/i.test(segment.raw)) {
      return true
    }
  }
  return false
}

const GIT_GLOBAL_VALUE_FLAGS = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--exec-path',
  '--attr-source',
])

function extractGitSubcommand(args: readonly string[]): { sub?: string; rest: string[] } {
  let i = 0
  while (i < args.length) {
    const arg = args[i]!
    if (arg === '--') {
      i += 1
      break
    }
    if (!arg.startsWith('-') || arg === '-') {
      return { sub: arg, rest: args.slice(i + 1) }
    }
    if (GIT_GLOBAL_VALUE_FLAGS.has(arg)) {
      i += 2
      continue
    }
    if ((arg.startsWith('-C') || arg.startsWith('-c')) && arg.length > 2) {
      i += 1
      continue
    }
    // Any --flag=value or boolean global flag (e.g. --no-pager, -p, --bare, --no-optional-locks)
    i += 1
  }
  return { sub: args[i], rest: i < args.length ? args.slice(i + 1) : [] }
}

const PNPM_GLOBAL_VALUE_FLAGS = new Set([
  '-C',
  '--dir',
  '-F',
  '--filter',
  '--filter-prod',
  '--test-pattern',
  '--changed-files-ignore-pattern',
  '--config',
  '--reporter',
  '--loglevel',
  '--registry',
  '--store-dir',
  '--access',
  '--tag',
  '--otp',
  '--scope',
])

const NPM_GLOBAL_VALUE_FLAGS = new Set([
  '-C',
  '--prefix',
  '-w',
  '--workspace',
  '--registry',
  '--access',
  '--tag',
  '--otp',
  '--loglevel',
  '--userconfig',
  '--cache',
  '--location',
  '--scope',
])

const YARN_GLOBAL_VALUE_FLAGS = new Set([
  '--cwd',
  '--registry',
  '--access',
  '--tag',
  '--otp',
  '--modules-folder',
  '--cache-folder',
  '--network-concurrency',
  '--scope',
])

const CARGO_GLOBAL_VALUE_FLAGS = new Set(['--manifest-path', '--target-dir', '--config', '-C', '--color'])
const UV_GLOBAL_VALUE_FLAGS = new Set(['--directory', '--project', '--config-file', '--cache-dir', '--python'])
const PIP_GLOBAL_VALUE_FLAGS = new Set(['--proxy', '--retries', '--timeout', '--cache-dir', '--python'])

function extractToolSubcommand(exec: string, args: readonly string[]): { sub?: string; rest: string[] } {
  const valueFlags =
    exec === 'pnpm'
      ? PNPM_GLOBAL_VALUE_FLAGS
      : exec === 'npm'
        ? NPM_GLOBAL_VALUE_FLAGS
        : exec === 'yarn'
          ? YARN_GLOBAL_VALUE_FLAGS
          : exec === 'cargo'
            ? CARGO_GLOBAL_VALUE_FLAGS
            : exec === 'uv'
              ? UV_GLOBAL_VALUE_FLAGS
              : exec === 'pip' || exec === 'pip3'
                ? PIP_GLOBAL_VALUE_FLAGS
                : undefined

  let i = 0
  while (i < args.length) {
    const arg = args[i]!
    if (arg === '--') {
      i += 1
      break
    }
    if (!arg.startsWith('-') || arg === '-') {
      return { sub: arg, rest: args.slice(i + 1) }
    }
    if (arg.includes('=')) {
      i += 1
      continue
    }
    if (valueFlags?.has(arg)) {
      i += 2
      continue
    }
    i += 1
  }
  return { sub: args[i], rest: i < args.length ? args.slice(i + 1) : [] }
}

const YARN_FOREACH_VALUE_FLAGS = new Set(['--from', '--include', '--exclude', '--since', '-j', '--jobs'])

function unwrapYarnSubcommand(args: readonly string[]): { sub?: string; npmSub?: string; rest: string[] } {
  let current = extractToolSubcommand('yarn', args)
  for (let depth = 0; depth < 3; depth += 1) {
    if (current.sub === 'workspace') {
      // `yarn workspace <pkg> <command...>`
      if (current.rest.length < 2) return { sub: current.sub, rest: current.rest }
      current = extractToolSubcommand('yarn', current.rest.slice(1))
      continue
    }
    if (current.sub === 'workspaces' && current.rest[0] === 'foreach') {
      // `yarn workspaces foreach [flags...] <command...>`
      let i = 1
      while (i < current.rest.length) {
        const arg = current.rest[i]!
        if (arg === '--') {
          i += 1
          break
        }
        if (!arg.startsWith('-') || arg === '-') break
        if (arg.includes('=')) {
          i += 1
          continue
        }
        if (YARN_FOREACH_VALUE_FLAGS.has(arg)) {
          i += 2
          continue
        }
        i += 1
      }
      current = extractToolSubcommand('yarn', current.rest.slice(i))
      continue
    }
    break
  }
  if (current.sub === 'npm') {
    const inner = extractToolSubcommand('yarn', current.rest)
    return { sub: 'npm', npmSub: inner.sub, rest: inner.rest }
  }
  return current
}

function unwrapPnpmSubcommand(args: readonly string[]): { sub?: string; rest: string[] } {
  const current = extractToolSubcommand('pnpm', args)
  if (current.sub === 'recursive' || current.sub === 'multi' || current.sub === 'm') {
    return extractToolSubcommand('pnpm', current.rest)
  }
  return current
}

const REGISTRY_MUTATION_SUBCOMMANDS = new Set([
  'publish',
  'unpublish',
  'deprecate',
  'dist-tag',
  'owner',
  'access',
  'token',
  'login',
  'adduser',
  'logout',
])
const YARN_NPM_SAFE_READONLY_SUBCOMMANDS = new Set(['info', 'audit', 'whoami'])

const PNPM_OUTBOUND_SUBCOMMANDS = new Set([
  'install',
  'i',
  'add',
  'update',
  'up',
  'fetch',
  'view',
  'info',
  'outdated',
  'audit',
  'dlx',
  'create',
])
const NPM_OUTBOUND_SUBCOMMANDS = new Set([
  'install',
  'i',
  'ci',
  'add',
  'update',
  'up',
  'view',
  'info',
  'outdated',
  'audit',
  'exec',
  'create',
])
const YARN_OUTBOUND_SUBCOMMANDS = new Set([
  'install',
  'add',
  'up',
  'upgrade',
  'info',
  'outdated',
  'audit',
  'dlx',
  'create',
])
const PIP_OUTBOUND_SUBCOMMANDS = new Set(['install', 'download', 'search', 'index', 'upload'])
const CARGO_OUTBOUND_SUBCOMMANDS = new Set(['publish', 'yank', 'fetch', 'install', 'update', 'add', 'search', 'login'])

function isOutboundSegment(segment: ParsedCommandSegment): { outbound: boolean; reason?: string } {
  const exec = segment.executable
  if (OUTBOUND_COMMANDS.has(exec)) {
    if ((exec === 'dig' || exec === 'nslookup') && segment.args.some((a) => a.length > 48)) {
      return { outbound: true, reason: `${exec} 含异常长域名查询，疑似 DNS 外发` }
    }
    return { outbound: true, reason: `外发/网络命令（${exec}）` }
  }
  if (exec === 'git') {
    const { sub, rest } = extractGitSubcommand(segment.args)
    if (sub === 'push') {
      return { outbound: true, reason: 'git push 将代码推送至远端仓库' }
    }
    if (sub === 'fetch' || sub === 'pull' || sub === 'clone' || sub === 'ls-remote') {
      return { outbound: true, reason: `git ${sub} 将访问远端仓库` }
    }
    if (sub === 'submodule' && (rest[0] === 'update' || rest[0] === 'add')) {
      return { outbound: true, reason: `git submodule ${rest[0]} 将访问远端仓库` }
    }
  }
  if (exec === 'yarn') {
    const { sub, npmSub } = unwrapYarnSubcommand(segment.args)
    if (sub === 'npm') {
      const action = npmSub ?? 'npm'
      if (npmSub && (REGISTRY_MUTATION_SUBCOMMANDS.has(npmSub) || npmSub === 'tag')) {
        return { outbound: true, reason: `yarn npm ${npmSub} 将向远端包仓库执行不可逆变更` }
      }
      return { outbound: true, reason: `yarn npm ${action} 将访问远端包仓库` }
    }
    if (sub && REGISTRY_MUTATION_SUBCOMMANDS.has(sub)) {
      return { outbound: true, reason: `yarn ${sub} 将向远端包仓库执行不可逆变更` }
    }
    if (sub && YARN_OUTBOUND_SUBCOMMANDS.has(sub)) {
      return { outbound: true, reason: `yarn ${sub} 将访问远端包仓库` }
    }
  }
  if (exec === 'npm' || exec === 'pnpm') {
    const { sub } = exec === 'pnpm' ? unwrapPnpmSubcommand(segment.args) : extractToolSubcommand(exec, segment.args)
    if (sub && REGISTRY_MUTATION_SUBCOMMANDS.has(sub)) {
      return { outbound: true, reason: `${exec} ${sub} 将向远端包仓库执行不可逆变更` }
    }
    const outboundSet = exec === 'pnpm' ? PNPM_OUTBOUND_SUBCOMMANDS : NPM_OUTBOUND_SUBCOMMANDS
    if (sub && outboundSet.has(sub)) {
      return { outbound: true, reason: `${exec} ${sub} 将访问远端包仓库` }
    }
  }
  if (exec === 'pip' || exec === 'pip3') {
    const { sub } = extractToolSubcommand(exec, segment.args)
    if (sub && PIP_OUTBOUND_SUBCOMMANDS.has(sub)) {
      return { outbound: true, reason: `${exec} ${sub} 将访问远端包仓库` }
    }
  }
  if (exec === 'uv') {
    const { sub, rest } = extractToolSubcommand(exec, segment.args)
    if (sub === 'publish') {
      return { outbound: true, reason: 'uv publish 发布包至远端仓库' }
    }
    if (sub === 'sync' || sub === 'lock' || sub === 'add') {
      return { outbound: true, reason: `uv ${sub} 将访问远端包仓库` }
    }
    if (sub === 'pip' && rest[0] && ['install', 'download', 'compile', 'sync'].includes(rest[0])) {
      return { outbound: true, reason: `uv pip ${rest[0]} 将访问远端包仓库` }
    }
  }
  if (exec === 'cargo') {
    const { sub } = extractToolSubcommand(exec, segment.args)
    if (sub === 'publish') {
      return { outbound: true, reason: 'cargo publish 发布包至远端仓库' }
    }
    if (sub && CARGO_OUTBOUND_SUBCOMMANDS.has(sub)) {
      return { outbound: true, reason: `cargo ${sub} 将访问远端仓库` }
    }
  }
  if (exec === 'go') {
    const [sub, second] = segment.args
    if (sub === 'get' || sub === 'install' || (sub === 'mod' && (second === 'download' || second === 'tidy'))) {
      return { outbound: true, reason: `go ${sub}${second ? ` ${second}` : ''} 将访问远端模块仓库` }
    }
  }
  if (
    (exec === 'python' || exec === 'python3' || exec === 'node' || exec === 'bun' || exec === 'deno') &&
    /\b(?:fetch\s*\(|http\.request|https\.request|urllib|requests\.|axios\.|net\.connect)\b/i.test(
      segment.args.join(' '),
    )
  ) {
    return { outbound: true, reason: `${exec} 内联网络请求调用` }
  }
  return { outbound: false }
}

function classifySegment(segment: ParsedCommandSegment, cwd?: string): RiskFinding[] {
  const findings: RiskFinding[] = []
  const exec = segment.executable
  const args = segment.args
  const joined = args.join(' ')

  if (MKFS_PATTERN.test(exec) || exec === 'format-volume' || exec === 'diskpart') {
    findings.push({
      category: 'catastrophic_command',
      riskLevel: 'critical',
      reason: `检测到磁盘格式化命令（${exec}）`,
      hardDeny: true,
    })
  }
  if (exec === 'dd' && args.some((a) => DD_DISK_TARGET.test(a))) {
    findings.push({
      category: 'catastrophic_command',
      riskLevel: 'critical',
      reason: '检测到直写块设备命令（dd of=/dev/disk*）',
      hardDeny: true,
    })
  }

  const rmFinding = classifyRmSegment(segment)
  if (rmFinding) findings.push(rmFinding)
  const winRmFinding = classifyWinRemoveSegment(segment)
  if (winRmFinding) findings.push(winRmFinding)

  if (exec === 'shred') {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: '破坏性文件粉碎命令（shred）' })
  }
  if (exec === 'find' && args.includes('-delete')) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'find -delete 批量删除文件' })
  }
  if (exec === 'git') {
    const { sub, rest } = extractGitSubcommand(args)
    if (sub === 'reset' && rest.includes('--hard')) {
      findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'git reset --hard 将丢弃未提交更改' })
    } else if (sub === 'clean' && rest.some((a) => a.startsWith('-') && a.includes('f'))) {
      findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'git clean -f 将永久删除未追踪文件' })
    } else if (
      sub === 'push' &&
      rest.some(
        (a) => a === '-f' || a === '--force' || a === '--force-with-lease' || a.startsWith('--force-with-lease='),
      )
    ) {
      findings.push({
        category: 'destructive_command',
        riskLevel: 'high',
        reason: 'git push --force 将覆盖远端分支历史',
      })
    } else if (sub === 'branch' && rest.includes('-D')) {
      findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'git branch -D 强制删除分支' })
    }
  }
  if (exec === 'prisma' && args[0] === 'migrate' && args[1] === 'reset') {
    findings.push({
      category: 'destructive_command',
      riskLevel: 'critical',
      reason: 'prisma migrate reset 将清空数据库',
    })
  }
  if (
    exec === 'docker' &&
    ((args[0] === 'system' && args[1] === 'prune') || (args[0] === 'volume' && args[1] === 'prune'))
  ) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'docker prune 将清理系统或数据卷资源' })
  }
  if (exec === 'kubectl' && args[0] === 'delete') {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'kubectl delete 将删除集群资源' })
  }
  if (exec === 'terraform' && args[0] === 'destroy') {
    findings.push({
      category: 'destructive_command',
      riskLevel: 'critical',
      reason: 'terraform destroy 将销毁基础设施',
    })
  }
  if (exec === 'helm' && args[0] === 'uninstall') {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'helm uninstall 将卸载集群发行版' })
  }
  if (PRIVILEGED_COMMANDS.has(exec)) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: `特权或系统级命令（${exec}）` })
  }
  if (exec === 'chmod' && args.includes('-R') && /777/.test(joined)) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'chmod -R 777 递归放开全量权限' })
  }
  if (exec === 'chown' && args.includes('-R')) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'chown -R 递归修改文件归属' })
  }
  if (
    (exec === 'kill' || exec === 'pkill' || exec === 'killall') &&
    args.some((a) => a === '-9' || a === '-KILL' || a === '-SIGKILL')
  ) {
    findings.push({ category: 'destructive_command', riskLevel: 'high', reason: `${exec} -9 强制终止进程` })
  }

  // Redirections pointing to sensitive configs or outside workspace
  for (const redir of segment.redirects) {
    if (redir.operator.includes('>') && redir.target && !redir.target.startsWith('&')) {
      if (cwd && (isSensitiveConfigWritePath(redir.target, cwd) || isOutsideWriteRoot(redir.target, cwd))) {
        findings.push({
          category: isSensitiveConfigWritePath(redir.target, cwd) ? 'sensitive_config_write' : 'workspace_escape_write',
          riskLevel: 'high',
          reason: `重定向写入敏感或工作区外路径（${redir.target}）`,
          exactTarget: redir.target,
        })
      }
    }
  }

  const sql = checkSqlDestructive(segment.raw)
  if (sql) findings.push(sql)

  if (segmentMentionsSensitiveSource(segment, cwd)) {
    findings.push({
      category: 'sensitive_read',
      riskLevel: 'high',
      reason: '命令可能读取本地敏感凭据或环境变量',
      taintsTurn: true,
    })
  }

  const outbound = isOutboundSegment(segment)
  if (outbound.outbound) {
    findings.push({
      category: 'outbound_channel',
      riskLevel: 'medium',
      reason: outbound.reason ?? '检测到外发或网络命令',
    })
  }

  if (
    segment.degradations.has('powershell_or_cmd') &&
    /\b(?:iex|Invoke-Expression)\b|-(?:e|ec|enc|EncodedCommand)\b/i.test(segment.raw)
  ) {
    findings.push({
      category: 'destructive_command',
      riskLevel: 'high',
      reason: 'PowerShell 编码或动态执行指令',
    })
  }

  return findings
}

export function classifyShellRisk(
  parsed: ParsedCommand,
  options: { cwd?: string; turnSensitiveTainted?: boolean } = {},
): RiskFinding[] {
  const findings: RiskFinding[] = []
  if (FORK_BOMB_PATTERN.test(parsed.raw)) {
    findings.push({
      category: 'catastrophic_command',
      riskLevel: 'critical',
      reason: '检测到 fork bomb 毁灭性命令',
      hardDeny: true,
    })
  }
  if (parsed.unparsed) {
    findings.push({
      category: 'unparsed_shell',
      riskLevel: 'high',
      reason: parsed.parseError ?? '复杂或未闭合 Shell 语法，需人工确认',
    })
  }
  for (const segment of parsed.segments) {
    findings.push(...classifySegment(segment, options.cwd))
  }
  if (
    parsed.degradations.has('powershell_or_cmd') &&
    (/\b(?:iex|Invoke-Expression)\b|(?:^|\s)-(?:ec|enc|EncodedCommand)\b/i.test(parsed.raw) ||
      parsed.segments.some((seg) => seg.degradations.has('powershell_or_cmd') && seg.args.some((a) => /^-e$/i.test(a))))
  ) {
    findings.push({
      category: 'destructive_command',
      riskLevel: 'high',
      reason: 'PowerShell 编码或动态执行指令',
    })
  }
  if (parsed.degradations.size > 0 && !findings.some((f) => f.category === 'unparsed_shell')) {
    findings.push({
      category: 'degraded_shell',
      riskLevel: findings.some((f) => f.riskLevel === 'high' || f.riskLevel === 'critical') ? 'high' : 'medium',
      reason: parsed.reasons[0] ?? '命令命中精确匹配降级规则',
    })
  }

  // Turn-scoped sensitive taint escalates any outbound channel in the same turn
  if (options.turnSensitiveTainted) {
    const outbound = findings.find((f) => f.category === 'outbound_channel')
    if (outbound) {
      findings.push({
        category: 'sensitive_tainted_egress',
        riskLevel: 'high',
        reason: `本轮已读取敏感信息，外发动作需确认：${outbound.reason}`,
        sensitiveTainted: true,
      })
    }
  }
  return findings
}

const AUTO_SAFE_READONLY_COMMANDS = new Set([
  'ls',
  'pwd',
  'which',
  'where',
  'whoami',
  'id',
  'uname',
  'date',
  'wc',
  'stat',
  'file',
  'cat',
  'head',
  'tail',
  'rg',
  'grep',
  'egrep',
  'fgrep',
  'ag',
  'fd',
  'tree',
  'du',
  'df',
  'ps',
  'echo',
  'printf',
  'true',
  'false',
  'diff',
  'cmp',
  'sha256sum',
  'shasum',
  'md5sum',
  'sort',
  'uniq',
  'cut',
  'tr',
  'jq',
])

const CURL_SAFE_LONG_BOOL_FLAGS = new Set([
  '--silent',
  '--show-error',
  '--location',
  '--fail',
  '--fail-with-body',
  '--head',
  '--include',
  '--compressed',
  '--insecure',
  '--ipv4',
  '--ipv6',
  '--http1.1',
  '--http2',
  '--verbose',
  '--raw',
  '--globoff',
  '--no-buffer',
  '--no-progress-meter',
  '--progress-bar',
  '--styled-output',
  '--tr-encoding',
  '--path-as-is',
])

const CURL_SAFE_LONG_VALUE_FLAGS = new Set([
  '--header',
  '--user-agent',
  '--referer',
  '--connect-timeout',
  '--max-time',
  '--retry',
  '--retry-delay',
  '--retry-max-time',
  '--max-redirs',
  '--resolve',
  '--url',
  '--write-out',
  '--limit-rate',
  '--range',
  '--accept-encoding',
  '--interface',
  '--cacert',
  '--capath',
])

const CURL_SAFE_SHORT_BOOL_FLAGS = new Set(['s', 'S', 'L', 'f', 'I', 'i', 'v', 'k', '4', '6', 'g', 'N', '0'])
const CURL_SAFE_SHORT_VALUE_FLAGS = new Set(['H', 'A', 'e', 'm', 'w', 'r'])

function isSafeCurlOutputTarget(outTarget: string, cwd?: string): boolean {
  if (!outTarget || !cwd) return false
  return !isSensitiveConfigWritePath(outTarget, cwd) && !isOutsideWriteRoot(outTarget, cwd)
}

function isReadOnlyCurlSegment(segment: ParsedCommandSegment, cwd?: string): boolean {
  const args = segment.args
  let afterDoubleDash = false
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    if (afterDoubleDash) continue
    if (arg === '--') {
      afterDoubleDash = true
      continue
    }
    if (!arg.startsWith('-') || arg === '-') continue

    if (arg.startsWith('--')) {
      const eqIndex = arg.indexOf('=')
      const flag = (eqIndex >= 0 ? arg.slice(0, eqIndex) : arg).toLowerCase()
      const inlineValue = eqIndex >= 0 ? arg.slice(eqIndex + 1) : undefined

      if (flag === '--request') {
        const method = (inlineValue !== undefined ? inlineValue : (args[i + 1] ?? '')).toUpperCase()
        if (method !== 'GET' && method !== 'HEAD') return false
        if (inlineValue === undefined) i += 1
        continue
      }
      if (flag === '--output') {
        const outTarget = inlineValue !== undefined ? inlineValue : (args[i + 1] ?? '')
        if (!isSafeCurlOutputTarget(outTarget, cwd)) return false
        if (inlineValue === undefined) i += 1
        continue
      }
      if (CURL_SAFE_LONG_BOOL_FLAGS.has(flag) && inlineValue === undefined) {
        continue
      }
      if (CURL_SAFE_LONG_VALUE_FLAGS.has(flag)) {
        if (inlineValue === undefined) {
          if (i + 1 >= args.length) return false
          i += 1
        }
        continue
      }
      // Conservative fail-closed for any mutating, upload, config, auth, or unknown long flag
      return false
    }

    // Short flags (including combined short flags like -sSL, -sX POST, -XPOST, -Tfile, -o/tmp/x)
    for (let j = 1; j < arg.length; j += 1) {
      const ch = arg[j]!
      if (CURL_SAFE_SHORT_BOOL_FLAGS.has(ch)) continue
      if (ch === 'X') {
        const attached = arg.slice(j + 1)
        const method = (attached || (args[i + 1] ?? '')).toUpperCase()
        if (method !== 'GET' && method !== 'HEAD') return false
        if (!attached) i += 1
        break
      }
      if (ch === 'o') {
        const attached = arg.slice(j + 1)
        const outTarget = attached || (args[i + 1] ?? '')
        if (!isSafeCurlOutputTarget(outTarget, cwd)) return false
        if (!attached) i += 1
        break
      }
      if (CURL_SAFE_SHORT_VALUE_FLAGS.has(ch)) {
        const attached = arg.slice(j + 1)
        if (!attached) {
          if (i + 1 >= args.length) return false
          i += 1
        }
        break
      }
      // Conservative fail-closed for -d, -F, -T, -O, -K, -u, etc.
      return false
    }
  }
  return true
}

function isReadOnlyWgetSegment(segment: ParsedCommandSegment): boolean {
  for (const arg of segment.args) {
    const lower = arg.toLowerCase()
    if (
      lower === '--post-data' ||
      lower.startsWith('--post-data=') ||
      lower === '--post-file' ||
      lower.startsWith('--post-file=') ||
      lower.startsWith('--body-data') ||
      lower.startsWith('--body-file') ||
      (lower.startsWith('--method=') && !/^--method=(?:get|head)$/i.test(lower))
    ) {
      return false
    }
  }
  return true
}

function isReadOnlyGhSegment(segment: ParsedCommandSegment): boolean {
  const [sub, action] = segment.args
  if (!sub) return true
  if (sub === 'status' || sub === 'search') return true
  if (sub === 'auth' && action === 'status') return true
  if (
    (sub === 'pr' || sub === 'issue' || sub === 'repo' || sub === 'release' || sub === 'run' || sub === 'workflow') &&
    (action === 'list' || action === 'view' || action === 'diff' || action === 'checks' || action === 'status')
  ) {
    return true
  }
  if (sub === 'api') {
    for (let i = 1; i < segment.args.length; i += 1) {
      const arg = segment.args[i]!
      if (arg === '-f' || arg === '-F' || arg === '--field' || arg === '--raw-field' || arg === '--input') {
        return false
      }
      if (arg === '-X' || arg === '--method') {
        const method = (segment.args[i + 1] ?? '').toUpperCase()
        if (method !== 'GET' && method !== 'HEAD') return false
      }
    }
    return true
  }
  return false
}

function isAutoSafeOutboundSegment(segment: ParsedCommandSegment, cwd?: string): boolean {
  const exec = segment.executable
  if (exec === 'git') {
    const { sub, rest } = extractGitSubcommand(segment.args)
    if (sub === 'fetch' || sub === 'ls-remote') return true
    if (sub === 'pull' && rest.includes('--ff-only')) return true
    return false
  }
  if (exec === 'pnpm') {
    const { sub } = unwrapPnpmSubcommand(segment.args)
    return Boolean(
      sub &&
      [
        'install',
        'i',
        'fetch',
        'list',
        'ls',
        'view',
        'info',
        'outdated',
        'audit',
        'why',
        'test',
        'build',
        'lint',
        'type-check',
      ].includes(sub),
    )
  }
  if (exec === 'npm') {
    const { sub } = extractToolSubcommand(exec, segment.args)
    return Boolean(
      sub && ['install', 'i', 'ci', 'list', 'ls', 'view', 'info', 'outdated', 'audit', 'explain'].includes(sub),
    )
  }
  if (exec === 'yarn') {
    const { sub, npmSub } = unwrapYarnSubcommand(segment.args)
    if (sub === 'npm') {
      return Boolean(npmSub && YARN_NPM_SAFE_READONLY_SUBCOMMANDS.has(npmSub))
    }
    return Boolean(sub && ['install', 'list', 'info', 'why', 'outdated', 'audit'].includes(sub))
  }
  if (exec === 'pip' || exec === 'pip3') {
    const { sub } = extractToolSubcommand(exec, segment.args)
    return Boolean(sub && ['install', 'list', 'show', 'freeze', 'check', 'download'].includes(sub))
  }
  if (exec === 'uv') {
    const { sub, rest } = extractToolSubcommand(exec, segment.args)
    return Boolean(sub && ['sync', 'tree', 'lock', 'pip'].includes(sub) && rest[0] !== 'uninstall')
  }
  if (exec === 'cargo') {
    const { sub } = extractToolSubcommand(exec, segment.args)
    return Boolean(sub && ['fetch', 'check', 'build', 'test', 'clippy', 'metadata', 'tree', 'search'].includes(sub))
  }
  if (exec === 'go') {
    const [sub] = segment.args
    return Boolean(sub && ['mod', 'get', 'list', 'test', 'build', 'vet'].includes(sub))
  }
  if (exec === 'curl') return isReadOnlyCurlSegment(segment, cwd)
  if (exec === 'wget') return isReadOnlyWgetSegment(segment)
  if (exec === 'gh') return isReadOnlyGhSegment(segment)
  if (exec === 'dig' || exec === 'nslookup') {
    return !segment.args.some((a) => a.length > 48)
  }
  return false
}

function isAutoSafeReadOnlyQuerySegment(segment: ParsedCommandSegment): boolean {
  const exec = segment.executable
  if (AUTO_SAFE_READONLY_COMMANDS.has(exec)) return true
  if (exec === 'find') {
    return !segment.args.some(
      (a) => a === '-delete' || a === '-exec' || a === '-execdir' || a === '-ok' || a === '-okdir',
    )
  }
  if (exec === 'git') {
    const { sub } = extractGitSubcommand(segment.args)
    return Boolean(
      sub &&
      ['status', 'diff', 'log', 'show', 'rev-parse', 'describe', 'ls-files', 'ls-tree', 'shortlog', 'blame'].includes(
        sub,
      ),
    )
  }
  if (exec === 'docker') {
    const [sub] = segment.args
    return Boolean(sub && ['ps', 'logs', 'images', 'inspect', 'version', 'info', 'stats', 'top', 'port'].includes(sub))
  }
  return false
}

/**
 * 自动权限（auto）确定性命令评估：
 * - 破坏性/敏感读/敏感配置写/污点外发/未解析或降级语法/不可逆外部写入始终询问；
 * - 沙箱内常规命令、非污点只读/可逆拉取及非敏感只读查询自动放行。
 */
export function evaluateAutoCommandSafety(
  parsed: ParsedCommand,
  findings: readonly RiskFinding[],
  options: { cwd?: string; turnSensitiveTainted?: boolean } = {},
): { decision: 'allow' | 'ask'; reason: string } {
  if (parsed.unparsed || parsed.degradations.size > 0 || parsed.segments.length === 0) {
    return {
      decision: 'ask',
      reason: parsed.reasons[0] ?? parsed.parseError ?? '复杂或降级 Shell 语法在自动权限下仍需人工确认',
    }
  }

  const alwaysAskFinding = findings.find(
    (f) =>
      f.hardDeny ||
      f.category === 'catastrophic_command' ||
      f.category === 'destructive_command' ||
      f.category === 'workspace_escape_write' ||
      f.category === 'sensitive_config_write' ||
      f.category === 'sensitive_read' ||
      f.category === 'sensitive_tainted_egress' ||
      f.category === 'unparsed_shell' ||
      f.category === 'degraded_shell',
  )
  if (alwaysAskFinding) {
    return { decision: 'ask', reason: alwaysAskFinding.reason }
  }

  const hasOutbound = findings.some((f) => f.category === 'outbound_channel')
  if (hasOutbound) {
    if (options.turnSensitiveTainted) {
      return { decision: 'ask', reason: '本轮已读取敏感信息，外发命令需人工确认' }
    }
    for (const segment of parsed.segments) {
      const outbound = isOutboundSegment(segment)
      if (!outbound.outbound) continue
      if (!isAutoSafeOutboundSegment(segment, options.cwd)) {
        return {
          decision: 'ask',
          reason: outbound.reason ?? `自动权限需确认外发或不可逆写入命令（${segment.executable}）`,
        }
      }
    }
    return { decision: 'allow', reason: '自动权限放行只读或可逆的网络拉取命令' }
  }

  if (parsed.segments.every(isAutoSafeReadOnlyQuerySegment)) {
    return { decision: 'allow', reason: '自动权限放行非敏感只读查询命令' }
  }

  return { decision: 'allow', reason: '自动权限放行沙箱内安全命令' }
}

export function classifyFileRisk(
  action: 'read' | 'write',
  filePath: string,
  options: { cwd: string; temporary?: string; sandboxActive?: boolean; dataRoot?: string },
): RiskFinding[] {
  const findings: RiskFinding[] = []
  const sandboxActive = options.sandboxActive !== false
  if (action === 'read') {
    if (isSensitiveFilePath(filePath, options.cwd)) {
      findings.push({
        category: 'sensitive_read',
        riskLevel: 'high',
        reason: `读取敏感凭据或环境变量文件：${filePath}`,
        taintsTurn: true,
        exactTarget: path.resolve(options.cwd, expandHomeAlias(filePath)),
      })
    } else if (isOutsideWriteRoot(filePath, options.cwd, options.temporary, sandboxActive)) {
      findings.push({
        category: 'workspace_escape_read',
        riskLevel: 'medium',
        reason: `读取工作区外路径：${filePath}`,
        exactTarget: path.resolve(options.cwd, expandHomeAlias(filePath)),
      })
    }
    return findings
  }
  if (isSensitiveConfigWritePath(filePath, options.cwd)) {
    findings.push({
      category: 'sensitive_config_write',
      riskLevel: 'high',
      reason: `修改敏感配置文件：${filePath}`,
      exactTarget: path.resolve(options.cwd, expandHomeAlias(filePath)),
    })
  } else if (isOutsideWriteRoot(filePath, options.cwd, options.temporary, sandboxActive)) {
    findings.push({
      category: 'workspace_escape_write',
      riskLevel: 'high',
      reason: `写入工作区外路径：${filePath}`,
      exactTarget: path.resolve(options.cwd, expandHomeAlias(filePath)),
    })
  }
  return findings
}
