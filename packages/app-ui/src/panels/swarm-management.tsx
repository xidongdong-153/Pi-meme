import { useEffect, useState } from 'react'
import type { HostApi, MutationOptions } from '@pi-meme/contracts/app-host'
import type { PiModel, ThinkingLevel } from '@pi-meme/contracts/pi'
import { thinkingLevels } from '@pi-meme/contracts/pi'
import type {
  SwarmManageInput,
  SwarmMember,
  SwarmSnapshot,
  SwarmTask,
  SwarmWorkspaceMode,
} from '@pi-meme/contracts/swarm'
import { THINKING_LEVEL_LABELS } from '@pi-meme/models/ui/thinking-config'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Textarea } from '@pi-meme/ui/components/ui/textarea'
import { useSwarmMutation } from './swarm-data'
import { workspaceLabels } from './swarm-members'

export type SwarmManagementRequest =
  | { kind: 'add' | 'group' | 'title' | 'close' }
  | { kind: 'task'; task?: SwarmTask; memberId?: string }
  | { kind: 'model' | 'stop' | 'remove'; member: SwarmMember }

const labels = {
  add: '添加成员',
  group: '新建工作组',
  title: '更改 Swarm 名称',
  close: '结束 Swarm',
  task: '管理任务',
  model: '更改成员模型',
  stop: '停止成员',
  remove: '移除成员',
} as const

const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
const assignable = new Set<SwarmTask['status']>(['pending', 'failed', 'interrupted'])
const titleLimits = { add: 64, task: 160, group: 80, title: 120, model: 0, stop: 0, remove: 0, close: 0 }
const memberNameHelp = '以小写字母开头，可使用小写字母、数字、连字符和下划线。'
const workspaces: SwarmWorkspaceMode[] = ['inherit', 'share', 'branch']
function modelKey(model?: Pick<PiModel, 'provider' | 'id'> | null) {
  return model ? JSON.stringify([model.provider, model.id]) : ''
}

type SwarmManagementProps = {
  request: SwarmManagementRequest
  snapshot: SwarmSnapshot
  models?: HostApi['models']
  workspaceCheck?: () => Promise<boolean>
  workspaceUnavailableReason: string
  disabledReason?: string
  visible: boolean
  onClose: () => void
  onManage: (input: SwarmManageInput, options: MutationOptions) => Promise<SwarmSnapshot>
}

export function SwarmManagement({
  request,
  snapshot,
  models,
  workspaceCheck,
  workspaceUnavailableReason,
  disabledReason,
  visible,
  onClose,
  onManage,
}: SwarmManagementProps) {
  const { kind } = request
  const initialTask = request.kind === 'task' ? request.task : undefined
  const fixedMemberId = request.kind === 'task' ? request.memberId : undefined
  const member = 'member' in request ? request.member : undefined
  const [pickedTaskId, setPickedTaskId] = useState(initialTask?.taskId ?? '')
  const [title, setTitle] = useState(initialTask?.title ?? (kind === 'title' ? (snapshot.team.title ?? '') : ''))
  const [brief, setBrief] = useState(initialTask?.description ?? '')
  const [duty, setDuty] = useState('')
  const [groupId, setGroupId] = useState(initialTask?.groupId ?? '')
  const [memberId, setMemberId] = useState(fixedMemberId ?? initialTask?.memberId ?? '')
  const [workspace, setWorkspace] = useState<SwarmWorkspaceMode>('inherit')
  const [gitSupport, setGitSupport] = useState<boolean>()
  const [model, setModel] = useState(modelKey(member?.modelSelection?.model))
  const [thinking, setThinking] = useState<ThinkingLevel | ''>(member?.modelSelection?.thinkingLevel ?? '')
  const [availableModels, setAvailableModels] = useState<PiModel[]>()
  const [modelError, setModelError] = useState('')
  const [modelAttempt, setModelAttempt] = useState(0)
  const [report, setReport] = useState(initialTask?.report ?? '')
  const mutation = useSwarmMutation()
  const task = pickedTaskId ? (snapshot.tasks.find((entry) => entry.taskId === pickedTaskId) ?? initialTask) : undefined
  const currentMember = member
    ? (snapshot.members.find((entry) => entry.memberId === member.memberId) ?? member)
    : undefined
  const removed = currentMember?.status === 'removed'
  const independentWorkspace = Boolean(workspaceCheck && gitSupport)
  const blocked = disabledReason || (removed ? '该成员已移除。' : undefined)
  const busy = mutation.busy
  const disabled = Boolean(blocked || busy)
  const confirm = kind === 'close' || kind === 'remove' || kind === 'stop'
  const heading = kind !== 'task' ? labels[kind] : initialTask ? '管理任务' : fixedMemberId ? '分派任务' : '新建任务'
  const canChangeOwner = !task || assignable.has(task.status)
  const canResolve = Boolean(task && (assignable.has(task.status) || task.status === 'in_review'))
  const choices = snapshot.members.filter(
    (entry) => entry.role === 'member' && entry.status !== 'removed' && entry.status !== 'stopped',
  )

  useEffect(() => {
    if (!visible || !workspaceCheck || kind !== 'add') {
      return
    }
    let active = true
    void workspaceCheck().then(
      (supported) => {
        if (active) {
          setGitSupport(supported)
        }
      },
      () => {
        if (active) {
          setGitSupport(false)
        }
      },
    )
    return () => {
      active = false
    }
  }, [visible, workspaceCheck, kind])

  useEffect(() => {
    if (!visible || !models || (kind !== 'add' && kind !== 'model')) {
      return
    }
    let active = true
    void models.list().then(
      (entries) => {
        if (active) {
          setAvailableModels(entries)
          setModelError('')
        }
      },
      (cause) => {
        if (active) {
          setModelError(String(cause))
        }
      },
    )
    return () => {
      active = false
    }
  }, [models, kind, modelAttempt, visible])

  const modelOptions = new Map((availableModels ?? []).map((entry) => [modelKey(entry), entry]))
  const configuredModel = member?.modelSelection?.model
  if (configuredModel && !modelOptions.has(modelKey(configuredModel))) {
    modelOptions.set(modelKey(configuredModel), configuredModel)
  }
  const selectedModel = modelOptions.get(model)
  const selection = {
    model: selectedModel ? { provider: selectedModel.provider, id: selectedModel.id } : null,
    thinkingLevel: thinking || null,
  }
  const submit = async (input: SwarmManageInput) => {
    if (!disabled && (await mutation.run(input, (options) => onManage(input, options)))) {
      onClose()
    }
  }

  const enough =
    (confirm || kind === 'model' || Boolean(title.trim())) &&
    (kind !== 'add' || Boolean(brief.trim() && (workspace === 'inherit' || independentWorkspace)))

  return (
    <Dialog
      open={visible}
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent
        className="max-w-[min(28rem,calc(100%-1.5rem))] gap-0 overflow-y-auto overscroll-contain p-0"
        onEscapeKeyDown={(event) => {
          if (busy) {
            event.preventDefault()
          }
        }}
        onInteractOutside={(event) => {
          if (busy) {
            event.preventDefault()
          }
        }}
        closeButtonProps={{ disabled: busy }}
      >
        <div className="px-4 pt-4 pr-10">
          <DialogTitle>{heading}</DialogTitle>
          {confirm ? (
            <DialogDescription className="mt-2">
              {kind === 'close'
                ? `结束「${snapshot.team.title || 'Swarm'}」会停止成员运行，并关闭消息发布和任务分派。`
                : kind === 'remove'
                  ? `将停止「${currentMember?.name}」并移出当前成员。未交接的工作副本需要人工处理。`
                  : `将中断「${currentMember?.name}」的当前运行。`}
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{heading}</DialogDescription>
          )}
        </div>
        <form
          className="space-y-3 p-4"
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault()
            if (!enough || disabled) {
              return
            }
            const value = title.trim()
            switch (kind) {
              case 'add':
                void submit({
                  action: 'add',
                  name: value,
                  brief: brief.trim(),
                  duty: duty.trim() || undefined,
                  groupId: groupId || undefined,
                  taskId: pickedTaskId || undefined,
                  workspace,
                  ...selection,
                })
                break
              case 'group':
                void submit({ action: 'group', name: value })
                break
              case 'title':
                void submit({ action: 'title', title: value })
                break
              case 'model':
                if (currentMember) {
                  void submit({ action: 'model', memberId: currentMember.memberId, ...selection })
                }
                break
              case 'stop':
              case 'remove':
                if (currentMember) {
                  void submit({ action: kind, memberId: currentMember.memberId })
                }
                break
              case 'close':
                void submit({ action: 'close' })
                break
              case 'task': {
                const fields = {
                  title: value,
                  description: brief.trim() || undefined,
                  groupId: groupId || null,
                  memberId: canChangeOwner ? memberId || null : undefined,
                }
                void submit(task ? { action: 'task', taskId: task.taskId, ...fields } : { action: 'task', ...fields })
                break
              }
            }
          }}
        >
          <fieldset disabled={disabled} className="min-w-0 space-y-3">
            {fixedMemberId && (
              <label className="block space-y-1 text-xs font-medium">
                <span>分派给 {snapshot.members.find((entry) => entry.memberId === fixedMemberId)?.name}</span>
                <select
                  className={selectClass}
                  value={pickedTaskId}
                  onChange={(event) => {
                    const selected = snapshot.tasks.find((entry) => entry.taskId === event.target.value)
                    setPickedTaskId(selected?.taskId ?? '')
                    setTitle(selected?.title ?? '')
                    setBrief(selected?.description ?? '')
                    setGroupId(selected?.groupId ?? '')
                    setReport(selected?.report ?? '')
                  }}
                >
                  <option value="">新建任务</option>
                  {snapshot.tasks
                    .filter((entry) => assignable.has(entry.status))
                    .map((entry) => (
                      <option key={entry.taskId} value={entry.taskId}>
                        {entry.title}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {!confirm && kind !== 'model' && (
              <label className="block space-y-1 text-xs font-medium">
                <span>{kind === 'task' ? '任务名称' : kind === 'add' ? '成员名称' : '名称'}</span>
                <Input
                  autoComplete="off"
                  required
                  maxLength={titleLimits[kind]}
                  pattern={kind === 'add' ? '(?!(?:all|root|coordinator)$)[a-z](?:[a-z0-9_]|-){0,63}' : undefined}
                  title={kind === 'add' ? memberNameHelp : undefined}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
                {kind === 'add' && <span className="block font-normal text-muted-foreground">{memberNameHelp}</span>}
              </label>
            )}
            {(kind === 'add' || kind === 'task') && (
              <>
                {kind === 'add' && (
                  <label className="block space-y-1 text-xs font-medium">
                    <span>职责</span>
                    <Input value={duty} maxLength={300} onChange={(event) => setDuty(event.target.value)} />
                  </label>
                )}
                <label className="block space-y-1 text-xs font-medium">
                  <span>{kind === 'add' ? '首项任务' : '任务说明'}</span>
                  <Textarea
                    required={kind === 'add'}
                    maxLength={32000}
                    className="min-h-20"
                    value={brief}
                    onChange={(event) => setBrief(event.target.value)}
                  />
                </label>
                {snapshot.groups.length > 0 && (
                  <label className="block space-y-1 text-xs font-medium">
                    <span>工作组</span>
                    <select
                      className={selectClass}
                      value={groupId}
                      onChange={(event) => setGroupId(event.target.value)}
                    >
                      <option value="">未分组</option>
                      {snapshot.groups.map((group) => (
                        <option key={group.groupId} value={group.groupId}>
                          {group.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {kind === 'task' && !fixedMemberId && canChangeOwner && (
              <label className="block space-y-1 text-xs font-medium">
                <span>负责人</span>
                <select className={selectClass} value={memberId} onChange={(event) => setMemberId(event.target.value)}>
                  <option value="">暂不分派</option>
                  {choices.map((entry) => (
                    <option key={entry.memberId} value={entry.memberId}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind === 'add' && (
              <>
                {snapshot.tasks.some((entry) => assignable.has(entry.status)) && (
                  <label className="block space-y-1 text-xs font-medium">
                    <span>关联现有任务</span>
                    <select
                      className={selectClass}
                      value={pickedTaskId}
                      onChange={(event) => {
                        const selected = snapshot.tasks.find((entry) => entry.taskId === event.target.value)
                        setPickedTaskId(selected?.taskId ?? '')
                        if (selected) {
                          setBrief((current) => (current.trim() ? current : selected.description || selected.title))
                          setGroupId((current) => current || selected.groupId || '')
                        }
                      }}
                    >
                      <option value="">新建</option>
                      {snapshot.tasks
                        .filter((entry) => assignable.has(entry.status))
                        .map((entry) => (
                          <option key={entry.taskId} value={entry.taskId}>
                            {entry.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label className="block space-y-1 text-xs font-medium">
                  <span>工作区</span>
                  <select
                    className={selectClass}
                    value={workspace}
                    onChange={(event) => setWorkspace(event.target.value as SwarmWorkspaceMode)}
                  >
                    {workspaces.map((mode) => (
                      <option key={mode} value={mode} disabled={mode !== 'inherit' && !independentWorkspace}>
                        {workspaceLabels[mode]}
                      </option>
                    ))}
                  </select>
                  {!independentWorkspace && (
                    <span className="block font-normal text-muted-foreground">
                      {workspaceCheck
                        ? gitSupport === undefined
                          ? '正在检查 Git 工作区…'
                          : '当前目录不支持创建 Git 工作副本。'
                        : workspaceUnavailableReason}
                    </span>
                  )}
                </label>
              </>
            )}
            {(kind === 'add' || kind === 'model') && (
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,auto)] gap-2">
                <label className="block min-w-0 space-y-1 text-xs font-medium">
                  <span>模型</span>
                  <select className={selectClass} value={model} onChange={(event) => setModel(event.target.value)}>
                    <option value="">继承默认模型</option>
                    {[...modelOptions].map(([key, entry]) => (
                      <option key={key} value={key}>
                        {entry.name || entry.id} · {entry.provider}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1 text-xs font-medium">
                  <span>思考强度</span>
                  <select
                    className={selectClass}
                    value={thinking}
                    onChange={(event) => setThinking(event.target.value as ThinkingLevel | '')}
                  >
                    <option value="">继承</option>
                    {thinkingLevels.map((entry) => (
                      <option key={entry} value={entry}>
                        {THINKING_LEVEL_LABELS[entry]}
                      </option>
                    ))}
                  </select>
                </label>
                {modelError && (
                  <ErrorLine
                    className="col-span-2"
                    message={modelError}
                    actions={
                      <Button size="xs" variant="ghost" onClick={() => setModelAttempt((attempt) => attempt + 1)}>
                        重试
                      </Button>
                    }
                  />
                )}
              </div>
            )}
            {kind === 'task' && canResolve && initialTask && (
              <label className="block space-y-1 text-xs font-medium">
                <span>完成说明</span>
                <Textarea value={report} maxLength={32000} onChange={(event) => setReport(event.target.value)} />
              </label>
            )}
          </fieldset>
          {blocked && <p className="text-xs text-muted-foreground">{blocked}</p>}
          {mutation.error && <ErrorLine message={mutation.error} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              取消
            </Button>
            {kind === 'task' && canResolve && initialTask && (
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  void submit({ action: 'finishTask', taskId: initialTask.taskId, report: report.trim() || undefined })
                }
              >
                确认完成
              </Button>
            )}
            <Button
              size="sm"
              type="submit"
              variant={confirm ? 'destructive' : 'default'}
              disabled={!enough || disabled}
            >
              {busy
                ? '提交中…'
                : confirm || kind === 'add'
                  ? labels[kind]
                  : kind === 'task' && memberId && canChangeOwner
                    ? '分派'
                    : '保存'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
