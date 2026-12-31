import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { PlanDocument, SavePlanInput } from '@pi-meme/contracts/plan'
import type { DesktopSettings } from '@pi-meme/contracts/settings'
import {
  selectSwarmTools,
  swarmEntryToolName,
  swarmToolNames,
  type SwarmResults,
  type SwarmWorkerInvocation,
} from '@pi-meme/contracts/swarm'
import { swarmStatus, type SwarmStatusOptions } from './swarm-status'
import { postParameters, readParameters, swarmAction, swarmParameters, waitParameters } from './swarm-tools'

export type SwarmExtensionContext = {
  settings: Pick<DesktopSettings, 'subagentsEnabled'>
  isSwarmMember: () => boolean
  requestSwarm: (request: SwarmWorkerInvocation, signal?: AbortSignal) => Promise<SwarmResults[keyof SwarmResults]>
  savePlan: (input: SavePlanInput, signal?: AbortSignal) => Promise<PlanDocument>
}

const coordinatorGuidance = [
  'For explicit /swarm, inspect the Host-created team with status and dispatch at least one member. Honor requested roles, groups and team size. Keep coupled work with one owner and parallelize independent outcomes.',
  'For /swarm or multiple outcomes, create or reuse one group per deliverable before dispatch, usually 1 to 6. Name each in the user’s language. Put roles and phases in duties and tasks. A standalone delegation can start with add. Use create before group for a new team.',
  'Reuse suitable idle members with task. Give reviewers the group of the deliverable they check. For cross-group checks use one existing group and cite the others. Give a standalone review its own group only if requested as a deliverable.',
  'Honor independent acceptance requirements. Assign shared interface and end-to-end checks early to someone who did not implement them. Integrate checkpoints as they arrive, unblock pending work before waiting, then confirm reviewed tasks with finishTask. Once all tasks are confirmed and no further team collaboration is needed, call swarm with action close before reporting the integrated result, evidence and limitations in chat.',
]

export function create(context: SwarmExtensionContext): InlineExtension[] {
  return [
    {
      name: 'pi-meme-swarm',
      factory: (pi) => {
        pi.registerTool({
          name: 'save_plan',
          label: '保存计划',
          // 同批顶层保存必须逐个落盘，后一版会等待前一版的原生结果。
          executionMode: 'sequential',
          description:
            'Plan-mode coordinator only. Save a Markdown plan. The Host requires all member work and queues to be settled, and any unread results to be reviewed. Account for failures, interruptions, and unresolved limitations. All planning turns update the current session’s Host-managed document. The Host confirms the saved revision from the session record.',
          parameters: Type.Object(
            {
              title: Type.String({ minLength: 1, description: 'Nonblank plan title.' }),
              markdown: Type.String({
                minLength: 1,
                description: 'Complete Markdown plan body with intended changes, constraints, and verification steps.',
              }),
            },
            { additionalProperties: false },
          ),
          execute: async (_id, input, signal) => {
            const document = await context.savePlan(input, signal)
            return {
              content: [{ type: 'text', text: `计划已提交：${document.title}` }],
              details: document,
            }
          },
        })

        const member = context.isSwarmMember()
        if (context.settings.subagentsEnabled === false && !member) return

        let waiting = 0
        pi.on('cache_warming_decision', () => (waiting ? { action: 'stop' as const } : undefined))
        pi.registerTool({
          name: swarmEntryToolName,
          label: '启用 Swarm 工具',
          description:
            'Call directly to load Swarm tools for delegation, independent review or resuming a team. Creates no tasks.',
          parameters: Type.Object({}, { additionalProperties: false }),
          exposure: 'model-only',
          executionMode: 'sequential',
          execute: async () => {
            const previous = pi.getActiveTools()
            pi.setActiveTools(selectSwarmTools(previous, true))
            const active = pi.getActiveTools()
            if (!swarmToolNames.every((name) => active.includes(name))) {
              pi.setActiveTools(previous)
              throw new Error('当前会话无法启用完整的 Swarm 工具')
            }
            return {
              content: [{ type: 'text', text: 'Swarm tools ready. Use status to inspect a team or add to delegate.' }],
              details: undefined,
            }
          },
        })

        async function run(request: SwarmWorkerInvocation, signal?: AbortSignal, status?: SwarmStatusOptions) {
          const result = await context.requestSwarm(request, signal)
          if (result === undefined) {
            return {
              content: [{ type: 'text' as const, text: 'There is no Swarm for this session yet.' }],
              details: null,
            }
          }
          const completed = request.method === 'swarm' && request.params.action === 'finish' && 'accepted' in result
          const memberCompleted = completed && member
          const terminate =
            memberCompleted || (request.method === 'swarm_wait' && 'reason' in result && result.reason === 'stopped')
          const { text, details } =
            'team' in result ? swarmStatus(result, status) : { text: JSON.stringify(result), details: result }
          return {
            content: [
              {
                type: 'text' as const,
                text: completed && !memberCompleted ? `${text}\nGive the user the final result in a chat reply.` : text,
              },
            ],
            details,
            ...(terminate ? { terminate: true } : {}),
          }
        }

        pi.registerTool({
          name: 'swarm',
          label: '管理 Swarm',
          promptSnippet: 'Group work by deliverable, assign members, and settle reviewed tasks.',
          defaultActive: false,
          description: [
            'Call swarm, read_board and swarm_wait directly, never inside codemode. For batch dispatch emit multiple direct swarm calls in one turn. Use null for unused fields when required.',
            'Use status for stable IDs, task_id for a complete task and full=true for team details. Coordinators can create, title, group and close a team. Use group_id to update a group. member_ids moves members for future mentions and task_ids moves tasks independently, even in flight.',
            'Use add with a name, duty and public brief for a new member or task with member_id, title and description for existing members. Pass group_id to assign the deliverable. Specify ownership, dependencies and observable review criteria. Keep sensitive material out of assignments and posts.',
            'Delegate within Host permissions and the assigned workspace. Plan remains read-only and approvals apply. inherit uses the parent directory. share and branch copy root Git HEAD and need workspace write access. fork=all copies safe parent history.',
            'Keep configured model and thinking defaults unless requested. Check models for choices. Use model on an idle member, stop to halt or remove to retire. After checking progress, retry an interrupted task by task_id in the original member session and workspace, with an updated description if needed.',
            'Use post_message for checkpoints, handoffs or blockers. Cite posts by #number and @mention the next owner in the task thread.',
            ...(member
              ? [
                  'End your run with a separate finish call and report. Include task_id to complete the task only when all review criteria are met. Omit it to submit for review.',
                ]
              : coordinatorGuidance),
          ].join('\n'),
          parameters: swarmParameters,
          exposure: 'model-only',
          executionMode: 'sequential',
          execute: (toolCallId, params, signal) =>
            run(
              { method: 'swarm', params: swarmAction(params), toolCallId },
              signal,
              params.action === 'status' ? params : undefined,
            ),
        })
        pi.registerTool({
          name: 'post_message',
          defaultActive: false,
          label: '发布消息',
          promptSnippet: 'Post a team message and mention members who should act.',
          description:
            'Post a checkpoint, blocker or handoff to the shared board. Use thread_id for the task, and @name, @{group name} or mentions for those who should act. Use @all for team-wide changes. Cite prior posts by #number or references. The Host numbers posts and handles delivery and wakeup.',
          parameters: postParameters,
          execute: (toolCallId, params, signal) =>
            run(
              {
                method: 'post_message',
                params: {
                  text: params.text,
                  mentions: params.mentions ?? undefined,
                  references: params.references ?? undefined,
                  threadId: params.thread_id ?? undefined,
                },
                toolCallId,
              },
              signal,
            ),
        })
        pi.registerTool({
          name: 'read_board',
          defaultActive: false,
          label: '读取消息板',
          promptSnippet: 'Read Swarm posts by number or continue from an observed post.',
          description:
            'Use seqs to read cited posts or after_seq to catch up in board order. While hasMore is true, continue from the last post number returned on the page. latestSeq is the board head. Call directly, never inside codemode.',
          parameters: readParameters,
          // 已读回执使用 Pi 保存的顶层工具结果。
          exposure: 'model-only',
          execute: (toolCallId, params, signal) =>
            run(
              {
                method: 'read_board',
                params: {
                  afterSeq: params.after_seq ?? undefined,
                  seqs: params.seqs ?? undefined,
                  limit: params.limit ?? undefined,
                },
                toolCallId,
              },
              signal,
            ),
        })
        pi.registerTool({
          name: 'swarm_wait',
          defaultActive: false,
          label: '等待 Swarm 消息',
          promptSnippet: 'Park until a message or another Swarm event wakes this session.',
          description:
            'Park after other tool work and any handoff. Set after_seq to the last post read in board order. Addressed posts wake you by default. Use mentions_only false for any new post and omit timeout_ms for event-driven waiting. On task_queued, report and settle your current run so the Host can dispatch the returned taskId. On stalled, the coordinator checks the unfinished taskIds and unblocks the next owner. Call directly, never inside codemode.',
          parameters: waitParameters,
          exposure: 'model-only',
          executionMode: 'sequential',
          execute: async (toolCallId, params, signal) => {
            waiting += 1
            try {
              return await run(
                {
                  method: 'swarm_wait',
                  params: {
                    afterSeq: params.after_seq ?? undefined,
                    mentionsOnly: params.mentions_only ?? undefined,
                    timeoutMs: params.timeout_ms ?? undefined,
                  },
                  toolCallId,
                },
                signal,
              )
            } finally {
              waiting -= 1
            }
          },
        })
      },
    },
  ]
}
