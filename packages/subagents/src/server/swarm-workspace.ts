import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'
import type { AgentAccessMode } from '@pi-meme/contracts/agent-access'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fetchWorkspaceBase, gitLine, gitWorktreePaths, workspaceGit, workspaceGitFilters } from './swarm-workspace-git'

export type SwarmWorkspaceMode = 'inherit' | 'share' | 'branch'
type ManagedMode = Exclude<SwarmWorkspaceMode, 'inherit'>
type MemberKey = { swarmId: string; memberId: string }
type PrepareWorkspace = MemberKey & { mode: SwarmWorkspaceMode; sourceCwd: string; accessMode: AgentAccessMode }
type WorkspaceBinding = { mode: SwarmWorkspaceMode; cwd: string; notice?: string }
type WorkspaceRelease = { state: 'absent' | 'removed' } | { state: 'retained'; reason: string; cwd: string }

type Source = {
  sourceCwd: string
  sourceRoot: string
  sourceCommon: string
  sourceIdentity: string
  base: string
}
type CopyRecord = Source & {
  mode: ManagedMode
  copyId: string
  checkoutIdentity: string
  initializedGitIdentity?: string
  gitIdentity?: string
  releaseApproved?: true
}

type ManagedPaths = { copies: string; recordFile: string }
const copiesPath = `${storageLayoutRelativePaths.standaloneWorkspacesDirectory}/swarm`
const recordsPath = `${storageLayoutRelativePaths.stateDirectory}/swarm/workspaces`
const objectIdPattern = /^(?:[\da-f]{40}|[\da-f]{64})$/u
const copyIdPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u

function isWithin(parent: string, target: string) {
  const relative = path.relative(parent, target)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}

function isMissing(cause: unknown) {
  return (cause as NodeJS.ErrnoException).code === 'ENOENT'
}

function keyFor({ swarmId, memberId }: MemberKey) {
  if (!swarmId || !memberId) throw new Error('缺少 Swarm 或成员 ID')
  return createHash('sha256')
    .update(JSON.stringify([swarmId, memberId]))
    .digest('hex')
}

async function directoryIdentity(directory: string) {
  let info
  try {
    info = await lstat(directory, { bigint: true })
  } catch (cause) {
    if (isMissing(cause)) return undefined
    throw cause
  }
  if (!info.isDirectory() || (await realpath(directory)) !== directory)
    throw new Error(`工作目录不是原有的实际目录：${directory}`)
  return `${info.dev}:${info.ino}`
}

async function managedDirectory(root: string, relative: string, create: boolean) {
  let directory = root
  for (const segment of relative.split('/')) {
    directory = path.join(directory, segment)
    if ((await directoryIdentity(directory)) !== undefined || !create) continue
    await mkdir(directory, { mode: 0o700 }).catch((cause: unknown) => {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause
    })
    if (!(await directoryIdentity(directory))) throw new Error(`无法建立 Swarm 目录：${directory}`)
  }
  return directory
}

async function loadRecord(file: string): Promise<CopyRecord | undefined> {
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.nlink !== 1) throw new Error(`成员工作区记录文件无效：${file}`)
    const record = JSON.parse(await readFile(file, 'utf8')) as Partial<CopyRecord> | null
    if (
      !record ||
      (record.mode !== 'share' && record.mode !== 'branch') ||
      typeof record.copyId !== 'string' ||
      !copyIdPattern.test(record.copyId) ||
      typeof record.base !== 'string' ||
      !objectIdPattern.test(record.base) ||
      typeof record.sourceCwd !== 'string' ||
      !path.isAbsolute(record.sourceCwd) ||
      typeof record.sourceRoot !== 'string' ||
      !path.isAbsolute(record.sourceRoot) ||
      !isWithin(record.sourceRoot, record.sourceCwd) ||
      typeof record.sourceCommon !== 'string' ||
      !path.isAbsolute(record.sourceCommon) ||
      typeof record.sourceIdentity !== 'string' ||
      typeof record.checkoutIdentity !== 'string' ||
      (record.initializedGitIdentity !== undefined && typeof record.initializedGitIdentity !== 'string') ||
      (record.gitIdentity !== undefined && typeof record.gitIdentity !== 'string') ||
      (record.releaseApproved !== undefined && record.releaseApproved !== true)
    )
      throw new Error(`成员工作区记录损坏：${file}`)
    return record as CopyRecord
  } catch (cause) {
    if (!isMissing(cause)) throw cause
  }
}

async function saveRecord(file: string, record: CopyRecord) {
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(record)}\n`, { flag: 'wx', mode: 0o600 })
    await rename(temporary, file)
  } finally {
    await unlink(temporary).catch((cause: unknown) => {
      if (!isMissing(cause)) throw cause
    })
  }
}

async function gitRoot(cwd: string) {
  return realpath(gitLine(await workspaceGit(cwd, ['rev-parse', '--show-toplevel'])))
}

async function gitCommon(cwd: string) {
  const value = gitLine(await workspaceGit(cwd, ['rev-parse', '--git-common-dir']))
  return realpath(path.resolve(cwd, value))
}

async function head(cwd: string) {
  return gitLine(await workspaceGit(cwd, ['rev-parse', '--verify', 'HEAD^{commit}']))
}

async function sourceDirectory(directory: string) {
  if (!path.isAbsolute(directory)) throw new Error('源工作目录必须是绝对路径')
  const canonical = await realpath(directory)
  if (!(await directoryIdentity(canonical))) throw new Error('源工作目录不可用')
  return canonical
}

async function resolveSource(sourceCwd: string, dataRoot: string): Promise<Source> {
  let sourceRoot: string
  try {
    sourceRoot = await gitRoot(sourceCwd)
  } catch (cause) {
    if (errorText(cause).includes('not a git repository')) throw new Error('独立副本要求当前项目是 Git 仓库')
    throw cause
  }
  const [base, sourceCommon] = await Promise.all([
    head(sourceRoot).catch((cause: unknown) => {
      throw new Error(`当前 Git 仓库没有可检出的 HEAD 提交：${errorText(cause)}`, { cause })
    }),
    gitCommon(sourceRoot),
  ])
  if (!objectIdPattern.test(base) || !isWithin(sourceRoot, sourceCwd)) throw new Error('无法确定源项目的 Git 工作目录')
  const allowed = path.join(dataRoot, storageLayoutRelativePaths.workspacesDirectory)
  for (const directory of [sourceRoot, sourceCommon]) {
    if (isWithin(directory, dataRoot) || (isWithin(dataRoot, directory) && !isWithin(allowed, directory)))
      throw new Error('源 Git 仓库与 Host 私有数据目录重叠，无法创建独立副本')
  }
  if (isWithin(sourceRoot, path.join(dataRoot, copiesPath))) throw new Error('源仓库不能包含 Swarm 副本目录')
  const sourceIdentity = await directoryIdentity(sourceCommon)
  if (!sourceIdentity) throw new Error('源 Git 仓库对象目录不可用')
  const relative = path.relative(sourceRoot, sourceCwd).split(path.sep).join('/')
  if (relative) {
    const type = await workspaceGit(sourceRoot, ['cat-file', '-t', `${base}:${relative}`]).catch(() => '')
    if (gitLine(type) !== 'tree') throw new Error('当前子目录未包含在源仓库的 HEAD 提交中')
  }
  return { sourceCwd, sourceRoot, sourceCommon, sourceIdentity, base }
}

function copyCwd(root: string, record: CopyRecord) {
  return path.join(root, path.relative(record.sourceRoot, record.sourceCwd))
}

async function workspaceBinding(
  root: string,
  record: CopyRecord,
  accessMode: AgentAccessMode,
): Promise<WorkspaceBinding> {
  const cwd = copyCwd(root, record)
  if (!(await directoryIdentity(cwd))) throw new Error('成员工作副本缺少项目子目录')
  const limitedGit =
    process.platform === 'win32' && accessMode !== 'full-access' && (record.mode === 'share' || cwd !== root)
  return {
    mode: record.mode,
    cwd,
    ...(limitedGit ? { notice: '当前 Windows 受限权限允许访问成员文件，Git 管理目录在授权范围外' } : {}),
  }
}

async function assertSource(record: CopyRecord) {
  if (
    (await directoryIdentity(record.sourceCommon)) !== record.sourceIdentity ||
    (await gitCommon(record.sourceRoot)) !== record.sourceCommon
  )
    throw new Error('源 Git 仓库已移动或替换')
}

async function gitPointer(file: string) {
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1) throw new Error('成员工作树的 Git 登记文件已变化')
  return gitLine(await readFile(file, 'utf8'))
}

async function verifyCheckout(root: string, record: CopyRecord) {
  if ((await directoryIdentity(root)) !== record.checkoutIdentity) throw new Error('成员工作副本已移动或替换')
  const dotGit = path.join(root, '.git')
  let gitDir = dotGit
  let common = dotGit
  if (record.mode === 'share') {
    await assertSource(record)
    const pointer = await gitPointer(dotGit)
    common = record.sourceCommon
    gitDir = path.join(common, 'worktrees', record.copyId)
    if (!pointer.startsWith('gitdir: ') || path.resolve(root, pointer.slice('gitdir: '.length)) !== gitDir)
      throw new Error('成员工作树的 Git 登记位置已变化')
  }
  const identity = await directoryIdentity(gitDir)
  if (!identity || (record.gitIdentity !== undefined && record.gitIdentity !== identity))
    throw new Error('成员工作副本的 Git 目录已经变化')
  if (record.mode === 'share' && path.resolve(gitDir, await gitPointer(path.join(gitDir, 'gitdir'))) !== dotGit)
    throw new Error('成员工作树登记已指向其他目录')
  const [actualRoot, actualCommon] = await Promise.all([gitRoot(root), gitCommon(root)])
  if (actualRoot !== root || actualCommon !== common) throw new Error('成员工作副本已指向其他 Git 仓库')
  return identity
}

async function checkoutChanges(root: string, record: CopyRecord) {
  if ((await head(root)) !== record.base) return '当前 HEAD 已变化，可能包含尚未交接的提交'
  const filters = await workspaceGitFilters(root)
  const index = await workspaceGit(root, ['ls-files', '-v', '--stage', '-z'])
  for (const entry of index.split('\0')) {
    if (/^[a-zS] /u.test(entry)) return 'Git 索引含已隐藏的文件变更，需先检查副本'
    if (!entry.startsWith('H 160000 ')) continue
    const submodule = path.resolve(root, entry.slice(entry.indexOf('\t') + 1))
    if (!isWithin(root, submodule) || ((await directoryIdentity(submodule)) && (await readdir(submodule)).length))
      return '副本包含已初始化的子模块，需先检查子模块改动'
  }
  const status = await workspaceGit(root, [
    ...filters,
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--ignored=matching',
    '--ignore-submodules=all',
  ])
  if (status) return '副本含已暂存、未暂存、未跟踪或忽略的文件，需先交接'
  if (record.mode === 'share') {
    const history = await workspaceGit(root, ['reflog', 'show', '--format=%H', 'HEAD'])
    if (history.split(/\r?\n/u).some((sha) => sha && sha !== record.base))
      return '工作树的 HEAD 历史含其他提交，需先交接'
  } else {
    const registrations = await gitWorktreePaths(root)
    if (registrations.length !== 1 || path.relative(root, registrations[0]!) !== '') return '独立副本还连接其他工作树'
    const refs = await workspaceGit(root, ['for-each-ref', '--format=%(refname)'])
    if (gitLine(refs) !== 'refs/heads/swarm') return '独立副本含新增或修改的 Git 引用，需先交接'
    const commits = await workspaceGit(root, ['rev-list', '--max-count=1', '--all', '--reflog', '--not', record.base])
    if (commits) return '独立副本的引用或历史含尚未交接的提交'
  }
  return undefined
}

/** 生命周期由 Host 在根会话授权后调用。成员停机完成后才允许释放其副本。 */
export class SwarmWorkspaceManager {
  private operations = new Map<string, Promise<unknown>>()

  constructor(private readonly dataRoot: string) {}

  private async serialized<T>(member: MemberKey, operation: (key: string) => Promise<T>) {
    const key = keyFor(member)
    const previous = this.operations.get(key) ?? Promise.resolve()
    const pending = previous.then(
      () => operation(key),
      () => operation(key),
    )
    this.operations.set(key, pending)
    try {
      return await pending
    } finally {
      if (this.operations.get(key) === pending) this.operations.delete(key)
    }
  }

  private async paths(root: string, key: string, create: boolean): Promise<ManagedPaths> {
    const records = await managedDirectory(root, recordsPath, create)
    const copies = await managedDirectory(root, copiesPath, create)
    return { copies, recordFile: path.join(records, `${key}.json`) }
  }

  async prepare(input: PrepareWorkspace): Promise<WorkspaceBinding> {
    const mode = input.mode
    if (mode === 'inherit') return { mode, cwd: await sourceDirectory(input.sourceCwd) }
    if (mode !== 'share' && mode !== 'branch') throw new Error('工作区方式无效')
    return this.serialized(input, async (key) => {
      const sourceCwd = await sourceDirectory(input.sourceCwd)
      const dataRoot = await realpath(this.dataRoot)
      let paths = await this.paths(dataRoot, key, false)
      let record = await loadRecord(paths.recordFile)
      if (record && (record.sourceCwd !== sourceCwd || record.mode !== mode))
        throw new Error('成员已有不同来源或方式的工作副本')
      if (record?.gitIdentity !== undefined) {
        const root = path.join(paths.copies, record.copyId)
        if (record.releaseApproved || (await directoryIdentity(`${root}.retiring`)))
          throw new Error('成员工作副本正在回收')
        await verifyCheckout(root, record)
        return workspaceBinding(root, record, input.accessMode)
      }
      if (input.accessMode !== 'workspace-write' && input.accessMode !== 'full-access')
        throw new Error('当前权限只能继承现有工作目录，创建独立副本需要工作区写入权限')
      if (!record) {
        const source = await resolveSource(sourceCwd, dataRoot)
        paths = await this.paths(dataRoot, key, true)
        const copyId = randomUUID()
        const root = path.join(paths.copies, copyId)
        await mkdir(root, { mode: 0o700 })
        const checkoutIdentity = await directoryIdentity(root)
        if (!checkoutIdentity) throw new Error('成员工作副本目录未能创建')
        record = { ...source, mode, copyId, checkoutIdentity }
        await saveRecord(paths.recordFile, record)
      }
      return this.complete(paths, record, input.accessMode)
    })
  }

  private async complete(
    paths: ManagedPaths,
    record: CopyRecord,
    accessMode: AgentAccessMode,
  ): Promise<WorkspaceBinding> {
    const root = path.join(paths.copies, record.copyId)
    try {
      if ((await directoryIdentity(root)) !== record.checkoutIdentity) throw new Error('成员工作副本已移动或替换')
      const entries = await readdir(root)
      if (!entries.length && record.mode === 'share') {
        await assertSource(record)
        await directoryIdentity(path.join(record.sourceCommon, 'worktrees'))
        await workspaceGit(record.sourceRoot, ['worktree', 'add', '--no-checkout', '--detach', '--', root, record.base])
      }
      if (record.mode === 'share' && (!entries.length || (entries.length === 1 && entries[0] === '.git'))) {
        await verifyCheckout(root, record)
        const index = await workspaceGit(root, ['ls-files', '--stage', '-z'])
        if (
          !index &&
          (await head(root)) === record.base &&
          (await workspaceGit(root, ['ls-tree', '-z', record.base]))
        ) {
          const filters = await workspaceGitFilters(root)
          await workspaceGit(root, [
            ...filters,
            'restore',
            `--source=${record.base}`,
            '--staged',
            '--worktree',
            '--',
            ':/',
          ])
        }
      }
      if (record.mode === 'branch' && !entries.length) {
        const objectFormat = record.base.length === 64 ? 'sha256' : 'sha1'
        await workspaceGit(root, ['init', '--quiet', '--template=', `--object-format=${objectFormat}`])
        const initializedGitIdentity = await directoryIdentity(path.join(root, '.git'))
        if (!initializedGitIdentity) throw new Error('独立副本的 Git 目录未能创建')
        record = { ...record, initializedGitIdentity }
        await saveRecord(paths.recordFile, record)
      }
      if (record.mode === 'branch' && (!entries.length || (entries.length === 1 && entries[0] === '.git')))
        await this.completeClone(root, record)
      const gitIdentity = await verifyCheckout(root, record)
      const changes = await checkoutChanges(root, record)
      if (changes) throw new Error(changes)
      const binding = await workspaceBinding(root, record, accessMode)
      await saveRecord(paths.recordFile, { ...record, gitIdentity })
      return binding
    } catch (cause) {
      throw new Error(`成员工作副本尚未就绪，目录保留于 ${root}：${errorText(cause)}`, { cause })
    }
  }

  private async completeClone(root: string, record: CopyRecord) {
    const dotGit = path.join(root, '.git')
    if (!record.initializedGitIdentity || (await directoryIdentity(dotGit)) !== record.initializedGitIdentity)
      throw new Error('待初始化副本的 Git 目录已变化')
    const [actualRoot, actualCommon, refs, indexed] = await Promise.all([
      gitRoot(root),
      gitCommon(root),
      workspaceGit(root, ['for-each-ref', '--format=%(refname)']),
      workspaceGit(root, ['ls-files', '--stage', '-z']),
    ])
    if (actualRoot !== root || actualCommon !== dotGit) throw new Error('待初始化副本已指向其他 Git 仓库')
    // 空提交也可能已检出。若已有引用或索引，保留现场并交给后续完整性检查。
    if (refs || indexed) return
    const symbolicHead = await workspaceGit(root, ['symbolic-ref', '--quiet', 'HEAD'])
    if (!symbolicHead.startsWith('refs/heads/')) throw new Error('待初始化副本的 HEAD 已变化')
    await assertSource(record)
    await fetchWorkspaceBase(root, record.sourceRoot, record.base)
    const filters = await workspaceGitFilters(root)
    await workspaceGit(root, [...filters, 'checkout', '--quiet', '-b', 'swarm', record.base])
  }

  async release(member: MemberKey): Promise<WorkspaceRelease> {
    return this.serialized(member, async (key) => {
      const paths = await this.paths(await realpath(this.dataRoot), key, false)
      const record = await loadRecord(paths.recordFile)
      if (!record) return { state: 'absent' }
      const root = path.join(paths.copies, record.copyId)
      const retiring = `${root}.retiring`
      let retainedAt = root
      try {
        const identity = await directoryIdentity(root)
        if (identity !== undefined && (record.releaseApproved || identity !== record.checkoutIdentity))
          throw new Error('成员工作副本已被移动或替换')
        const retiringIdentity = record.mode === 'branch' ? await directoryIdentity(retiring) : undefined
        if (retiringIdentity !== undefined) {
          retainedAt = retiring
          if (identity !== undefined || retiringIdentity !== record.checkoutIdentity)
            throw new Error('待回收的独立副本已变化')
          await this.removeClone(paths, record, retiring)
        } else if (identity === undefined || (record.gitIdentity === undefined && !(await readdir(root)).length)) {
          if (record.mode === 'share') {
            await assertSource(record)
            if ((await gitWorktreePaths(record.sourceRoot)).some((directory) => path.relative(root, directory) === ''))
              throw new Error('源仓库仍登记该工作树，需检查其当前状态')
          }
          if (identity !== undefined) await rmdir(root)
        } else {
          await verifyCheckout(root, record)
          const changes = await checkoutChanges(root, record)
          if (changes) throw new Error(changes)
          if ((await directoryIdentity(root)) !== identity) throw new Error('成员工作副本已变化，请重试')
          if (record.mode === 'share') {
            const filters = await workspaceGitFilters(root)
            await workspaceGit(record.sourceRoot, [...filters, 'worktree', 'remove', '--', root])
          } else {
            await rename(root, retiring)
            retainedAt = retiring
            await this.removeClone(paths, record, retiring)
          }
        }
        await unlink(paths.recordFile)
        return { state: 'removed' }
      } catch (cause) {
        return { state: 'retained', cwd: copyCwd(retainedAt, record), reason: errorText(cause) }
      }
    })
  }

  private async removeClone(paths: ManagedPaths, record: CopyRecord, root: string) {
    // 已移离原成员路径，再核对最后的写入。删除途中重启时只继续本副本的已批准清理。
    if (!record.releaseApproved) {
      await verifyCheckout(root, record)
      const changes = await checkoutChanges(root, record)
      if (changes) throw new Error(changes)
      await saveRecord(paths.recordFile, { ...record, releaseApproved: true })
    }
    if ((await directoryIdentity(root)) !== record.checkoutIdentity) throw new Error('待回收的独立副本已变化')
    await rm(root, { recursive: true })
  }
}
