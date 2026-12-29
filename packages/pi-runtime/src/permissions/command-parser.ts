import path from 'node:path'

export type DegradationCategory =
  | 'shell_expansion'
  | 'shell_keyword'
  | 'dangerous_redirect'
  | 'env_hijack'
  | 'dev_tool_exec'
  | 'interpreter_inline'
  | 'powershell_or_cmd'
  | 'compound_command'
  | 'unparsed_complex_shell'

export type EnvAssignment = {
  name: string
  value: string
}

export type RedirectInfo = {
  operator: string
  target: string
  fd?: string
  raw: string
}

export type ParsedCommandSegment = {
  raw: string
  tokens: string[]
  /** 剥离透明包装器与前导环境变量后的执行命令名（保留原始形式用于检测非字面量）。 */
  executableRaw: string
  /** 规范化 basename（小写）。 */
  executable: string
  args: string[]
  envAssignments: EnvAssignment[]
  redirects: RedirectInfo[]
  pipedFromPrevious: boolean
  pipedToNext: boolean
  wrappersStripped: string[]
  degradations: Set<DegradationCategory>
  reasons: string[]
  nonLiteralExecutable: boolean
  hasQuotedExecutable: boolean
}

export type ParsedCommand = {
  raw: string
  segments: ParsedCommandSegment[]
  unparsed: boolean
  parseError?: string
  degradations: Set<DegradationCategory>
  reasons: string[]
  isPowerShellOrCmd: boolean
}

const TRANSPARENT_WRAPPERS = new Set(['timeout', 'nohup', 'nice', 'time', 'command', 'stdbuf'])
const SHELL_EXECUTABLES = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'csh', 'tcsh', 'fish'])
const INTERPRETER_EXECUTABLES = new Set([
  'python',
  'python3',
  'python2',
  'node',
  'nodejs',
  'bun',
  'deno',
  'perl',
  'ruby',
  'php',
  'lua',
  ...SHELL_EXECUTABLES,
])
const POWERSHELL_CMD_EXECUTABLES = new Set(['powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'cmd', 'cmd.exe'])
const SHELL_KEYWORDS = new Set(['function', 'alias', 'exec', 'eval', 'source'])

const HIJACK_ENV_EXACT = new Set([
  'PATH',
  'HOME',
  'IFS',
  'BASH_ENV',
  'ENV',
  'ZDOTDIR',
  'GIT_SSH_COMMAND',
  'GIT_EXTERNAL_DIFF',
  'GIT_EXEC_PATH',
  'NODE_OPTIONS',
  'PYTHONPATH',
  'PYTHONSTARTUP',
  'RUBYOPT',
  'PERL5OPT',
  'PERL5LIB',
  'LESSOPEN',
  'PROMPT_COMMAND',
  'CDPATH',
  'GLOBIGNORE',
  'SHELLOPTS',
  'BASHOPTS',
])

function isHijackEnvName(name: string): boolean {
  const upper = name.toUpperCase()
  return (
    HIJACK_ENV_EXACT.has(upper) ||
    upper.startsWith('LD_') ||
    upper.startsWith('DYLD_') ||
    upper.startsWith('GIT_CONFIG')
  )
}

function addDegradation(
  target: { degradations: Set<DegradationCategory>; reasons: string[] },
  category: DegradationCategory,
  reason: string,
) {
  target.degradations.add(category)
  if (!target.reasons.includes(reason)) target.reasons.push(reason)
}

type RawToken = {
  value: string
  raw: string
  quoted: boolean
  hasAnsiC: boolean
  hasExpansion: boolean
  hasBrace: boolean
  hasGlob: boolean
  isOperator: boolean
}

type RawSegment = {
  tokens: RawToken[]
  raw: string
  pipedFromPrevious: boolean
  pipedToNext: boolean
}

function isIdentChar(ch: string): boolean {
  return /\w/.test(ch)
}

function readBalancedParen(input: string, startIndex: number, openCh: string, closeCh: string): number {
  let depth = 0
  let i = startIndex
  while (i < input.length) {
    const ch = input[i]!
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === "'") {
      const end = input.indexOf("'", i + 1)
      if (end < 0) return -1
      i = end + 1
      continue
    }
    if (ch === '"') {
      i += 1
      while (i < input.length && input[i] !== '"') {
        if (input[i] === '\\') i += 2
        else i += 1
      }
      if (i >= input.length) return -1
      i += 1
      continue
    }
    if (ch === openCh) depth += 1
    else if (ch === closeCh) {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

function lexShell(input: string): {
  segments: RawSegment[]
  unparsed: boolean
  parseError?: string
  globalDegradations: Set<DegradationCategory>
  globalReasons: string[]
} {
  const globalDegradations = new Set<DegradationCategory>()
  const globalReasons: string[] = []
  const segments: RawSegment[] = []

  let currentTokens: RawToken[] = []
  let segmentStart = 0
  let pipedFromPrevious = false
  let i = 0

  const flushSegment = (endIndex: number, pipedToNext: boolean) => {
    const raw = input.slice(segmentStart, endIndex).trim()
    if (currentTokens.length > 0 || raw.length > 0) {
      segments.push({
        tokens: currentTokens,
        raw,
        pipedFromPrevious,
        pipedToNext,
      })
    }
    currentTokens = []
    pipedFromPrevious = pipedToNext
  }

  let curValue = ''
  let curStart = -1
  let curQuoted = false
  let curAnsiC = false
  let curExpansion = false
  let curBrace = false
  let curGlob = false
  let hasContent = false

  const flushToken = (endIndex: number) => {
    if (!hasContent) return
    currentTokens.push({
      value: curValue,
      raw: input.slice(curStart, endIndex),
      quoted: curQuoted,
      hasAnsiC: curAnsiC,
      hasExpansion: curExpansion,
      hasBrace: curBrace,
      hasGlob: curGlob,
      isOperator: false,
    })
    curValue = ''
    curStart = -1
    curQuoted = false
    curAnsiC = false
    curExpansion = false
    curBrace = false
    curGlob = false
    hasContent = false
  }

  const startToken = (index: number) => {
    if (!hasContent) {
      curStart = index
      hasContent = true
    }
  }

  while (i < input.length) {
    const ch = input[i]!
    const next = input[i + 1]

    // Comments outside quotes
    if (!hasContent && ch === '#') {
      while (i < input.length && input[i] !== '\n') i += 1
      continue
    }

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      flushToken(i)
      i += 1
      continue
    }

    // Newline splits segments
    if (ch === '\n') {
      flushToken(i)
      flushSegment(i, false)
      i += 1
      segmentStart = i
      continue
    }

    // Two-character command separators: &&, ||
    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      flushToken(i)
      flushSegment(i, false)
      i += 2
      segmentStart = i
      continue
    }

    // Single-character command separator: ;
    if (ch === ';') {
      flushToken(i)
      flushSegment(i, false)
      i += 1
      segmentStart = i
      continue
    }

    // Pipe: | (distinguish |& stderr pipe)
    if (ch === '|') {
      flushToken(i)
      flushSegment(i, true)
      i += next === '&' ? 2 : 1
      segmentStart = i
      continue
    }

    // Background operator & (except when part of redirection like >& or &>)
    if (ch === '&' && next !== '>' && !(hasContent && /[><]$/.test(curValue))) {
      flushToken(i)
      flushSegment(i, false)
      i += 1
      segmentStart = i
      continue
    }

    // Heredoc / here-string: <<, <<-, <<<
    if (ch === '<' && next === '<') {
      flushToken(i)
      const isHereString = input[i + 2] === '<'
      const op = isHereString ? '<<<' : input[i + 2] === '-' ? '<<-' : '<<'
      addDegradation(
        { degradations: globalDegradations, reasons: globalReasons },
        'shell_expansion',
        `包含 heredoc/here-string（${op}），禁用前缀自动放行`,
      )
      currentTokens.push({
        value: op,
        raw: op,
        quoted: false,
        hasAnsiC: false,
        hasExpansion: true,
        hasBrace: false,
        hasGlob: false,
        isOperator: true,
      })
      i += op.length
      continue
    }

    // Process substitution: <(...) or >(...)
    if ((ch === '<' || ch === '>') && next === '(') {
      startToken(i)
      const end = readBalancedParen(input, i + 1, '(', ')')
      if (end < 0) {
        return {
          segments,
          unparsed: true,
          parseError: '进程替换括号未闭合',
          globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '无法确定命令语法边界（进程替换未闭合）'],
        }
      }
      const chunk = input.slice(i, end + 1)
      curValue += chunk
      curExpansion = true
      addDegradation(
        { degradations: globalDegradations, reasons: globalReasons },
        'shell_expansion',
        '包含进程替换 <(...) / >(...)，禁用前缀自动放行',
      )
      i = end + 1
      continue
    }

    // Redirection operators: >>, >&, &>, >|, >, <&, <
    if (ch === '>' || ch === '<' || (ch === '&' && next === '>')) {
      // Check if previous buffered digits are an FD prefix (e.g., 2>, 3>&1)
      let fdPrefix = ''
      if (hasContent && /^\d+$/.test(curValue)) {
        fdPrefix = curValue
        curValue = ''
        hasContent = false
      } else {
        flushToken(i)
      }
      let op = ch
      if (ch === '&' && next === '>') op = '&>'
      else if (ch === '>' && (next === '>' || next === '&' || next === '|')) op = ch + next
      else if (ch === '<' && (next === '&' || next === '>')) op = ch + next
      const fullOp = fdPrefix + op
      currentTokens.push({
        value: fullOp,
        raw: fullOp,
        quoted: false,
        hasAnsiC: false,
        hasExpansion: false,
        hasBrace: false,
        hasGlob: false,
        isOperator: true,
      })
      i += op.length
      continue
    }

    // ANSI-C quoting $'...'
    if (ch === '$' && next === "'") {
      startToken(i)
      curQuoted = true
      curAnsiC = true
      curExpansion = true
      i += 2
      let closed = false
      while (i < input.length) {
        if (input[i] === '\\') {
          if (i + 1 >= input.length) break
          curValue += input.slice(i, i + 2)
          i += 2
          continue
        }
        if (input[i] === "'") {
          closed = true
          i += 1
          break
        }
        curValue += input[i]!
        i += 1
      }
      if (!closed) {
        return {
          segments,
          unparsed: true,
          parseError: "未闭合的 ANSI-C 引号 $'...'",
          globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '存在未闭合引号，按 fail-closed 要求确认'],
        }
      }
      addDegradation(
        { degradations: globalDegradations, reasons: globalReasons },
        'shell_expansion',
        "包含 ANSI-C 转义引用 $'...'，禁用前缀自动放行",
      )
      continue
    }

    // Single quotes '...'
    if (ch === "'") {
      startToken(i)
      curQuoted = true
      const end = input.indexOf("'", i + 1)
      if (end < 0) {
        return {
          segments,
          unparsed: true,
          parseError: '未闭合的单引号',
          globalDegradations: new Set([...globalDegradations, 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '存在未闭合单引号，按 fail-closed 要求确认'],
        }
      }
      curValue += input.slice(i + 1, end)
      i = end + 1
      continue
    }

    // Double quotes "..."
    if (ch === '"') {
      startToken(i)
      curQuoted = true
      i += 1
      let closed = false
      while (i < input.length) {
        const inner = input[i]!
        if (inner === '\\') {
          if (i + 1 >= input.length) break
          const esc = input[i + 1]!
          if (esc === '"' || esc === '\\' || esc === '$' || esc === '`') curValue += esc
          else if (esc === '\n') {
            // line continuation
          } else curValue += `\\${esc}`
          i += 2
          continue
        }
        if (inner === '$' && input[i + 1] === '(') {
          const isArith = input[i + 2] === '('
          const end = readBalancedParen(input, i + 1, '(', ')')
          if (end < 0) {
            return {
              segments,
              unparsed: true,
              parseError: '双引号内命令替换未闭合',
              globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
              globalReasons: [...globalReasons, '无法确定命令语法边界（$(...) 未闭合）'],
            }
          }
          curValue += input.slice(i, end + 1)
          curExpansion = true
          addDegradation(
            { degradations: globalDegradations, reasons: globalReasons },
            'shell_expansion',
            isArith ? '包含算术展开 $((...))，禁用前缀自动放行' : '包含命令替换 $(...)，禁用前缀自动放行',
          )
          i = end + 1
          continue
        }
        if (inner === '`') {
          let j = i + 1
          while (j < input.length && input[j] !== '`') {
            if (input[j] === '\\') j += 2
            else j += 1
          }
          if (j >= input.length) {
            return {
              segments,
              unparsed: true,
              parseError: '双引号内反引号命令替换未闭合',
              globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
              globalReasons: [...globalReasons, '无法确定命令语法边界（反引号未闭合）'],
            }
          }
          curValue += input.slice(i, j + 1)
          curExpansion = true
          addDegradation(
            { degradations: globalDegradations, reasons: globalReasons },
            'shell_expansion',
            '包含反引号命令替换，禁用前缀自动放行',
          )
          i = j + 1
          continue
        }
        if (inner === '$' && (input[i + 1] === '{' || isIdentChar(input[i + 1] ?? ''))) {
          curExpansion = true
        }
        if (inner === '"') {
          closed = true
          i += 1
          break
        }
        curValue += inner
        i += 1
      }
      if (!closed) {
        return {
          segments,
          unparsed: true,
          parseError: '未闭合的双引号',
          globalDegradations: new Set([...globalDegradations, 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '存在未闭合双引号，按 fail-closed 要求确认'],
        }
      }
      continue
    }

    // Backslash escape outside quotes
    if (ch === '\\') {
      if (i + 1 >= input.length) {
        return {
          segments,
          unparsed: true,
          parseError: '命令末尾存在悬空转义符 \\',
          globalDegradations: new Set([...globalDegradations, 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '存在悬空转义符，按 fail-closed 要求确认'],
        }
      }
      startToken(i)
      if (next === '\n') {
        i += 2
        continue
      }
      curQuoted = true
      curValue += next!
      i += 2
      continue
    }

    // Arithmetic $((...)) / command substitution $(...)
    if (ch === '$' && next === '(') {
      startToken(i)
      const isArith = input[i + 2] === '('
      const end = readBalancedParen(input, i + 1, '(', ')')
      if (end < 0) {
        return {
          segments,
          unparsed: true,
          parseError: '命令替换 $(...) 未闭合',
          globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '无法确定命令语法边界（$(...) 未闭合）'],
        }
      }
      curValue += input.slice(i, end + 1)
      curExpansion = true
      addDegradation(
        { degradations: globalDegradations, reasons: globalReasons },
        'shell_expansion',
        isArith ? '包含算术展开 $((...))，禁用前缀自动放行' : '包含命令替换 $(...)，禁用前缀自动放行',
      )
      i = end + 1
      continue
    }

    // Backtick command substitution `...`
    if (ch === '`') {
      startToken(i)
      let j = i + 1
      while (j < input.length && input[j] !== '`') {
        if (input[j] === '\\') j += 2
        else j += 1
      }
      if (j >= input.length) {
        return {
          segments,
          unparsed: true,
          parseError: '未闭合的反引号',
          globalDegradations: new Set([...globalDegradations, 'shell_expansion', 'unparsed_complex_shell']),
          globalReasons: [...globalReasons, '存在未闭合反引号，按 fail-closed 要求确认'],
        }
      }
      curValue += input.slice(i, j + 1)
      curExpansion = true
      addDegradation(
        { degradations: globalDegradations, reasons: globalReasons },
        'shell_expansion',
        '包含反引号命令替换，禁用前缀自动放行',
      )
      i = j + 1
      continue
    }

    // Variable expansion $VAR / ${VAR}
    if (ch === '$' && (next === '{' || isIdentChar(next ?? '') || next === '@' || next === '*' || next === '?')) {
      startToken(i)
      curExpansion = true
      curValue += ch
      i += 1
      continue
    }

    // Brace expansion {a,b}
    if (ch === '{') {
      startToken(i)
      const end = input.indexOf('}', i + 1)
      if (end > i && input.slice(i + 1, end).includes(',')) {
        curBrace = true
        addDegradation(
          { degradations: globalDegradations, reasons: globalReasons },
          'shell_expansion',
          '包含花括号展开 {a,b}，禁用前缀自动放行',
        )
      }
      curValue += ch
      i += 1
      continue
    }

    // Unquoted glob characters
    if (ch === '*' || ch === '?' || ch === '[') {
      curGlob = true
    }

    startToken(i)
    curValue += ch
    i += 1
  }

  flushToken(input.length)
  flushSegment(input.length, false)

  return { segments, unparsed: false, globalDegradations, globalReasons }
}

function isEnvAssignment(token: string): EnvAssignment | undefined {
  const match = /^([A-Za-z_]\w*)=(.*)$/s.exec(token)
  if (!match) return undefined
  return { name: match[1]!, value: match[2]! }
}

function normalizeExecutableName(raw: string): string {
  const normalized = raw.replaceAll('\\', '/')
  const base = path.posix.basename(normalized)
  return base.toLowerCase()
}

function isOutsideWorkspacePath(target: string, cwd?: string): boolean {
  if (!target || target === '/dev/null' || target.startsWith('&')) return false
  if (target.startsWith('~') || target.startsWith('$HOME') || target.startsWith('$' + '{HOME}')) return true
  if (target.startsWith('/')) {
    if (!cwd) return true
    const rel = path.relative(path.resolve(cwd), path.resolve(target))
    return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)
  }
  const normalized = target.replaceAll('\\', '/')
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    if (!cwd) return true
    const rel = path.relative(path.resolve(cwd), path.resolve(cwd, target))
    return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)
  }
  return false
}

function isSensitiveRedirectTarget(target: string): boolean {
  const lower = target.replaceAll('\\', '/').toLowerCase()
  return (
    lower.includes('.ssh') ||
    lower.includes('.aws') ||
    lower.includes('.gnupg') ||
    lower.includes('.kube') ||
    lower.includes('.git/hooks') ||
    lower.includes('.git/config') ||
    /(?:^|\/)\.env(?:\..+)?$/.test(lower) ||
    lower.includes('.npmrc') ||
    lower.includes('.zshrc') ||
    lower.includes('.bashrc')
  )
}

function inspectSegmentDegradations(segment: ParsedCommandSegment, rawTokens: RawToken[], cwd?: string) {
  const exec = segment.executable
  const args = segment.args

  // Category 1: Shell expansion & non-literal executable
  for (const token of rawTokens) {
    if (token.hasAnsiC) {
      addDegradation(segment, 'shell_expansion', "包含 ANSI-C 转义引用 $'...'，禁用前缀自动放行")
    }
    if (token.hasBrace) {
      addDegradation(segment, 'shell_expansion', '包含花括号展开 {a,b}，禁用前缀自动放行')
    }
  }
  if (segment.nonLiteralExecutable) {
    addDegradation(segment, 'shell_expansion', '命令名包含变量/通配符/展开，禁用前缀自动放行')
  }
  if (segment.hasQuotedExecutable) {
    addDegradation(segment, 'shell_expansion', '命令名包含引号或转义拼接，禁用前缀自动放行')
  }

  // Category 2: Function, alias, exec, eval, source, env -S
  if (SHELL_KEYWORDS.has(exec) || exec === '.') {
    addDegradation(segment, 'shell_keyword', `包含 Shell 关键字 ${exec}，禁用前缀自动放行`)
  }
  if (/^[A-Za-z_]\w*\(\)$/.test(segment.executableRaw)) {
    addDegradation(segment, 'shell_keyword', '包含函数定义语法，禁用前缀自动放行')
  }

  // Category 3: Dangerous redirection & curl file-reading flags
  for (const redir of segment.redirects) {
    if (redir.target.includes('/dev/tcp/') || redir.target.includes('/dev/udp/')) {
      addDegradation(segment, 'dangerous_redirect', '包含 /dev/tcp 或 /dev/udp 网络重定向')
    }
    if (redir.fd && Number(redir.fd) >= 3) {
      addDegradation(segment, 'dangerous_redirect', `包含自定义文件描述符重定向（${redir.raw}）`)
    }
    if (/^>&\d+$/.test(redir.operator + redir.target) || /&\d+/.test(redir.target)) {
      const fdMatch = /&(\d+)/.exec(redir.target)
      if (fdMatch && Number(fdMatch[1]) >= 3) {
        addDegradation(segment, 'dangerous_redirect', `包含任意 FD 重定向（${redir.raw}）`)
      }
    }
    if (redir.operator.includes('>') && !redir.target.startsWith('&')) {
      if (isOutsideWorkspacePath(redir.target, cwd) || isSensitiveRedirectTarget(redir.target)) {
        addDegradation(segment, 'dangerous_redirect', `重定向目标涉及工作区外或敏感文件（${redir.target}）`)
      }
    }
  }
  if (exec === 'curl') {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]!
      const next = args[i + 1] ?? ''
      if (
        (arg === '-d' ||
          arg === '-F' ||
          arg === '--data' ||
          arg === '--data-raw' ||
          arg === '--data-binary' ||
          arg === '--data-urlencode' ||
          arg === '--form') &&
        next.startsWith('@')
      ) {
        addDegradation(segment, 'dangerous_redirect', `curl 通过 ${arg} @file 读取本地文件`)
      } else if (/^(?:-d|-F|--data(?:-raw|-binary|-urlencode)?=?|--form=?)@/.test(arg)) {
        addDegradation(segment, 'dangerous_redirect', 'curl 通过 @file 读取本地文件')
      } else if (arg === '-T' || arg === '--upload-file' || arg === '-K' || arg === '--config') {
        addDegradation(segment, 'dangerous_redirect', `curl 使用文件参数 ${arg}`)
      } else if (arg.startsWith('--upload-file=') || arg.startsWith('--config=')) {
        addDegradation(segment, 'dangerous_redirect', 'curl 使用文件上传/配置参数')
      }
    }
  }

  // Category 4: Environment variable hijacking
  for (const env of segment.envAssignments) {
    if (isHijackEnvName(env.name)) {
      addDegradation(segment, 'env_hijack', `修改危险环境变量 ${env.name}，禁用前缀自动放行`)
    }
  }

  // Category 5: Developer tool subcommand/script execution flags
  if (exec === 'git') {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]!
      if (
        arg === '-c' ||
        arg.startsWith('--upload-pack') ||
        arg.startsWith('--receive-pack') ||
        arg.startsWith('--exec-path')
      ) {
        addDegradation(segment, 'dev_tool_exec', `git 使用可执行钩子参数 ${arg}`)
      }
    }
  } else if (exec === 'tar') {
    for (const arg of args) {
      if (arg === '--to-command' || arg.startsWith('--to-command=') || arg.includes('--checkpoint-action=exec')) {
        addDegradation(segment, 'dev_tool_exec', 'tar 使用命令执行参数')
      }
    }
  } else if (exec === 'find') {
    for (const arg of args) {
      if (arg === '-exec' || arg === '-execdir' || arg === '-ok' || arg === '-okdir' || arg === '-delete') {
        addDegradation(segment, 'dev_tool_exec', `find 使用 ${arg} 危险动作`)
      }
    }
  } else if (exec === 'xargs') {
    addDegradation(segment, 'dev_tool_exec', 'xargs 动态拼接并执行命令，禁用前缀自动放行')
  } else if (exec === 'awk' || exec === 'gawk' || exec === 'mawk') {
    const joined = args.join(' ')
    if (/\bsystem\s*\(|\bgetline\b|\|\s*["']/.test(joined)) {
      addDegradation(segment, 'dev_tool_exec', 'awk 包含 system()/getline/管道执行')
    }
  } else if (exec === 'sed') {
    const joined = args.join(' ')
    if (/(?:^|['";\s])s\/[^/]*\/[^/]*\/[gip]*e\b|(?:^|['";\s])[ew]\s+\S|\be\s+/.test(joined)) {
      addDegradation(segment, 'dev_tool_exec', 'sed 包含命令执行或写文件指令（e/w）')
    }
  } else if (exec === 'go' && args[0] === 'test' && args.some((a) => a === '-exec' || a.startsWith('-exec='))) {
    addDegradation(segment, 'dev_tool_exec', 'go test 使用 -exec 参数')
  } else if (exec === 'ssh' || exec === 'scp' || exec === 'sftp') {
    const joined = args.join(' ')
    if (/proxycommand/i.test(joined)) {
      addDegradation(segment, 'dev_tool_exec', 'ssh 使用 ProxyCommand 执行任意命令')
    }
  } else if (exec === 'rsync') {
    if (args.some((a) => a === '-e' || a.startsWith('--rsh'))) {
      addDegradation(segment, 'dev_tool_exec', 'rsync 使用 -e/--rsh 指定远程命令')
    }
  } else if (
    (exec === 'npm' || exec === 'pnpm' || exec === 'yarn') &&
    args.some((a) => a.startsWith('--script-shell'))
  ) {
    addDegradation(segment, 'dev_tool_exec', `${exec} 使用 --script-shell 参数`)
  }

  // Category 6: Interpreter inline execution & piped execution
  if (exec === 'python' || exec === 'python3' || exec === 'python2') {
    if (args.some((a) => a === '-c' || (a.startsWith('-') && !a.startsWith('--') && a.includes('c')))) {
      addDegradation(segment, 'interpreter_inline', `${exec} -c 内联代码执行，禁用前缀自动放行`)
    }
  } else if (exec === 'node' || exec === 'nodejs' || exec === 'bun' || exec === 'deno') {
    if (
      args.some(
        (a) =>
          a === '-e' ||
          a === '--eval' ||
          a === '-p' ||
          a === '--print' ||
          a.startsWith('--input-type') ||
          (exec === 'deno' && a === 'eval'),
      )
    ) {
      addDegradation(segment, 'interpreter_inline', `${exec} 内联脚本执行，禁用前缀自动放行`)
    }
  } else if (exec === 'perl' || exec === 'ruby') {
    if (args.some((a) => a === '-e' || a === '-E' || a.startsWith('-e'))) {
      addDegradation(segment, 'interpreter_inline', `${exec} -e 内联代码执行，禁用前缀自动放行`)
    }
  } else if (exec === 'php') {
    if (args.includes('-r')) {
      addDegradation(segment, 'interpreter_inline', 'php -r 内联代码执行，禁用前缀自动放行')
    }
  } else if (SHELL_EXECUTABLES.has(exec)) {
    if (args.some((a) => a === '-c' || (a.startsWith('-') && !a.startsWith('--') && a.includes('c')))) {
      addDegradation(segment, 'interpreter_inline', `${exec} -c 内联命令执行，禁用前缀自动放行`)
    }
  }
  if (segment.pipedFromPrevious && INTERPRETER_EXECUTABLES.has(exec)) {
    addDegradation(segment, 'interpreter_inline', `管道输出直接送入解释器 ${exec} 执行`)
  }

  // Category 7: Windows PowerShell / cmd
  if (POWERSHELL_CMD_EXECUTABLES.has(exec)) {
    addDegradation(segment, 'powershell_or_cmd', `${exec} 命令禁用前缀自动放行`)
    const rawJoined = segment.raw
    if (
      args.some((a) =>
        /^(?:-[eE]|-[eE][cC]|-[eE][nN][cC]|-[eE][nN][cC][oO][dD][eE][dD][cC][oO][mM][mM][aA][nN][dD])$/.test(a),
      ) ||
      /\b(?:iex|Invoke-Expression)\b/i.test(rawJoined) ||
      /(?:^|\s)&\s/.test(rawJoined) ||
      rawJoined.includes('`')
    ) {
      addDegradation(segment, 'powershell_or_cmd', `${exec} 包含编码/动态执行/转义语法`)
    }
  }
}

export function parseShellCommand(
  command: string,
  options: { cwd?: string; platform?: NodeJS.Platform } = {},
): ParsedCommand {
  const raw = command.trim()
  const platform = options.platform ?? process.platform
  if (!raw) {
    return {
      raw,
      segments: [],
      unparsed: false,
      degradations: new Set(),
      reasons: [],
      isPowerShellOrCmd: false,
    }
  }

  const lexed = lexShell(raw)
  const allDegradations = new Set<DegradationCategory>(lexed.globalDegradations)
  const allReasons = [...lexed.globalReasons]
  const segments: ParsedCommandSegment[] = []
  let isPowerShellOrCmd = false

  // Cross-platform PowerShell/cmd dynamic execution & cmdlet detection (do NOT match generic POSIX -e)
  const hasPsDynamicSyntax =
    /\b(?:iex|Invoke-Expression|Remove-Item|Format-Volume|diskpart)\b/i.test(raw) ||
    /(?:^|\s)-(?:ec|enc|EncodedCommand)\s/i.test(raw)
  const hasWinOnlyPsSyntax = platform === 'win32' && (raw.includes('`') || /(?:^|\s)-e\s/i.test(raw))
  if (hasPsDynamicSyntax || hasWinOnlyPsSyntax) {
    isPowerShellOrCmd = true
    addDegradation(
      { degradations: allDegradations, reasons: allReasons },
      'powershell_or_cmd',
      'PowerShell/cmd 命令禁用前缀自动放行',
    )
  }

  for (const rawSeg of lexed.segments) {
    const segDegradations = new Set<DegradationCategory>()
    const segReasons: string[] = []
    const redirects: RedirectInfo[] = []
    const plainTokens: RawToken[] = []

    for (let i = 0; i < rawSeg.tokens.length; i += 1) {
      const token = rawSeg.tokens[i]!
      if (token.isOperator) {
        const next = rawSeg.tokens[i + 1]
        const fdMatch = /^(\d+)/.exec(token.value)
        redirects.push({
          operator: token.value,
          target: next?.value ?? '',
          fd: fdMatch?.[1],
          raw: next ? `${token.value} ${next.raw}` : token.value,
        })
        if (next) i += 1
        continue
      }
      plainTokens.push(token)
    }

    const envAssignments: EnvAssignment[] = []
    const wrappersStripped: string[] = []
    let cursor = 0

    // Leading env assignments and transparent wrappers
    while (cursor < plainTokens.length) {
      const current = plainTokens[cursor]!
      const env = isEnvAssignment(current.value)
      // Only reject if the variable name + '=' itself is quoted/escaped; quoted values like GIT_SSH_COMMAND="sh -c id" are valid env assignments.
      const envNameUnquoted = /^[A-Za-z_]\w*=/.test(current.raw)
      if (env && envNameUnquoted) {
        envAssignments.push(env)
        cursor += 1
        continue
      }
      const lower = normalizeExecutableName(current.value)
      if (lower === 'env') {
        wrappersStripped.push('env')
        cursor += 1
        while (cursor < plainTokens.length) {
          const arg = plainTokens[cursor]!
          if (arg.value === '-S' || arg.value === '--split-string' || arg.value.startsWith('--split-string=')) {
            addDegradation(
              { degradations: segDegradations, reasons: segReasons },
              'shell_keyword',
              '包含 env -S 动态参数拆分，禁用前缀自动放行',
            )
            cursor += 1
            continue
          }
          if (arg.value.startsWith('-')) {
            if (arg.value === '-u' || arg.value === '--unset' || arg.value === '-C' || arg.value === '--chdir') {
              cursor += 2
            } else {
              cursor += 1
            }
            continue
          }
          const innerEnv = isEnvAssignment(arg.value)
          if (innerEnv) {
            envAssignments.push(innerEnv)
            cursor += 1
            continue
          }
          break
        }
        continue
      }
      if (TRANSPARENT_WRAPPERS.has(lower) && !current.quoted && !current.hasExpansion) {
        if (lower === 'command') {
          const next = plainTokens[cursor + 1]?.value
          if (next === '-v' || next === '-V') break
        }
        wrappersStripped.push(lower)
        cursor += 1
        if (lower === 'timeout') {
          while (cursor < plainTokens.length && plainTokens[cursor]!.value.startsWith('-')) {
            const flag = plainTokens[cursor]!.value
            cursor += flag === '-k' || flag === '-s' || flag === '--kill-after' || flag === '--signal' ? 2 : 1
          }
          // Skip duration token
          if (cursor < plainTokens.length) cursor += 1
        } else if (lower === 'nice') {
          if (plainTokens[cursor]?.value === '-n') cursor += 2
          else if (plainTokens[cursor]?.value.startsWith('-')) cursor += 1
        } else if (lower === 'time' && plainTokens[cursor]?.value === '-p') {
          cursor += 1
        } else if (lower === 'stdbuf') {
          while (cursor < plainTokens.length && plainTokens[cursor]!.value.startsWith('-')) cursor += 1
        }
        continue
      }
      break
    }

    const cmdToken = plainTokens[cursor]
    const executableRaw = cmdToken?.value ?? ''
    const executable = executableRaw ? normalizeExecutableName(executableRaw) : ''
    const args = plainTokens.slice(cursor + 1).map((t) => t.value)
    const nonLiteralExecutable = Boolean(cmdToken && (cmdToken.hasExpansion || cmdToken.hasGlob))
    const hasQuotedExecutable = Boolean(
      cmdToken &&
      (cmdToken.quoted || cmdToken.raw.includes("'") || cmdToken.raw.includes('"') || cmdToken.raw.includes('\\')),
    )

    if (POWERSHELL_CMD_EXECUTABLES.has(executable)) isPowerShellOrCmd = true

    const segment: ParsedCommandSegment = {
      raw: rawSeg.raw,
      tokens: plainTokens.slice(cursor).map((t) => t.value),
      executableRaw,
      executable,
      args,
      envAssignments,
      redirects,
      pipedFromPrevious: rawSeg.pipedFromPrevious,
      pipedToNext: rawSeg.pipedToNext,
      wrappersStripped,
      degradations: segDegradations,
      reasons: segReasons,
      nonLiteralExecutable,
      hasQuotedExecutable,
    }

    if (cmdToken) {
      inspectSegmentDegradations(segment, plainTokens, options.cwd)
    }

    for (const cat of segment.degradations) allDegradations.add(cat)
    for (const reason of segment.reasons) {
      if (!allReasons.includes(reason)) allReasons.push(reason)
    }
    segments.push(segment)
  }

  if (segments.length > 1) {
    addDegradation(
      { degradations: allDegradations, reasons: allReasons },
      'compound_command',
      '包含多段复合或管道命令，禁用前缀自动放行与全局始终允许',
    )
  }

  return {
    raw,
    segments,
    unparsed: lexed.unparsed,
    parseError: lexed.parseError,
    degradations: allDegradations,
    reasons: allReasons,
    isPowerShellOrCmd,
  }
}
