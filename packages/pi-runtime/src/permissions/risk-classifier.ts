import { homedir } from 'node:os'
import path from 'node:path'
import type { PermissionRiskLevel } from '@pi-meme/contracts/permissions'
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
const SENSITIVE_WORKSPACE_CONFIGS = ['.git/hooks', '.git/config', '.npmrc', '.pi/mcp.json', '.vscode/tasks.json']
const HOST_RC_FILES = ['.zshrc', '.bashrc', '.bash_profile', '.profile', '.gitconfig']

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

function isWithinNormalized(parent: string, child: string): boolean {
  const p = normalizePath(path.resolve(parent)).replace(/\/+$/, '')
  const c = normalizePath(path.resolve(child)).replace(/\/+$/, '')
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
  if (isWorkspaceEnvFile(base)) return true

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

export function isOutsideWriteRoot(filePath: string, cwd: string, temporary?: string): boolean {
  const expanded = expandHomeAlias(filePath)
  const resolved = path.resolve(cwd, expanded)
  if (isWithinNormalized(cwd, resolved)) return false
  if (temporary && isWithinNormalized(temporary, resolved)) return false
  return true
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

function isOutboundSegment(segment: ParsedCommandSegment): { outbound: boolean; reason?: string } {
  const exec = segment.executable
  if (OUTBOUND_COMMANDS.has(exec)) {
    if ((exec === 'dig' || exec === 'nslookup') && segment.args.some((a) => a.length > 48)) {
      return { outbound: true, reason: `${exec} 含异常长域名查询，疑似 DNS 外发` }
    }
    return { outbound: true, reason: `外发/网络命令（${exec}）` }
  }
  if (exec === 'git' && segment.args[0] === 'push') {
    return { outbound: true, reason: 'git push 将代码推送至远端仓库' }
  }
  if ((exec === 'npm' || exec === 'pnpm' || exec === 'yarn') && segment.args[0] === 'publish') {
    return { outbound: true, reason: `${exec} publish 发布包至远端仓库` }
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
    const sub = args[0]
    if (sub === 'reset' && args.includes('--hard')) {
      findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'git reset --hard 将丢弃未提交更改' })
    } else if (sub === 'clean' && args.some((a) => a.startsWith('-') && a.includes('f'))) {
      findings.push({ category: 'destructive_command', riskLevel: 'high', reason: 'git clean -f 将永久删除未追踪文件' })
    } else if (
      sub === 'push' &&
      args.some(
        (a) => a === '-f' || a === '--force' || a === '--force-with-lease' || a.startsWith('--force-with-lease='),
      )
    ) {
      findings.push({
        category: 'destructive_command',
        riskLevel: 'high',
        reason: 'git push --force 将覆盖远端分支历史',
      })
    } else if (sub === 'branch' && args.includes('-D')) {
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

export function classifyFileRisk(
  action: 'read' | 'write',
  filePath: string,
  options: { cwd: string; temporary?: string },
): RiskFinding[] {
  const findings: RiskFinding[] = []
  if (action === 'read') {
    if (isSensitiveFilePath(filePath, options.cwd)) {
      findings.push({
        category: 'sensitive_read',
        riskLevel: 'high',
        reason: `读取敏感凭据或环境变量文件：${filePath}`,
        taintsTurn: true,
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
  } else if (isOutsideWriteRoot(filePath, options.cwd, options.temporary)) {
    findings.push({
      category: 'workspace_escape_write',
      riskLevel: 'high',
      reason: `写入工作区外路径：${filePath}`,
      exactTarget: path.resolve(options.cwd, expandHomeAlias(filePath)),
    })
  }
  return findings
}
