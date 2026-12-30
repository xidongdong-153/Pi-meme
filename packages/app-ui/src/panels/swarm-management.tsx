import { useEffect, useId, useRef, useState } from 'react'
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
import { THINKING_LEVEL_LABELS } from '@pi-meme/config/ui/models/thinking-config'
import { ErrorLine } from '@pi-meme/ui/components/error-line'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { FormField } from '@pi-meme/ui/components/ui/form-field'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Textarea } from '@pi-meme/ui/components/ui/textarea'
import { SwarmSelect } from './swarm-controls'
import { useSwarmMutation } from './swarm-data'
import { taskGraphStatus } from './swarm-graph-data'
import { workspaceLabels } from './swarm-members'

export type SwarmRetryRequest = { kind: 'retry'; task: SwarmTask; member: SwarmMember; restoreFocus: () => void }

export type SwarmManagementRequest =
  | { kind: 'add' | 'group' | 'title' | 'close' }
  | { kind: 'task'; task?: SwarmTask; memberId?: string }
  | SwarmRetryRequest
  | { kind: 'model' | 'stop' | 'remove'; member: SwarmMember }

const labels = {
  add: '添加成员',
  group: '新建工作组',
  title: '更改 Swarm 名称',
  close: '结束 Swarm',
  task: '管理任务',
  retry: '重试任务',
  model: '更改成员模型',
  stop: '停止成员',
  remove: '移除成员',
} as const

const assignable = new Set<SwarmTask['status']>(['pending', 'failed', 'interrupted'])
const titleLimits = { add: 64, task: 160, group: 80, title: 120, retry: 0, model: 0, stop: 0, remove: 0, close: 0 }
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
  const retry = request.kind === 'retry' ? request : undefined
  const initialTask = request.kind === 'task' ? request.task : undefined
  const fixedMemberId = request.kind === 'task' ? request.memberId : undefined
  const member = 'member' in request ? request.member : undefined
  const [pickedTaskId, setPickedTaskId] = useState(initialTask?.taskId ?? '')
  const [title, setTitle] = useState(initialTask?.title ?? (kind === 'title' ? (snapshot.team.title ?? '') : ''))
  const nameInput = useRef<HTMLInputElement>(null)
  const nameHelpId = useId()
  const [nameInvalid, setNameInvalid] = useState(false)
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
  const mutation = useSwarmMutation({ newKeyAfterRejection: Boolean(retry) })
  const task = pickedTaskId ? (snapshot.tasks.find((entry) => entry.taskId === pickedTaskId) ?? initialTask) : undefined
  const listedMember = member && snapshot.members.find((entry) => entry.memberId === member.memberId)
  const currentMember = listedMember ?? member
  const retryTask = retry && snapshot.tasks.find((entry) => entry.taskId === retry.task.taskId)
  const retryChanged =
    retry &&
    (!listedMember?.agentId || retryTask?.status !== 'interrupted' || retryTask.memberId !== retry.member.memberId)
  const removed = currentMember?.status === 'removed'
  const independentWorkspace = Boolean(workspaceCheck && gitSupport)
  const blocked =
    disabledReason ||
    (removed ? '该成员已移除。' : retryChanged ? '任务状态或负责人已变更，请关闭弹窗查看。' : undefined)
  const busy = mutation.busy
  const disabled = Boolean(blocked || busy)
  const confirm = kind === 'close' || kind === 'remove' || kind === 'stop' || kind === 'retry'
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
  const memberNames = new Map(snapshot.members.map((member) => [member.memberId, member.name]))
  const assignableTasks = snapshot.tasks
    .filter((entry) => assignable.has(entry.status))
    .map((entry) => ({
      value: entry.taskId,
      label: entry.title,
      detail: [
        entry.memberId && `@${memberNames.get(entry.memberId) ?? entry.memberId}`,
        taskGraphStatus[entry.status].label,
      ]
        .filter(Boolean)
        .join(' · '),
    }))
  const assignmentLabel = fixedMemberId ? `分派给 ${memberNames.get(fixedMemberId) ?? fixedMemberId}` : ''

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
        className="max-w-[min(28rem,calc(100%-1.5rem))] grid-cols-1 gap-0 overflow-y-auto overscroll-contain p-0"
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
        onCloseAutoFocus={(event) => {
          if (retry) {
            event.preventDefault()
            if (visible) retry.restoreFocus()
          }
        }}
        closeButtonProps={{ disabled: busy }}
      >
        <div className="px-4 pt-4 pr-10">
          <DialogTitle>{heading}</DialogTitle>
          {retry ? (
            <DialogDescription className="mt-2">
              将由 @{retry.member.name} 重试「{retryTask?.title ?? retry.task.title}」，沿用该成员已有的对话和工作区。
            </DialogDescription>
          ) : confirm ? (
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
          className="min-w-0 space-y-3 p-4"
          aria-busy={busy}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!enough || disabled) {
              return
            }
            if (kind === 'add' && nameInput.current?.validity.patternMismatch) {
              setNameInvalid(true)
              nameInput.current.focus()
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
              case 'retry':
                void submit({ action: 'retry', taskId: request.task.taskId })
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
              <FormField label={assignmentLabel}>
                <SwarmSelect
                  label={assignmentLabel}
                  disabled={disabled}
                  value={pickedTaskId}
                  options={[{ value: '', label: '新建任务' }, ...assignableTasks]}
                  onValueChange={(nextId) => {
                    const selected = snapshot.tasks.find((entry) => entry.taskId === nextId)
                    setPickedTaskId(selected?.taskId ?? '')
                    setTitle(selected?.title ?? '')
                    setBrief(selected?.description ?? '')
                    setGroupId(selected?.groupId ?? '')
                    setReport(selected?.report ?? '')
                  }}
                />
              </FormField>
            )}
            {!confirm && kind !== 'model' && (
              <FormField
                label={kind === 'task' ? '任务名称' : kind === 'add' ? '成员名称' : '名称'}
                description={
                  kind === 'add' && (
                    <span
                      id={nameHelpId}
                      role={nameInvalid ? 'alert' : undefined}
                      className={nameInvalid ? 'text-destructive' : undefined}
                    >
                      {nameInvalid && ['all', 'root', 'coordinator'].includes(title)
                        ? '该名称已保留，请换一个成员名称。'
                        : memberNameHelp}
                    </span>
                  )
                }
              >
                <Input
                  ref={nameInput}
                  aria-label={kind === 'add' ? '成员名称' : undefined}
                  aria-describedby={kind === 'add' ? nameHelpId : undefined}
                  aria-invalid={nameInvalid || undefined}
                  autoComplete="off"
                  required
                  maxLength={titleLimits[kind]}
                  pattern={kind === 'add' ? '(?!(?:all|root|coordinator)$)[a-z](?:[a-z0-9_]|-){0,63}' : undefined}
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value)
                    if (nameInvalid) setNameInvalid(event.currentTarget.validity.patternMismatch)
                  }}
                />
              </FormField>
            )}
            {(kind === 'add' || kind === 'task') && (
              <>
                {kind === 'add' && (
                  <FormField label="职责">
                    <Input value={duty} maxLength={300} onChange={(event) => setDuty(event.target.value)} />
                  </FormField>
                )}
                <FormField label={kind === 'add' ? '首项任务' : '任务说明'}>
                  <Textarea
                    required={kind === 'add'}
                    maxLength={32000}
                    className="min-h-20"
                    value={brief}
                    onChange={(event) => setBrief(event.target.value)}
                  />
                </FormField>
                {snapshot.groups.length > 0 && (
                  <FormField label="工作组">
                    <SwarmSelect
                      label="工作组"
                      disabled={disabled}
                      value={groupId}
                      options={[
                        { value: '', label: '未分组' },
                        ...snapshot.groups.map((group) => ({ value: group.groupId, label: group.name })),
                      ]}
                      onValueChange={setGroupId}
                    />
                  </FormField>
                )}
              </>
            )}
            {kind === 'task' && !fixedMemberId && canChangeOwner && (
              <FormField label="负责人">
                <SwarmSelect
                  label="负责人"
                  disabled={disabled}
                  value={memberId}
                  options={[
                    { value: '', label: '暂不分派' },
                    ...choices.map((entry) => ({ value: entry.memberId, label: entry.name })),
                  ]}
                  onValueChange={setMemberId}
                />
              </FormField>
            )}
            {kind === 'add' && (
              <>
                {assignableTasks.length > 0 && (
                  <FormField label="关联现有任务">
                    <SwarmSelect
                      label="关联现有任务"
                      disabled={disabled}
                      value={pickedTaskId}
                      options={[{ value: '', label: '新建' }, ...assignableTasks]}
                      onValueChange={(nextId) => {
                        const selected = snapshot.tasks.find((entry) => entry.taskId === nextId)
                        setPickedTaskId(selected?.taskId ?? '')
                        if (selected) {
                          setBrief((current) => (current.trim() ? current : selected.description || selected.title))
                          setGroupId((current) => current || selected.groupId || '')
                        }
                      }}
                    />
                  </FormField>
                )}
                <FormField
                  label="工作区"
                  description={
                    <span className="block min-h-4">
                      {!independentWorkspace
                        ? workspaceCheck
                          ? gitSupport === undefined
                            ? '正在检查 Git 工作区…'
                            : '当前目录不支持创建 Git 工作副本。'
                          : workspaceUnavailableReason
                        : '\u00A0'}
                    </span>
                  }
                >
                  <SwarmSelect
                    label="工作区"
                    disabled={disabled}
                    value={workspace}
                    options={workspaces.map((mode) => ({
                      value: mode,
                      label: workspaceLabels[mode],
                      disabled: mode !== 'inherit' && !independentWorkspace,
                    }))}
                    onValueChange={setWorkspace}
                  />
                </FormField>
              </>
            )}
            {(kind === 'add' || kind === 'model') && (
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,auto)] gap-2">
                <FormField label="模型">
                  <SwarmSelect
                    label="模型"
                    disabled={disabled}
                    value={model}
                    options={[
                      { value: '', label: '继承默认模型' },
                      ...Array.from(modelOptions, ([value, entry]) => ({
                        value,
                        label: `${entry.name || entry.id} · ${entry.provider}`,
                      })),
                    ]}
                    onValueChange={setModel}
                  />
                </FormField>
                <FormField label="思考强度">
                  <SwarmSelect
                    label="思考强度"
                    disabled={disabled}
                    value={thinking}
                    options={[
                      { value: '', label: '继承' },
                      ...thinkingLevels.map((value) => ({ value, label: THINKING_LEVEL_LABELS[value] })),
                    ]}
                    onValueChange={setThinking}
                  />
                </FormField>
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
              <FormField label="完成说明">
                <Textarea value={report} maxLength={32000} onChange={(event) => setReport(event.target.value)} />
              </FormField>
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
              variant={confirm && !retry ? 'destructive' : 'default'}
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
