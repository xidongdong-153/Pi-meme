import type { ReactNode } from 'react'
import type { DesktopError } from '@pi-meme/contracts/desktop'
import { classifySystemError, SystemErrorCard } from '@pi-meme/ui/components/system-error-card'

const toastCard =
  'pointer-events-auto w-full min-w-[240px] max-w-md animate-in slide-in-from-right-4 shadow-lg backdrop-blur-xs'

export function SystemErrorToast({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed top-16 right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col items-end gap-2">
      {children}
    </div>
  )
}

export function ErrorNotice({
  message,
  onOpenSettings,
  onDismiss,
  extension,
  toast = true,
}: {
  message: string
  onOpenSettings: () => void
  onDismiss: () => void
  extension?: DesktopError['extension']
  toast?: boolean
}) {
  const copy = classifySystemError(message, Boolean(extension))
  if (extension?.code === 'memory-changed') {
    copy.title = '记忆已变更'
    copy.body = '请重新发送上一条消息。'
  } else if (extension?.code === 'memory-snapshot-invalid') {
    copy.title = '记忆快照已失效'
    copy.body = '请检查消息中的记忆块，修改后重发。'
  }
  if (!copy.text) return null
  const card = (
    <SystemErrorCard
      title={copy.title}
      body={copy.body}
      detail={copy.text}
      live={copy.live}
      onOpenSettings={copy.settings ? onOpenSettings : undefined}
      onDismiss={onDismiss}
      className={toastCard}
    />
  )
  return toast ? <SystemErrorToast>{card}</SystemErrorToast> : card
}

export function SystemErrorStack({
  items,
  contained = false,
}: {
  items: Array<{
    id: string
    message: string
    extension?: DesktopError['extension']
    onOpenSettings: () => void
    onDismiss: () => void
  }>
  contained?: boolean
}) {
  const visible = items.filter((item) => item.message.trim()).slice(0, 2)
  if (!visible.length) return null
  const cards = visible.map((item) => (
    <ErrorNotice
      key={item.id}
      toast={false}
      message={item.message}
      extension={item.extension}
      onOpenSettings={item.onOpenSettings}
      onDismiss={item.onDismiss}
    />
  ))
  return contained ? cards : <SystemErrorToast>{cards}</SystemErrorToast>
}
