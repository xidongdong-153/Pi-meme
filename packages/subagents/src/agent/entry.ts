import type { InlineExtension } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { PlanDocument, SavePlanInput } from '@pi-meme/contracts/plan'
import type { SwarmResults, SwarmWorkerInvocation } from '@pi-meme/contracts/swarm'
import { postParameters, readParameters, swarmAction, swarmParameters, waitParameters } from './swarm-tools'

export type SwarmExtensionContext = {
  isSwarmMember: () => boolean
  requestSwarm: (request: SwarmWorkerInvocation, signal?: AbortSignal) => Promise<SwarmResults[keyof SwarmResults]>
  savePlan: (input: SavePlanInput, signal?: AbortSignal) => Promise<PlanDocument>
}

export function create(context: SwarmExtensionContext): InlineExtension[] {
  return [
    {
      name: 'pi-meme-swarm',
      factory: (pi) => {
        let waiting = 0
        pi.on('cache_warming_decision', () => (waiting ? { action: 'stop' as const } : undefined))
        pi.on('before_agent_start', (event) => {
          event.systemPromptOptions.sections.app_collaboration = [
            'Swarm is the team collaboration tool for both a single delegation and parallel work. A user message beginning with /swarm explicitly requests coordination: inspect the Host-created team with action status and assign members to carry out the goal. For ordinary delegation, add can start the team.',
            'The coordinator sets the goal and manages the team. Members may delegate within their assigned scope and manage their own descendants. Give each member a bounded brief with context, ownership, deliverable, and review criteria. Use task for a new assignment. Respect the effective mode, access, and working directory returned by the Host.',
            'Use post_message for public progress, questions, review, and handoffs. Address the next actor by @name and cite a prior post by #number when it matters. Preserve sensitive information and keep the board focused on the team task.',
            'Use read_board to catch up, then call swarm_wait with the last # you actually observed when you need to park. Omit the timeout for event-driven waiting. Continue useful work before waiting. Submit a wait only after posting any handoff it depends on.',
            'Members report completed work with swarm action finish. Include task_id with finish only when its completion and review criteria are satisfied. Coordinators confirm reviewed work with finishTask and give the final result in a chat reply to the user.',
          ].join('\n')
        })

        async function run(request: SwarmWorkerInvocation, signal?: AbortSignal) {
          const result = await context.requestSwarm(request, signal)
          if (result === undefined) {
            return {
              content: [{ type: 'text' as const, text: 'There is no Swarm for this session yet.' }],
              details: null,
            }
          }
          const completed = request.method === 'swarm' && request.params.action === 'finish' && 'accepted' in result
          const memberCompleted = completed && context.isSwarmMember()
          const terminate =
            memberCompleted || (request.method === 'swarm_wait' && 'reason' in result && result.reason === 'stopped')
          // Keep the roster and work status in the model context. Board posts have their own paged tools.
          const value =
            'team' in result
              ? {
                  team: result.team,
                  members: result.members,
                  groups: result.groups,
                  threads: result.threads,
                  tasks: result.tasks,
                  latestPostSeq: result.posts.at(-1)?.seq ?? 0,
                }
              : result
          const text = JSON.stringify(value)
          return {
            content: [
              {
                type: 'text' as const,
                text: completed && !memberCompleted ? `${text}\nGive the user the final result in a chat reply.` : text,
              },
            ],
            details: value,
            ...(terminate ? { terminate: true } : {}),
          }
        }

        pi.registerTool({
          name: 'swarm',
          label: 'Swarm',
          promptSnippet: 'Coordinate a team, manage members and tasks, and report completion.',
          description: [
            'Use status to inspect the team, create to set its goal, title to rename it, and models to list available models and thinking levels.',
            'Use add with a short name and brief, model to configure an idle member, and stop or remove to end a member’s work. Use group and task to organize and assign work.',
            'For add, inherit uses your working directory, share and branch use managed copies, and fork: all copies the safe conversation prefix. Use configured model defaults unless the user requests an override.',
            'Members call finish with a final report in a separate call. Include task_id once its completion criteria are met. Coordinators use finishTask to confirm reviewed work and give the final answer in chat. Use close to close the team.',
            'Pass null for unused fields if your provider requires every field.',
          ].join(' '),
          parameters: swarmParameters,
          exposure: 'model-only',
          executionMode: 'sequential',
          execute: (toolCallId, params, signal) =>
            run({ method: 'swarm', params: swarmAction(params), toolCallId }, signal),
        })
        pi.registerTool({
          name: 'post_message',
          label: '发到消息板',
          promptSnippet: 'Post a team message and mention members who should act.',
          description:
            'Publish a message to the current Swarm’s shared board. Use @name (or mentions) for the members or group who should act, and @all for the whole roster when needed. Use #number or references to cite previous posts. The Host assigns the post number and handles delivery and wakeup.',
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
          label: '阅读消息板',
          promptSnippet: 'Read Swarm posts by number or continue from an observed post.',
          description:
            'Read named post numbers with seqs, or page through the board with after_seq. Use the last returned post number to continue a page. latestSeq is the newest post number on the board.',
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
          label: '等待蜂群消息',
          promptSnippet: 'Park until a message or another Swarm event wakes this session.',
          description:
            'Park until a new addressed message or a Host event. Set after_seq to the highest post number you have actually observed. Set mentions_only to false to wake on any new post. Omit the timeout for an event-driven wait. Call this after other tool work has finished, and use the returned reason and posts to continue.',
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
      },
    },
  ]
}
