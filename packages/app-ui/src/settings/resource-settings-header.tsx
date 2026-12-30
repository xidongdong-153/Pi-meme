import type { ComponentProps } from 'react'
import { Search } from 'lucide-react'
import { IntegrationHeader } from '@pi-meme/ui/components/integration-header'
import { Input } from '@pi-meme/ui/components/ui/input'

export function ResourceSettingsHeader({
  hideSearch,
  ...props
}: ComponentProps<typeof IntegrationHeader> & { hideSearch?: boolean }) {
  if (props.title) return <IntegrationHeader {...props} />

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {props.children}
        <div className="flex max-w-full flex-wrap items-center gap-2">{props.actions}</div>
      </div>
      {!hideSearch && (
        <div className="flex h-8 items-center gap-2 rounded-lg border border-border/80 bg-secondary/50 px-3 transition-colors focus-within:bg-secondary/80">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            aria-label={props.searchLabel}
            placeholder={props.searchLabel}
            value={props.query}
            onChange={(event) => props.onQuery(event.target.value)}
            className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-chrome-base shadow-none focus-visible:ring-0"
          />
        </div>
      )}
    </div>
  )
}
