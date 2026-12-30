import { useSyncExternalStore } from 'react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'

export type ConfirmRequest = {
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
}

type Pending = { request: ConfirmRequest; resolve: (accepted: boolean) => void }

export class ConfirmController {
  private queue: Pending[] = []
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getCurrent = (): ConfirmRequest | null => this.queue[0]?.request ?? null

  request = (request: ConfirmRequest): Promise<boolean> =>
    new Promise((resolve) => {
      this.queue.push({ request, resolve })
      this.emit()
    })

  respond = (accepted: boolean) => {
    const current = this.queue.shift()
    if (!current) return
    current.resolve(accepted)
    this.emit()
  }

  cancelAll = () => {
    const pending = this.queue.splice(0)
    for (const item of pending) item.resolve(false)
    if (pending.length) this.emit()
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }
}

export function ConfirmDialog({ controller }: { controller: ConfirmController }) {
  const current = useSyncExternalStore(controller.subscribe, controller.getCurrent, controller.getCurrent)
  return (
    <Dialog
      open={Boolean(current)}
      onOpenChange={(open) => {
        if (!open) controller.respond(false)
      }}
    >
      <DialogContent size="confirm">
        <DialogTitle>{current?.title}</DialogTitle>
        <DialogDescription>{current?.description}</DialogDescription>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" className="px-3.5 text-chrome-sm" onClick={() => controller.respond(false)}>
            {current?.cancelLabel ?? '取消'}
          </Button>
          <Button className="px-3.5 text-chrome-sm" onClick={() => controller.respond(true)}>
            {current?.confirmLabel ?? '确认'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
