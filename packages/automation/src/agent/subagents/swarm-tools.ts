import { Type, type Static, type TSchema } from 'typebox'
import { agentAvatarScenes } from '@pi-meme/contracts/collaboration'
import { thinkingLevels } from '@pi-meme/contracts/pi'
import type { SwarmToolAction } from '@pi-meme/contracts/swarm'

const objectOptions = { additionalProperties: false }
const text = (description: string) => Type.String({ minLength: 1, description })
function choice<Value extends string>(values: readonly Value[], description?: string) {
  return Type.Enum(values, { type: 'string', description })
}
const optional = <Schema extends TSchema>(schema: Schema) => Type.Optional(Type.Union([schema, Type.Null()]))
const seq = Type.Integer({ minimum: 1 })

const actions = [
  'status',
  'create',
  'title',
  'models',
  'add',
  'model',
  'stop',
  'remove',
  'group',
  'task',
  'retry',
  'finish',
  'finishTask',
  'close',
] as const satisfies readonly SwarmToolAction['action'][]

// Some providers require every field; null is the unused value for action-specific fields.
export const swarmParameters = Type.Object(
  {
    action: choice(actions),
    goal: optional(text('create: the overall user goal.')),
    title: optional(
      text(
        'Use the team title for create or title. For group, use the user-visible deliverable title in the user’s language, e.g. “搜索结果”. For task, use the task title, required for a new task.',
      ),
    ),
    team_id: optional(text('status: the team ID within this session.')),
    full: optional(Type.Boolean({ description: 'status: include all team, member, thread and task details.' })),
    name: optional(
      text(
        'Member handle for add. Start with a lowercase letter and use lowercase letters, digits, hyphens or underscores.',
      ),
    ),
    brief: optional(text('add: scope, context, ownership, collaborators, and completion or review criteria.')),
    duty: optional(text('add: a short description of the member’s responsibility.')),
    avatar: optional(choice(agentAvatarScenes, 'add: optional display avatar.')),
    workspace: optional(choice(['inherit', 'share', 'branch'] as const, 'add: working directory mode.')),
    fork: optional(choice(['none', 'all'] as const, 'add: all copies the safe parent history.')),
    model: optional(
      Type.Object(
        { provider: text('Provider from swarm models.'), id: text('Model ID from swarm models.') },
        { ...objectOptions, description: 'add or model: an explicit model override. Omit or pass null for defaults.' },
      ),
    ),
    thinking_level: optional(choice(thinkingLevels)),
    member_id: optional(text('model, stop, remove, or task: a member ID from swarm status.')),
    member_ids: optional(
      Type.Array(text('Member ID from swarm status.'), {
        description: 'Move roster members with role member into this group for future group mentions.',
      }),
    ),
    group_id: optional(
      text(
        'Target group ID for add, group, or task. For add, the default comes from the assigned task, then the delegating member’s current task, then the member’s group.',
      ),
    ),
    task_id: optional(text('Task ID for status (one full task), add, task, retry, finish, or finishTask.')),
    task_ids: optional(
      Type.Array(text('Task ID from swarm status.'), {
        description: 'Tasks to move into this group, including tasks in progress. Each task keeps its owner and run.',
      }),
    ),
    thread_id: optional(text('task: the discussion thread ID from swarm status.')),
    description: optional(
      text('Assigned work, context, ownership, and completion or review criteria for task or retry.'),
    ),
    status: optional(choice(['pending', 'in_review', 'cancelled'] as const)),
    clear_group: optional(Type.Boolean({ description: 'task: clear the existing group assignment.' })),
    clear_member: optional(Type.Boolean({ description: 'task: clear the existing member assignment.' })),
    report: optional(text('finish or finishTask: the result, evidence, and unresolved issues. Required for finish.')),
  },
  objectOptions,
)

export const postParameters = Type.Object(
  {
    text: text(
      'Public team post. Address the next member by @name when their action is needed. Use #number to cite a post.',
    ),
    mentions: optional(Type.Array(text('Member name, member ID, group selector, or all.'))),
    references: optional(Type.Array(seq, { description: 'Referenced post numbers.' })),
    thread_id: optional(text('Thread ID from swarm status.')),
  },
  objectOptions,
)

export const readParameters = Type.Object(
  {
    after_seq: optional(Type.Integer({ minimum: 0, description: 'Return posts after the last # you have read.' })),
    seqs: optional(Type.Array(seq, { maxItems: 100, description: 'Specific post numbers to read.' })),
    limit: optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  objectOptions,
)

export const waitParameters = Type.Object(
  {
    after_seq: optional(Type.Integer({ minimum: 0, description: 'The highest # observed in board order.' })),
    mentions_only: optional(Type.Boolean({ description: 'Wake for posts addressed to you. Defaults to true.' })),
    timeout_ms: optional(
      Type.Integer({
        minimum: 0,
        maximum: 2_147_483_647,
        description: 'Optional deadline in milliseconds. Omit or pass null to wait until an event.',
      }),
    ),
  },
  objectOptions,
)

export function swarmAction(params: Static<typeof swarmParameters>): SwarmToolAction {
  const action = params.action
  const requireText = (value: string | null | undefined, name: string) => {
    if (!value?.trim()) throw new Error(`swarm ${action} requires ${name}`)
    return value
  }
  const title = params.title ?? undefined
  const taskId = params.task_id ?? undefined
  const groupId = params.group_id ?? undefined
  const memberId = params.member_id ?? undefined
  const model = params.model ?? undefined
  const thinkingLevel = params.thinking_level ?? undefined

  switch (action) {
    case 'status':
      return { action, teamId: params.team_id ?? undefined }
    case 'create':
      return { action, goal: requireText(params.goal, 'goal'), title }
    case 'title':
      return { action, title: requireText(title, 'title') }
    case 'models':
    case 'close':
      return { action }
    case 'add':
      return {
        action,
        name: requireText(params.name, 'name'),
        brief: requireText(params.brief, 'brief'),
        duty: params.duty ?? undefined,
        avatar: params.avatar ?? undefined,
        workspace: params.workspace ?? undefined,
        fork: params.fork ?? undefined,
        groupId,
        taskId,
        model,
        thinkingLevel,
      }
    case 'model':
      return { action, memberId: requireText(memberId, 'member_id'), model, thinkingLevel }
    case 'stop':
    case 'remove':
      return { action, memberId: requireText(memberId, 'member_id') }
    case 'group': {
      const groupName = title ?? params.name ?? undefined
      const assignments = { memberIds: params.member_ids ?? undefined, taskIds: params.task_ids ?? undefined }
      return groupId === undefined
        ? { action, name: requireText(groupName, 'title'), ...assignments }
        : { action, groupId, name: groupName, ...assignments }
    }
    case 'task': {
      const assignment = {
        description: params.description ?? undefined,
        threadId: params.thread_id ?? undefined,
        groupId: params.clear_group ? null : groupId,
        memberId: params.clear_member ? null : memberId,
        status: params.status ?? undefined,
      }
      return taskId
        ? { action, taskId, title, ...assignment }
        : { action, title: requireText(title, 'title'), ...assignment }
    }
    case 'retry':
      return { action, taskId: requireText(taskId, 'task_id'), description: params.description ?? undefined }
    case 'finish':
      return { action, taskId, report: requireText(params.report, 'report') }
    case 'finishTask':
      return { action, taskId: requireText(taskId, 'task_id'), report: params.report ?? undefined }
  }
}
