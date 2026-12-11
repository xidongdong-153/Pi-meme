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

const coordinatorGuidance = [
  'When the user invokes /swarm, inspect the Host-created team with swarm status and assign at least one task member. Give a single or tightly coupled deliverable to one owner. Parallelize independent deliverables. Honor the user’s requested roles, groups and team size.',
  'For /swarm or a multi-outcome team, identify what the user will receive and establish one group per distinct deliverable before dispatch, usually 1 to 6. Use group with title set to a short deliverable label in the user’s language. Reuse matching groups from status. An ordinary one-off delegation can start with add. For a new multi-outcome team outside /swarm, call create before group.',
  'Roles and phases belong in member duties and tasks. Give a reviewer the group_id of the deliverable being checked. For a single check spanning two deliverables, place the review task in one of those existing groups and cite the other. Open a separate review group only when the user requested a standalone review deliverable such as an audit report.',
  'Prefer a suitable idle member whose previous run has settled. Assign new work with task using title, description, group_id and member_id. When adding an owner to a group, pass its group_id to add along with a role name, a short task title in duty and a brief. Unblock a member waiting on its current assignment with a directed post.',
  'Integrate usable checkpoints as they arrive. Before waiting, check who can advance the goal. On a stalled wake, inspect the listed taskIds in status and read the relevant posts. Resolve the dependency, assign unowned work or ask the user for a decision only they can make.',
  'Honor user and project requirements for independent acceptance. With several parallel implementations, especially three or more slices, identify shared contracts or user paths that span owners. Assign those integration checks early to someone who did not build the result, in the group that delivers it.',
  'Confirm reviewed tasks with finishTask and give the user the integrated outcome, evidence and remaining limitations in chat.',
]

export function create(context: SwarmExtensionContext): InlineExtension[] {
  return [
    {
      name: 'pi-meme-swarm',
      factory: (pi) => {
        let waiting = 0
        pi.on('cache_warming_decision', () => (waiting ? { action: 'stop' as const } : undefined))
        pi.on('before_agent_start', (event) => {
          event.systemPromptOptions.sections.app_collaboration = [
            ...(context.isSwarmMember() ? [] : coordinatorGuidance),
            'Give each assignment a self-contained public brief with its deliverable, ownership boundaries, shared interfaces or dependencies, and observable review criteria. Delegate within the effective mode, permissions and working directory reported by the Host. Plan work stays read-only and user approvals still apply.',
            'Use post_message in the task thread for checkpoints, blockers and handoffs. State what is ready or needed, cite original posts by #number, and @mention the person who can act next. Keep sensitive material out of public briefs and posts.',
            'Call swarm, read_board and swarm_wait directly, never inside codemode. For batch dispatch or multiple swarm operations, emit multiple direct swarm tool calls in the same turn.',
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
          promptSnippet: 'Group work by deliverable, assign members, and settle reviewed tasks.',
          description: [
            'Use status for team state and stable IDs. Coordinators can create a team with a goal, set its title and close it.',
            'Coordinators create a deliverable group with title, the label shown in Hive. Use group_id to update an existing group. Assign reviewers to an existing deliverable group. Supply member_ids to move task members for future group mentions and task_ids to move existing tasks, even in flight. The two lists are independent.',
            'add starts a member with its first task. Pass group_id for a grouped assignment. Use task with member_id and group_id to assign new work to an existing member. stop halts a member and remove retires it.',
            'Use retry with task_id to dispatch one interrupted task to its original owner in the current root scope. It reuses the member’s existing conversation and workspace. Pass description to update the assignment after checking the work already done.',
            'For add, inherit uses the parent working directory. share and branch use managed copies of the root Git HEAD and require workspace write access. fork set to all copies the safe parent history. Use configured model and thinking defaults unless the user requests an override. Check models for available choices and use model on an idle member.',
            'Members end a run with a separate finish call and report. Include task_id when the task meets its completion and review criteria. Omit it to submit the result for review. Use finishTask to confirm a reviewed task.',
            'Call directly, never inside codemode. To dispatch multiple members or run multiple operations at once, emit multiple direct swarm calls in the same turn.',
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
          label: '阅读消息板',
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
          label: '等待蜂群消息',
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
