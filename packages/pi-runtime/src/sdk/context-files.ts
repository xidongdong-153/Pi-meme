import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { assertPublicHostPath } from './private-host-files'

export type AgentContextFile = { path: string; content: string }

export function assertDesktopInstructionPath(directory: string, target: string, dataRoot: string) {
  const relative = path.relative(directory, target)
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw new Error(`指令文件超出允许目录：${target}`)
  if (path.relative(directory, dataRoot) === '' && path.extname(target).toLowerCase() !== '.md')
    throw new Error('全局指令文件必须是 Markdown 文件')
  assertPublicHostPath(dataRoot, target)
}

function readInstruction(directory: string, filename: string, root: string): AgentContextFile | undefined {
  const candidate = path.join(directory, filename)
  if (!lstatSync(candidate, { throwIfNoEntry: false })) return undefined
  const resolved = realpathSync(candidate)
  assertDesktopInstructionPath(directory, resolved, root)
  const before = lstatSync(resolved)
  if (!before.isFile()) throw new Error(`指令路径必须是普通文件：${resolved}`)
  const handle = openSync(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = fstatSync(handle)
    if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino || realpathSync(candidate) !== resolved)
      throw new Error('指令文件在读取期间被替换')
    return { path: resolved, content: readFileSync(handle, 'utf8') }
  } finally {
    closeSync(handle)
  }
}

function readAgents(directory: string, root: string) {
  return (
    readInstruction(directory, layout.agentsOverrideFile, root) ?? readInstruction(directory, layout.agentsFile, root)
  )
}

/** 用已校验的正文覆盖 SDK 解析器，避免它把正文当文件名再次读取。 */
export function createDesktopInstructionLoader(cwd: string, agentDir: string) {
  const root = realpathSync(agentDir)
  const project = realpathSync(cwd)
  const effective = (filename: string) =>
    readInstruction(project, path.join('.pi', filename), root) ?? readInstruction(root, filename, root)
  let system: AgentContextFile | undefined
  let append: AgentContextFile | undefined
  return {
    options: {
      noContextFiles: true,
      agentsFilesOverride: () => ({
        agentsFiles: [readAgents(root, root), readAgents(project, root)].filter(
          (file): file is AgentContextFile => file !== undefined,
        ),
      }),
      systemPrompt: '',
      appendSystemPrompt: [],
      systemPromptOverride: () => {
        system = effective(layout.systemFile)
        return system?.content.replace(/^\uFEFF/, '')
      },
      appendSystemPromptOverride: () => {
        append = effective(layout.appendSystemFile)
        return append ? [append.content.replace(/^\uFEFF/, '')] : []
      },
    },
    sources: {
      getSystemPromptSource: () => system && { path: system.path },
      getAppendSystemPromptSources: () => (append ? [{ path: append.path }] : []),
    },
  }
}
