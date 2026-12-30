import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '../../lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogPortal = DialogPrimitive.Portal
export const DialogClose = DialogPrimitive.Close

export const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-black/60 backdrop-blur-xs duration-200 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:fill-mode-forwards',
      className,
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const dialogSizeClasses = {
  confirm: 'max-w-[400px] p-5 gap-3',
  default: 'max-w-md p-5 gap-3',
  lg: 'max-w-lg p-5 gap-3',
} as const

export type DialogContentSize = keyof typeof dialogSizeClasses

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    size?: DialogContentSize
    overlayClassName?: string
    closeButtonProps?: Pick<
      React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close>,
      'aria-label' | 'className' | 'disabled'
    >
  }
>(
  (
    {
      className,
      children,
      size = 'default',
      closeButtonProps,
      overlayClassName,
      onOpenAutoFocus,
      onCloseAutoFocus,
      ...props
    },
    ref,
  ) => {
    const parentFocus = React.useRef<{ dialog: HTMLElement; opener: HTMLElement } | null>(null)
    return (
      <DialogPortal>
        <DialogOverlay className={overlayClassName} />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            'fixed left-[50%] top-[50%] z-50 grid w-full max-h-[calc(100vh-4rem)] min-w-0 overflow-hidden translate-x-[-50%] translate-y-[-50%] border border-border bg-card shadow-xl duration-200 ease-out rounded-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-98 data-[state=open]:zoom-in-98 data-[state=closed]:fill-mode-forwards',
            dialogSizeClasses[size],
            className,
          )}
          {...props}
          onOpenAutoFocus={(event) => {
            const opener = document.activeElement
            const dialog = opener?.closest<HTMLElement>('[role="dialog"][data-state="open"]')
            parentFocus.current = dialog && opener instanceof HTMLElement ? { dialog, opener } : null
            onOpenAutoFocus?.(event)
          }}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus?.(event)
            const parent = parentFocus.current
            if (event.defaultPrevented || !parent?.dialog.isConnected || parent.dialog.dataset.state !== 'open') return
            event.preventDefault()
            const { dialog, opener } = parent
            const target =
              dialog.contains(opener) && opener.getClientRects().length && !opener.matches(':disabled')
                ? opener
                : dialog
            target.focus({ preventScroll: true })
          }}
        >
          {children}
          <DialogPrimitive.Close
            {...closeButtonProps}
            className={cn(
              'absolute right-4 top-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none cursor-pointer',
              closeButtonProps?.className,
            )}
          >
            <X className="size-3.5" />
            <span className="sr-only">关闭</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPortal>
    )
  },
)
DialogContent.displayName = DialogPrimitive.Content.displayName

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex flex-col gap-1.5 ui-clear-end-close text-center sm:text-left', className)} {...props} />
  )
}
DialogHeader.displayName = 'DialogHeader'

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />
}
DialogFooter.displayName = 'DialogFooter'

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-chrome-title font-semibold leading-snug tracking-tight text-foreground break-words', className)}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-chrome-sm leading-relaxed text-muted-foreground break-words', className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName
