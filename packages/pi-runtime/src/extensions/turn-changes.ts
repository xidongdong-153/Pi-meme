import { constants } from 'node:fs'
import { access, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ExtensionContext, InlineExtension } from '@earendil-works/pi-coding-agent'
import type { AccessSandboxOperations } from '../sdk/access-sandbox'
import type { PiSdk } from '../sdk/load'
import { recordFileChange, type FileChangeRecord } from '../turn-change-store'
import { generateFilePatch } from '../file-patch'
import { resolvePotentialFile } from '../sdk/private-host-files'
import { containsCanonicalPath } from '../sdk/sandbox-paths'
import type { ExecutionGrant, ExecutionGrantMap } from '../permissions/execution-grant'

async function hasGrantedWritePath(target: string, grant?: ExecutionGrant): Promise<boolean> {
  if (!grant?.extraWritePaths?.length) return false
  const resolved = await resolvePotentialFile(target)
  for (const allowed of grant.extraWritePaths) {
    const resolvedAllowed = await resolvePotentialFile(allowed)
    if (containsCanonicalPath(resolvedAllowed, resolved)) return true
  }
  return false
}

/** 在 SDK 的文件写入队列内捕获前后内容，直接调用与嵌套调用共用此路径。 */
export function createTurnChangesExtension(
  sdk: PiSdk,
  cwd: string,
  sandbox?: AccessSandboxOperations,
  onSaved?: (entryId: string, revision: string) => void,
  record?: (change: FileChangeRecord) => Promise<string>,
  grants?: ExecutionGrantMap,
): Exclude<InlineExtension, (...args: never[]) => unknown> {
  return {
    name: 'pi-meme-turn-changes',
    factory: (pi) => {
      const changes = new Map<string, { patch: string; created: boolean }>()
      pi.on('tool_result', (event) => {
        const change = changes.get(event.toolCallId)
        changes.delete(event.toolCallId)
        if (!change || event.isError) return
        return { details: { ...((event.details as object | undefined) ?? {}), ...change } }
      })
      const useHostWrite = (grant?: ExecutionGrant) => !sandbox || grant?.mode === 'host'
      const writer = (id: string, ctx: ExtensionContext, signal?: AbortSignal, grant?: ExecutionGrant) => {
        const sessionFile = ctx.sessionManager.getSessionFile()
        const userEntry = ctx.sessionManager
          .getBranch()
          .findLast((entry) => entry.type === 'message' && entry.message.role === 'user')
        const entryId = userEntry?.id
        return async (target: string, content: string) => {
          const grantedWrite = grant ? await hasGrantedWritePath(target, grant) : false
          if (!useHostWrite(grant) && !grantedWrite) await sandbox!.assertWritable(target)
          let before: Buffer | null
          try {
            before = await readFile(target)
          } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
            before = null
          }
          if (useHostWrite(grant)) {
            await writeFile(target, content, 'utf8')
          } else if (grantedWrite && grant) {
            let error = ''
            const result = await sandbox!.run(
              process.platform === 'win32' ? process.execPath : '/usr/bin/tee',
              process.platform === 'win32'
                ? ['-e', 'require("node:fs").writeFileSync(process.argv[1],require("node:fs").readFileSync(0))', target]
                : [target],
              {
                cwd,
                input: content,
                grant: { extraWritePaths: grant.extraWritePaths },
                onData: (chunk) => {
                  error = (error + chunk.toString()).slice(-4096)
                },
                timeout: 30,
                signal,
              },
            )
            if (result.exitCode !== 0) throw new Error(error || `当前权限不允许写入路径：${target}`)
          } else {
            await sandbox!.writeFile(target, content, signal)
          }
          changes.set(id, {
            patch: generateFilePatch(sdk, path.relative(cwd, target), before?.toString('utf8') ?? '', content),
            created: before === null,
          })
          if (sessionFile && entryId) {
            const canonical = await realpath(target)
            const after = Buffer.from(content)
            const revision = record
              ? await record({
                  sessionFile,
                  entryId,
                  cwd,
                  target: canonical,
                  before: before?.toString('base64') ?? null,
                  after: after.toString('base64'),
                })
              : await recordFileChange(sessionFile, entryId, cwd, canonical, before, after)
            onSaved?.(entryId, revision)
          }
        }
      }
      const write = sdk.createWriteToolDefinition(cwd)
      pi.registerTool({
        ...write,
        execute: async (id, params, signal, update, ctx) => {
          const grant = grants?.consume(id, params)
          try {
            return await sdk
              .createWriteToolDefinition(cwd, {
                operations: {
                  mkdir: async (directory) => {
                    if (useHostWrite(grant)) {
                      await mkdir(directory, { recursive: true })
                    } else if (grant?.extraWritePaths?.length && (await hasGrantedWritePath(directory, grant))) {
                      let error = ''
                      const result = await sandbox!.run(
                        process.platform === 'win32' ? process.execPath : '/bin/mkdir',
                        process.platform === 'win32'
                          ? ['-e', 'require("node:fs").mkdirSync(process.argv[1],{recursive:true})', directory]
                          : ['-p', directory],
                        {
                          cwd,
                          grant: { extraWritePaths: grant.extraWritePaths },
                          onData: (chunk) => {
                            error = (error + chunk.toString()).slice(-4096)
                          },
                          timeout: 30,
                          signal,
                        },
                      )
                      if (result.exitCode !== 0) throw new Error(error || `当前权限不允许创建目录：${directory}`)
                    } else {
                      await sandbox!.mkdir(directory, signal)
                    }
                  },
                  writeFile: writer(id, ctx, signal, grant),
                },
              })
              .execute(id, params, signal, update, ctx)
          } finally {
            grants?.discard(id)
          }
        },
      })
      const edit = sdk.createEditToolDefinition(cwd)
      pi.registerTool({
        ...edit,
        execute: async (id, params, signal, update, ctx) => {
          const grant = grants?.consume(id, params)
          try {
            return await sdk
              .createEditToolDefinition(cwd, {
                operations: {
                  readFile,
                  access: async (target) => {
                    if (!useHostWrite(grant) && !(grant && (await hasGrantedWritePath(target, grant)))) {
                      await sandbox!.assertWritable(target)
                    }
                    await access(path.resolve(target), constants.R_OK | constants.W_OK)
                  },
                  writeFile: writer(id, ctx, signal, grant),
                },
              })
              .execute(id, params, signal, update, ctx)
          } finally {
            grants?.discard(id)
          }
        },
      })
    },
  }
}
