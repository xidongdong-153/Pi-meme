import * as React from 'react'
import { cn } from '../../lib/utils'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      data-ui-control="input"
      className={cn(
        'flex h-8 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-1 text-chrome-base shadow-sm transition-[border-color,box-shadow] file:border-0 file:bg-transparent file:text-chrome-base file:font-medium placeholder:text-muted-foreground/70 enabled:hover:border-foreground/25 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = 'Input'
