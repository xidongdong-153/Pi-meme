import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../lib/utils'

export const settingsControlClassName = 'settings-control h-8 max-w-full rounded-lg text-chrome-sm shadow-none'
export const settingsCardClassName =
  'settings-card min-w-0 divide-y divide-border/40 overflow-hidden rounded-xl border border-border/70 bg-card/40 text-chrome-sm'

export function SettingsGroup({
  title,
  action,
  className,
  children,
  ...props
}: ComponentProps<'section'> & { title: string; action?: ReactNode }) {
  return (
    <section aria-label={title} className={cn('settings-group min-w-0 space-y-2', className)} {...props}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-chrome-title font-semibold text-foreground select-none">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function SettingsCard({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn(settingsCardClassName, className)} {...props} />
}

export function SettingsRow({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'settings-row flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-3 text-chrome-base',
        className,
      )}
      {...props}
    />
  )
}
