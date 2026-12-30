import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, FileDiff, GitBranch, Settings } from 'lucide-react'
import type { GitBridge, GitEnvironment } from '@pi-meme/contracts/desktop'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Input } from '@pi-meme/ui/components/ui/input'
import { FormField } from '@pi-meme/ui/components/ui/form-field'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'

export function GitMenu({
  bridge,
  sessionKey,
  refreshToken,
  disabledReason,
  onSwitch,
  onCreateBranch,
  onCreateWorktree,
  onReview,
}: {
  bridge: GitBridge
  sessionKey?: string
  refreshToken: number
  disabledReason?: string
  onSwitch: (branch: string) => Promise<GitEnvironment>
  onCreateBranch: (name: string, base: string) => Promise<GitEnvironment>
  onCreateWorktree: (base: string) => Promise<boolean>
  onReview?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [environment, setEnvironment] = useState<GitEnvironment | null>(null)
  const [error, setError] = useState('')
  const [operationError, setOperationError] = useState('')
  const [notRepository, setNotRepository] = useState(false)
  const [query, setQuery] = useState('')
  const [create, setCreate] = useState<'branch' | 'worktree'>()
  const [branchName, setBranchName] = useState('codex/')
  const [base, setBase] = useState('HEAD')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const targetRef = useRef({ bridge, sessionKey })
  targetRef.current = { bridge, sessionKey }
  const searchRef = useRef<HTMLInputElement>(null)
  const reviewRef = useRef<HTMLButtonElement>(null)
  const previousKey = useRef(sessionKey)
  const previousBridge = useRef(bridge)
  const showDisabled = useDelayedFlag(busy || Boolean(disabledReason))
  useEffect(() => {
    let current = true
    const keyChanged = previousKey.current !== sessionKey
    const bridgeChanged = previousBridge.current !== bridge
    if (keyChanged || bridgeChanged) {
      previousKey.current = sessionKey
      previousBridge.current = bridge
      if (bridgeChanged || !sessionKey) setEnvironment(null)
      setError('')
      setOperationError('')
      setNotRepository(false)
      setOpen(false)
      setCreate(undefined)
      setQuery('')
    }
    if (!sessionKey || busy) return
    void bridge
      .getGitEnvironment(sessionKey)
      .then((value) => {
        if (current) {
          setEnvironment(value)
          setError('')
          setNotRepository(!value.root)
        }
      })
      .catch((cause: unknown) => {
        if (current) {
          const message = String(cause).replace(/^Error:\s*/, '')
          const outsideRepository = message.includes('当前目录不是 Git 仓库')
          if (outsideRepository) setEnvironment(null)
          setNotRepository(outsideRepository)
          setError(
            outsideRepository
              ? ''
              : /不支持|未知|不存在|unsupported|unknown/i.test(message)
                ? '当前远程服务尚不支持 Git 工作位置操作'
                : message,
          )
        }
      })
    return () => {
      current = false
    }
  }, [bridge, sessionKey, refreshToken, open, busy])
  const branches =
    environment?.branches.filter((branch) => branch.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())) ?? []
  const currentBranch = environment?.root
    ? environment.branch || environment.branches.find((branch) => branch.current)?.name
    : undefined
  const occupiedBasename = (path: string) =>
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .at(-1) || path
  const unavailable =
    disabledReason || (notRepository ? '当前目录非 Git 仓库。' : !environment ? error || '正在读取 Git 状态…' : '')
  const statusHint = !environment?.headSha
    ? '暂无提交，无法创建分支。'
    : environment.dirty
      ? '有未提交改动，暂不可切分支。'
      : !environment.branch
        ? '分离 HEAD。'
        : '工作区干净。'
  async function run(action: () => Promise<GitEnvironment | boolean>, closeImmediately = false) {
    if (busyRef.current) return
    const owns = () => targetRef.current.bridge === bridge && targetRef.current.sessionKey === sessionKey
    busyRef.current = true
    setBusy(true)
    setOperationError('')
    if (closeImmediately) setOpen(false)
    try {
      const result = await action()
      if (!owns()) return
      if (result === false) {
        if (closeImmediately) setOpen(true)
        return
      }
      if (typeof result !== 'boolean') setEnvironment(result)
      setOpen(false)
      setCreate(undefined)
    } catch (cause) {
      if (!owns()) return
      setOperationError(cause instanceof Error ? cause.message : String(cause))
      if (closeImmediately) setOpen(true)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  function startCreate(kind: 'branch' | 'worktree') {
    setOpen(false)
    setBase('HEAD')
    setBranchName('codex/')
    setOperationError('')
    setCreate(kind)
  }
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {currentBranch ? (
            <button
              type="button"
              aria-label={`Git 分支：${currentBranch}`}
              aria-busy={busy || undefined}
              title={currentBranch}
              disabled={busy || Boolean(disabledReason)}
              className={cn(
                'flex h-6 max-w-[140px] min-w-0 shrink items-center gap-1 rounded-md px-2 text-[length:var(--text-chrome-sm)] text-muted-foreground transition-colors enabled:hover:bg-secondary/60 enabled:hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset enabled:cursor-pointer disabled:opacity-100',
                showDisabled && 'cursor-not-allowed opacity-50 disabled:cursor-not-allowed disabled:opacity-50',
              )}
            >
              <GitBranch className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{currentBranch}</span>
              <ChevronDown className="size-3 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Git 分支与工作树"
              aria-busy={busy || undefined}
              disabled={busy || Boolean(disabledReason)}
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors enabled:hover:bg-secondary/60 enabled:hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset enabled:cursor-pointer disabled:opacity-100',
                showDisabled && 'cursor-not-allowed opacity-50 disabled:cursor-not-allowed disabled:opacity-50',
              )}
            >
              <Settings className="size-3.5" />
            </button>
          )}
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          aria-label="Git 工作位置"
          className="flex w-60 max-w-[calc(100vw-24px)] flex-col gap-1 rounded-xl p-1"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            ;(searchRef.current ?? reviewRef.current)?.focus()
          }}
        >
          {onReview && (
            <button
              ref={reviewRef}
              type="button"
              disabled={busy || Boolean(disabledReason)}
              onClick={() => {
                setOpen(false)
                onReview()
              }}
              className="flex h-7 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary disabled:opacity-50"
            >
              <FileDiff className="size-3.5 shrink-0" />
              查看变更
            </button>
          )}
          {notRepository ? (
            <p
              role="status"
              title="当前目录非 Git 仓库。"
              className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
            >
              当前目录非 Git 仓库。
            </p>
          ) : unavailable ? (
            <p
              role="status"
              title={unavailable}
              className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
            >
              {unavailable}
            </p>
          ) : (
            <>
              <p
                title={statusHint}
                className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-muted-foreground"
              >
                {statusHint}
              </p>
              <Input
                ref={searchRef}
                aria-label="搜索 Git 分支"
                placeholder="搜索分支"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="h-7 text-[length:var(--text-chrome-sm)]"
              />
              <div
                className="flex min-h-[72px] max-h-52 flex-col gap-1 overflow-y-auto py-1"
                role="listbox"
                aria-label="Git 分支"
              >
                {branches.map((branch) => {
                  const branchLabel = branch.kind === 'remote' ? `${branch.name} · 远程` : branch.name
                  const occupiedLabel = branch.occupiedBy
                    ? `已占用 · ${occupiedBasename(branch.occupiedBy)}`
                    : undefined
                  return (
                    <button
                      key={branch.ref}
                      type="button"
                      role="option"
                      aria-selected={branch.current}
                      title={branch.occupiedBy ? `${branchLabel}（${branch.occupiedBy}）` : branchLabel}
                      disabled={
                        busy ||
                        (!branch.current && (Boolean(branch.occupiedBy) || environment?.dirty || !environment?.headSha))
                      }
                      onClick={() => {
                        if (branch.current) setOpen(false)
                        else void run(() => onSwitch(branch.ref), true)
                      }}
                      className="flex min-h-7 w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary disabled:opacity-50"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate whitespace-nowrap">{branchLabel}</span>
                        {occupiedLabel && (
                          <span className="truncate whitespace-nowrap text-[length:var(--text-chrome-xs)] text-muted-foreground">
                            {occupiedLabel}
                          </span>
                        )}
                      </span>
                      {branch.current && <Check className="size-3.5 shrink-0" />}
                    </button>
                  )
                })}
              </div>
              <div className="border-t border-border pt-1">
                <button
                  type="button"
                  disabled={busy || !environment?.headSha || environment?.dirty}
                  onClick={() => startCreate('branch')}
                  className="flex h-7 w-full items-center rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary disabled:opacity-50"
                >
                  新建分支…
                </button>
                <button
                  type="button"
                  disabled={busy || !environment?.headSha}
                  onClick={() => startCreate('worktree')}
                  className="flex h-7 w-full items-center rounded-lg px-2 py-1 text-left text-[length:var(--text-chrome-sm)] hover:bg-secondary disabled:opacity-50"
                >
                  新建 Worktree…
                </button>
              </div>
            </>
          )}
          {(operationError || error) && environment && (
            <p
              role="alert"
              title={operationError || error}
              className="truncate whitespace-nowrap px-2 py-1 text-[length:var(--text-chrome-xs)] text-destructive"
            >
              {operationError || error}
            </p>
          )}
        </PopoverContent>
      </Popover>
      <Dialog
        open={Boolean(create)}
        onOpenChange={(value) => {
          if (!value && !busy) setCreate(undefined)
        }}
      >
        <DialogContent>
          <DialogTitle>{create === 'worktree' ? '新建 Worktree' : '新建分支'}</DialogTitle>
          <DialogDescription>
            {create === 'worktree'
              ? '从所选提交创建分离 HEAD 的工作树，不带入未提交改动。创建后在原项目中新建对话，带上文字、图片和输入模式。'
              : '从所选提交创建并切换分支，继续当前对话。'}
          </DialogDescription>
          {create === 'branch' && (
            <FormField label="分支名称" className="text-sm">
              <Input
                autoFocus
                aria-label="新分支名称"
                value={branchName}
                onChange={(event) => setBranchName(event.target.value)}
              />
            </FormField>
          )}
          <FormField label="起点" className="text-sm">
            <Select value={base} onValueChange={setBase}>
              <SelectTrigger
                autoFocus={create === 'worktree'}
                aria-label="Git 起点"
                className="rounded-lg bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="w-[var(--radix-select-trigger-width)]">
                <SelectItem value="HEAD">
                  当前提交{environment?.headSha ? ` · ${environment.headSha.slice(0, 7)}` : ''}
                </SelectItem>
                {environment?.branches.map((branch) => (
                  <SelectItem key={branch.ref} value={branch.ref}>
                    {branch.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {(operationError || error) && (
            <p role="alert" className="break-words text-sm text-destructive">
              {operationError || error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setCreate(undefined)}>
              取消
            </Button>
            <Button
              disabled={
                busy ||
                !environment?.headSha ||
                Boolean(disabledReason) ||
                (create === 'branch' && (!branchName.trim() || environment?.dirty))
              }
              onClick={() =>
                void run(() =>
                  create === 'worktree' ? onCreateWorktree(base) : onCreateBranch(branchName.trim(), base),
                )
              }
            >
              {busy ? '创建中' : '创建'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
