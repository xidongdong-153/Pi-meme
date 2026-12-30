import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils'

export function FormField({
  label,
  description,
  className,
  children,
  ...props
}: ComponentProps<'label'> & { label: ReactNode; description?: ReactNode }) {
  return (
    <label className={cn('flex min-w-0 flex-col text-chrome-sm', className)} {...props}>
      <span className="mb-2 font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{label}</span>
      {children}
      {description && (
        <span className="mt-1 text-chrome-xs font-normal leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          {description}
        </span>
      )}
    </label>
  )
}
