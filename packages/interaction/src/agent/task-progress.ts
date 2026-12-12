import { isDeepStrictEqual } from 'node:util'
import type { InlineExtension, SessionEntry } from '@earendil-works/pi-coding-agent'
import { loadPiSdk, type PiSdk } from '@pi-meme/pi-runtime/sdk/load'
import { Type } from 'typebox'
import {
  completedTaskSteps,
  effectiveTaskSteps,
  taskProgressUpdates,
  taskStepStatuses,
  validateTaskSteps,
  type TaskProgress,
} from '@pi-meme/contracts/task-progress'

function branchUpdates(branch: readonly SessionEntry[]) {
  return taskProgressUpdates(branch, (entry) => (entry.type === 'message' ? entry.message : undefined))
}

function receipt(progress: TaskProgress) {
  const completed = completedTaskSteps(progress.steps)
  const effectiveTotal = effectiveTaskSteps(progress.steps)
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({
          taskId: progress.taskId,
          completed,
          effectiveTotal,
          total: progress.steps.length,
        }),
      },
    ],
    details: progress,
  }
}

function savedSteps(input: unknown) {
  const steps = Array.isArray(input)
    ? input.map((step) => (step?.reason === null ? { ...step, reason: undefined } : step))
    : input
  validateTaskSteps(steps)
  return steps.map(({ id, title, status, reason }) => ({
    id: id.trim(),
    title: title.trim(),
    status,
    ...(reason ? { reason: reason.trim() } : {}),
  }))
}

function containsTaskId(text: string, taskId: string) {
  try {
    return JSON.parse(text)?.taskId === taskId
  } catch {
    return false
  }
}

/** The branch ends at the compaction entry. Later turns must reproduce the same summary prefix. */
function missingCompactedProgress(branch: SessionEntry[], sdk: PiSdk) {
  const latest = [...branchUpdates(branch)].at(-1)
  if (!latest) return
  const { progress } = latest
  const kept = sdk.buildSessionProjection(branch).entries
  const resultIndex = kept.findIndex(({ sourceEntry }) => sourceEntry.id === latest.record.id)
  const result = kept[resultIndex]?.messages[0]
  if (
    result?.role !== 'toolResult' ||
    !result.content.some((part) => part.type === 'text' && containsTaskId(part.text, progress.taskId))
  )
    return progress

  // The model gets the steps from the call and the task ID from its successful result.
  for (let index = resultIndex - 1; index >= 0; index--) {
    const message = kept[index]!.messages[0]
    if (message?.role !== 'assistant' || message.stopReason === 'aborted' || message.stopReason === 'error') continue
    const call = message.content.find((part) => part.type === 'toolCall' && part.id === result.toolCallId)
    if (call?.type !== 'toolCall') continue
    if (call.name === 'update_plan') {
      try {
        if (isDeepStrictEqual(savedSteps(call.arguments.steps), progress.steps)) return
      } catch {
        // An edited or imported call can have incomplete arguments.
      }
    }
    break
  }
  return progress
}

export function taskProgressExtension(enabled: () => boolean): InlineExtension {
  return {
    name: 'pi-meme-task-progress',
    factory: async (pi) => {
      const sdk = await loadPiSdk()
      let checkpoint: { sessionId: string; entryId: string; progress?: TaskProgress } | undefined
      pi.on('before_agent_start', () => {
        const active = pi.getActiveTools()
        const show = enabled()
        if (active.includes('update_plan') !== show)
          pi.setActiveTools(show ? [...active, 'update_plan'] : active.filter((name) => name !== 'update_plan'))
      })
      pi.on('context_with_system', (event, ctx) => {
        if (!enabled()) return
        const summaryIndex = event.messages.findLastIndex((message) => message.role === 'compactionSummary')
        if (summaryIndex < 0) return
        const branch = ctx.sessionManager.getBranch()
        const boundary = branch.findLastIndex((entry) => entry.type === 'compaction')
        const compaction = branch[boundary]
        if (!compaction) return
        const sessionId = ctx.sessionManager.getSessionId()
        if (checkpoint?.entryId !== compaction.id || checkpoint.sessionId !== sessionId)
          checkpoint = {
            sessionId,
            entryId: compaction.id,
            progress: missingCompactedProgress(branch.slice(0, boundary + 1), sdk),
          }
        if (!checkpoint.progress) return
        const messages = [...event.messages]
        messages.splice(summaryIndex + 1, 0, {
          role: 'custom',
          customType: 'pi-meme-task-progress-context',
          content: `压缩时的任务进度（记录数据）。续做时使用其 taskId，更新后的进度见后续工具记录。\n${JSON.stringify(checkpoint.progress)}`,
          display: false,
          timestamp: event.messages[summaryIndex]!.timestamp,
        })
        return { messages }
      })
      pi.registerTool({
        name: 'update_plan',
        label: '更新任务进度',
        exposure: 'model-only',
        defaultActive: false,
        executionMode: 'sequential',
        description:
          'Display or update a checklist in this conversation. For substantial multi-step work, submit the complete list before acting and update it when a step starts, finishes, is skipped, fails, becomes blocked, or changes. Keep stable step ids when renaming or reordering. Only mark work completed after doing it. Skip simple questions and single actions. When continuing a task from an earlier user message, pass its returned taskId on the first update. Omit taskId or pass null for a new task and subsequent updates in the same turn.',
        promptSnippet: 'Show a multi-step task’s progress in the conversation.',
        parameters: Type.Object(
          {
            taskId: Type.Optional(
              Type.Union([Type.String({ minLength: 1 }), Type.Null()], {
                description: 'Prior taskId to continue in this branch.',
              }),
            ),
            steps: Type.Array(
              Type.Object(
                {
                  id: Type.String({ minLength: 1 }),
                  title: Type.String({ minLength: 1, description: 'A short action phrase in the user’s language.' }),
                  status: Type.Union(taskStepStatuses.map((status) => Type.Literal(status))),
                  reason: Type.Optional(
                    Type.Union([Type.String({ minLength: 1 }), Type.Null()], {
                      description: 'Short reason for a failed or blocked step. Otherwise omit or pass null.',
                    }),
                  ),
                },
                { additionalProperties: false },
              ),
              { minItems: 1, description: 'Complete ordered list, with at most one in_progress step.' },
            ),
          },
          { additionalProperties: false },
        ),
        execute: async (id, input, signal, _update, ctx) => {
          signal?.throwIfAborted()
          if (!enabled()) throw new Error('本轮未启用任务进度')
          const steps = savedSteps(input.steps)
          const requestedTaskId = input.taskId ?? undefined
          const branch = ctx.sessionManager.getBranch()
          const userEntryId = branch.findLast((entry) => entry.type === 'message' && entry.message.role === 'user')?.id
          if (!userEntryId) throw new Error('当前分支没有可关联的用户消息')
          const updates = [...branchUpdates(branch)]
          const replay = updates.find(
            (update) => update.toolCallId === id && update.progress.userEntryId === userEntryId,
          )
          if (replay) {
            const previous = replay.progress
            if (
              (requestedTaskId !== undefined && previous.taskId !== requestedTaskId) ||
              !isDeepStrictEqual(steps, previous.steps)
            )
              throw new Error('此工具调用 ID 已用于其他任务进度更新')
            return receipt(previous)
          }
          const current = updates.findLast(({ progress }) => progress.userEntryId === userEntryId)?.progress
          if (current && requestedTaskId !== undefined && current.taskId !== requestedTaskId)
            throw new Error(`本轮已关联任务 ${current.taskId}，请沿用该任务`)
          if (
            !current &&
            requestedTaskId !== undefined &&
            !updates.some(({ progress }) => progress.taskId === requestedTaskId)
          )
            throw new Error('当前分支没有这份任务进度，请使用之前返回的 taskId，或省略以新建')
          const taskId = current?.taskId ?? requestedTaskId ?? userEntryId
          return receipt({ taskId, userEntryId, steps })
        },
      })
    },
  }
}
