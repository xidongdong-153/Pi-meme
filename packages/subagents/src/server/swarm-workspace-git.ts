import { execFile } from 'node:child_process'
import { devNull } from 'node:os'
import { promisify } from 'node:util'

const run = promisify(execFile)
const gitOptions = [
  '--no-optional-locks',
  '-c',
  `core.hooksPath=${devNull}`,
  '-c',
  'core.fsmonitor=false',
  '-c',
  'gc.auto=0',
  '-c',
  'maintenance.auto=false',
  '-c',
  'submodule.recurse=false',
]

function gitEnvironment() {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LC_ALL: 'C',
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_TERMINAL_PROMPT: '0',
  }
  // 仓库、对象和索引必须由本次已授权的目录决定。
  for (const key of Object.keys(env)) {
    if (
      /^GIT_(?:DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX|QUARANTINE_PATH)$/i.test(
        key,
      ) ||
      /^(?:GIT_CONFIG|GIT_ALLOW_PROTOCOL)$/iu.test(key)
    ) {
      delete env[key]
    }
  }
  return env
}

export async function workspaceGit(
  cwd: string,
  args: string[],
  options: { localFetch?: boolean; emptyConfigMatch?: boolean } = {},
) {
  const env = gitEnvironment()
  // 除显式授权的本地导入外，Git 操作不连接其他仓库。
  env.GIT_ALLOW_PROTOCOL = options.localFetch ? 'file' : ''
  try {
    const result = await run('git', ['-C', cwd, ...gitOptions, ...args], {
      env,
      maxBuffer: 2 * 1024 * 1024,
      timeout: 180_000,
      windowsHide: true,
    })
    return result.stdout
  } catch (cause) {
    const failure = cause as { code?: number | string; stderr?: string; killed?: boolean; message?: string }
    if (failure.code === 'ENOENT') throw new Error('当前 Host 找不到 Git')
    if (failure.killed) throw new Error('成员工作副本的 Git 操作超时')
    if (options.emptyConfigMatch && failure.code === 1 && !failure.stderr) return ''
    throw new Error(failure.stderr?.trim() || failure.message || '成员工作副本的 Git 操作失败')
  }
}

async function gitConfigMatches(cwd: string, pattern: string, namesOnly = false) {
  const options = namesOnly ? ['--name-only'] : []
  const output = await workspaceGit(cwd, ['config', '--null', ...options, '--get-regexp', pattern], {
    emptyConfigMatch: true,
  })
  return output.split('\0').filter(Boolean)
}

/** Host 操作使用 Git 对象中的内容，不执行项目定义的外部过滤器。 */
export async function workspaceGitFilters(cwd: string) {
  const names = new Set<string>()
  for (const key of await gitConfigMatches(cwd, '^filter\\.', true)) {
    const name = /^filter\.(.+)\.(?:clean|smudge|process|required)$/su.exec(key)?.[1]
    if (name === undefined) continue
    if (name.includes('=')) throw new Error('Git 过滤器名无法安全解析')
    names.add(name)
  }
  return [...names].flatMap((name) => [
    '-c',
    `filter.${name}.clean=`,
    '-c',
    `filter.${name}.smudge=`,
    '-c',
    `filter.${name}.process=`,
    '-c',
    `filter.${name}.required=false`,
  ])
}

/** 只导入实际源仓库的固定提交，不添加远程地址或共享对象目录。 */
export async function fetchWorkspaceBase(cwd: string, source: string, commit: string) {
  const [entries, remoteKeys] = await Promise.all([
    gitConfigMatches(cwd, '^(protocol\\.(file\\.)?allow|url\\..*\\.insteadof)$'),
    gitConfigMatches(cwd, '^remote\\.', true),
  ])
  const config = entries.map((entry) => {
    const newline = entry.indexOf('\n')
    return newline < 0 ? ([entry, ''] as const) : ([entry.slice(0, newline), entry.slice(newline + 1)] as const)
  })
  const policy = new Map(config)
  const filePolicy = policy.get('protocol.file.allow') ?? policy.get('protocol.allow') ?? 'user'
  const allowedProtocols = process.env.GIT_ALLOW_PROTOCOL?.split(':')
  const fromUser = process.env.GIT_PROTOCOL_FROM_USER
  const userTransport = fromUser === undefined || /^(?:1|true|yes|on)$/iu.test(fromUser)
  if (
    (allowedProtocols !== undefined && !allowedProtocols.includes('file')) ||
    (allowedProtocols === undefined && filePolicy !== 'always' && (filePolicy !== 'user' || !userTransport))
  ) {
    throw new Error('当前 Git 配置禁止从本地仓库创建独立副本')
  }
  if (
    config.some(([key, value]) => key.startsWith('url.') && source.startsWith(value)) ||
    remoteKeys.some((key) => key.startsWith(`remote.${source}.`))
  ) {
    throw new Error('当前 Git 配置会改写源仓库地址，无法直接创建本地副本')
  }
  await workspaceGit(cwd, ['fetch', '--no-tags', '--no-recurse-submodules', '--update-shallow', '--', source, commit], {
    localFetch: true,
  })
}

export function gitLine(text: string) {
  return text.replace(/\r?\n$/u, '')
}

export async function gitWorktreePaths(cwd: string) {
  const output = await workspaceGit(cwd, ['worktree', 'list', '--porcelain', '-z'])
  return output.split('\0').flatMap((field) => (field.startsWith('worktree ') ? [field.slice('worktree '.length)] : []))
}
