import { useRef, useState } from 'react'
import { ArrowLeft, Globe, Monitor } from 'lucide-react'
import type { ClientService } from '@pi-meme/contracts/host'
import type { SelectWorkspace } from '@pi-meme/contracts/sessions'
import { Popover, PopoverContent, PopoverTrigger } from '@pi-meme/ui/components/ui/popover'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { Button } from '@pi-meme/ui/components/ui/button'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { Input } from '@pi-meme/ui/components/ui/input'
import { useDelayedFlag } from '@pi-meme/ui/lib/use-delayed-flag'
import { cn } from '@pi-meme/ui/lib/utils'
import { serviceLabel, serviceStatus } from './service-ui'

const SWITCH_BTN_RESERVE = ['切换中', '确认切换'] as const

export function LocationSelector({
  services,
  serviceId,
  disabledReason,
  onSelect,
  onError,
}: {
  services: ClientService[]
  serviceId: string
  disabledReason?: string
  onSelect: (id: string, input: SelectWorkspace) => Promise<boolean>
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedService, setSelectedService] = useState<string>()
  const searchRef = useRef<HTMLInputElement>(null)
  const targetService = services.find((service) => service.id === selectedService)
  const [pending, setPending] = useState<{ service: ClientService; input: SelectWorkspace; name: string }>()
  const [busy, setBusy] = useState(false)
  const current = services.find((service) => service.id === serviceId)
  const showDisabled = useDelayedFlag(Boolean(disabledReason))
  const label = current?.local
    ? '此计算机'
    : current
      ? `远程 · ${serviceLabel(current)}${current.transport === 'ssh' ? ' · SSH' : ''}`
      : '选择工作位置'
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          if (value) {
            setSelectedService(undefined)
            setQuery('')
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={current ? `工作位置：${label}` : label}
            aria-description={disabledReason}
            disabled={Boolean(disabledReason)}
            className={cn(
              'flex h-6 min-w-0 max-w-[180px] shrink items-center gap-1 rounded-md px-2 text-chrome-sm text-muted-foreground transition-colors enabled:hover:bg-secondary/60 enabled:hover:text-foreground data-[state=open]:bg-secondary/60 data-[state=open]:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset enabled:cursor-pointer disabled:opacity-100',
              showDisabled && 'cursor-not-allowed opacity-50 disabled:cursor-not-allowed disabled:opacity-50',
            )}
          >
            {current?.local ? (
              <Monitor className="size-3.5 shrink-0" />
            ) : (
              <Globe className="size-3.5 shrink-0 text-primary" />
            )}
            <span className="truncate">{label}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          aria-label="选择工作位置"
          className="w-60 max-w-[calc(100vw-24px)] space-y-1 rounded-xl p-1"
        >
          {targetService && (
            <button
              type="button"
              aria-label="返回工作位置服务列表"
              title={serviceLabel(targetService)}
              onClick={() => {
                setSelectedService(undefined)
                setQuery('')
                searchRef.current?.focus()
              }}
              className="flex h-7 max-w-full items-center gap-1 rounded-lg px-2 py-1 text-left text-chrome-sm text-muted-foreground hover:bg-secondary"
            >
              <ArrowLeft className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate whitespace-nowrap">{serviceLabel(targetService)}</span>
            </button>
          )}
          <Input
            ref={searchRef}
            aria-label={targetService ? '搜索工作位置项目' : '搜索工作位置服务'}
            placeholder={targetService ? '搜索项目' : '搜索远程服务'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-7 text-chrome-sm"
          />
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {targetService
              ? [
                  { kind: 'standalone' as const, name: '不在项目中工作', cwd: '' },
                  ...targetService.projects.map((project) => ({
                    kind: 'project' as const,
                    cwd: project.cwd,
                    name: project.name,
                  })),
                ]
                  .filter((project) =>
                    `${project.name} ${project.cwd}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
                  )
                  .map((project) => (
                    <button
                      key={project.kind === 'project' ? project.cwd : 'standalone'}
                      type="button"
                      title={project.cwd || project.name}
                      disabled={targetService.clientStatus !== 'connected'}
                      onClick={() => {
                        setPending({
                          service: targetService,
                          input:
                            project.kind === 'project' ? { kind: 'project', cwd: project.cwd } : { kind: 'standalone' },
                          name: project.name,
                        })
                        setOpen(false)
                      }}
                      className="flex h-7 w-full items-center rounded-lg px-2 py-1 text-left text-chrome-sm hover:bg-secondary disabled:opacity-50"
                    >
                      <span className="min-w-0 truncate whitespace-nowrap">{project.name}</span>
                    </button>
                  ))
              : services
                  .filter((service) => serviceLabel(service).toLocaleLowerCase().includes(query.toLocaleLowerCase()))
                  .map((service) => {
                    const name = serviceLabel(service)
                    const status = service.clientStatus !== 'connected' ? serviceStatus(service) : undefined
                    return (
                      <button
                        key={service.id}
                        type="button"
                        title={status ? `${name} · ${status}` : name}
                        onClick={() => {
                          setSelectedService(service.id)
                          setQuery('')
                          searchRef.current?.focus()
                        }}
                        className="flex h-7 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-chrome-sm hover:bg-secondary"
                      >
                        {service.local ? (
                          <Monitor className="size-3.5 shrink-0" />
                        ) : (
                          <Globe className="size-3.5 shrink-0 text-primary" />
                        )}
                        <span className="min-w-0 flex-1 truncate whitespace-nowrap">{name}</span>
                        {status && (
                          <span className="max-w-[45%] shrink-0 truncate whitespace-nowrap text-right text-chrome-xs text-muted-foreground">
                            {status}
                          </span>
                        )}
                      </button>
                    )
                  })}
          </div>
        </PopoverContent>
      </Popover>
      <Dialog
        open={Boolean(pending)}
        onOpenChange={(value) => {
          if (!value && !busy) setPending(undefined)
        }}
      >
        <DialogContent size="confirm">
          <DialogTitle>切换工作位置</DialogTitle>
          <DialogDescription>
            在{pending?.service.local ? '此计算机' : `远程 ${pending ? serviceLabel(pending.service) : ''}`}的“
            {pending?.name}”中创建新对话，带上文字、图片和输入模式。旧对话继续保留。
          </DialogDescription>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="outline"
              className="px-3.5 text-chrome-sm"
              disabled={busy}
              onClick={() => setPending(undefined)}
            >
              取消
            </Button>
            <Button
              className="px-3.5 text-chrome-sm"
              disabled={busy}
              onClick={() => {
                if (!pending) return
                const target = pending
                setBusy(true)
                void onSelect(target.service.id, target.input)
                  .then(() => setPending(undefined))
                  .catch((cause: unknown) => {
                    onError(String(cause))
                    setPending(undefined)
                  })
                  .finally(() => setBusy(false))
              }}
            >
              <CrossfadeText reserve={SWITCH_BTN_RESERVE} textClassName="whitespace-nowrap">
                {busy ? '切换中' : '确认切换'}
              </CrossfadeText>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
