import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { storageLayoutRelativePaths } from '@pi-meme/contracts/storage-paths'

export type PiRuntimePaths = {
  dataRoot: string
  agentDir: string
  authDirectory: string
  tmpDirectory: string
  cacheDirectory: string
  sessionHistoryCacheDirectory: string
  skillsDirectory: string
  builtinSkillsDirectory: string
  sessionsDirectory: string
  temporarySessionsDirectory?: string
  temporaryRoot?: string
  workspaceDataRoot: string
  workspaceKey: (cwd: string) => string
  sessionDirectory: (cwd: string) => string
  workspaceDirectory: (cwd: string) => string
}

export function normalizeWorkspacePath(cwd: string) {
  try {
    return realpathSync.native(cwd)
  } catch {
    return path.resolve(cwd)
  }
}

export function workspaceKey(cwd: string) {
  return createHash('sha256').update(normalizeWorkspacePath(cwd)).digest('hex')
}

export function createPiRuntimePaths(dataRoot: string): PiRuntimePaths {
  const rel = storageLayoutRelativePaths
  const root = path.resolve(dataRoot)
  const sessionsDirectory = path.join(root, rel.sessionsDirectory)
  const workspaceDataRoot = path.join(root, rel.workspacesConfigDirectory)
  return {
    dataRoot: root,
    agentDir: root,
    authDirectory: path.join(root, rel.authDirectory),
    tmpDirectory: path.join(root, rel.tmpDirectory),
    cacheDirectory: path.join(root, rel.cacheDirectory),
    sessionHistoryCacheDirectory: path.join(root, rel.sessionHistoryCacheDirectory),
    skillsDirectory: path.join(root, rel.skillsDirectory),
    builtinSkillsDirectory: path.join(root, rel.builtinSkillsDirectory),
    sessionsDirectory,
    temporarySessionsDirectory: path.join(root, rel.temporarySessionsDirectory),
    workspaceDataRoot,
    workspaceKey,
    sessionDirectory: (cwd) => path.join(sessionsDirectory, workspaceKey(cwd)),
    workspaceDirectory: (cwd) => path.join(workspaceDataRoot, workspaceKey(cwd)),
  }
}

export function createTemporaryRuntimePaths(base: PiRuntimePaths, temporaryRoot: string): PiRuntimePaths {
  const sessionsDirectory = path.join(temporaryRoot, 'sessions')
  const cacheDirectory = path.join(temporaryRoot, 'cache')
  return {
    ...base,
    cacheDirectory,
    sessionHistoryCacheDirectory: path.join(cacheDirectory, 'session-history'),
    sessionsDirectory,
    temporaryRoot,
    sessionDirectory: (cwd) => path.join(sessionsDirectory, base.workspaceKey(cwd)),
  }
}
