import { useRef, type ReactNode, type Ref } from 'react'
import { ChevronRight, Search, X } from 'lucide-react'
import { Button, type ButtonProps } from '@pi-meme/ui/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import { Input } from '@pi-meme/ui/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'
import { cn } from '@pi-meme/ui/lib/utils'

type SwarmOption<Value extends string> = { value: Value; label: string; detail?: string; disabled?: boolean }

function repeatedLabels(labels: string[]) {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const label of labels) {
    if (seen.has(label)) repeated.add(label)
    seen.add(label)
  }
  return repeated
}

export function SwarmSelect<Value extends string>({
  label,
  options,
  value,
  onValueChange,
  disabled,
  compact,
  className,
  ref,
}: {
  label: string
  options: readonly SwarmOption<Value>[]
  value: Value
  onValueChange: (value: Value) => void
  disabled?: boolean
  compact?: boolean
  className?: string
  ref?: Ref<HTMLButtonElement>
}) {
  // Radix reserves the empty string for placeholders. An empty Swarm value is a selectable default.
  const key = (value: string) => `option:${value}`
  const duplicates = repeatedLabels(options.map((entry) => entry.label))
  const labels = options.map((entry) =>
    duplicates.has(entry.label) && entry.detail ? `${entry.label} · ${entry.detail}` : entry.label,
  )
  const ambiguous = repeatedLabels(labels)
  const choices = options.map((entry, index) => {
    const detail = duplicates.has(entry.label) ? entry.detail : undefined
    const context =
      ambiguous.has(labels[index]) && entry.value ? [detail, entry.value].filter(Boolean).join(' · ') : detail
    return { ...entry, context, text: context ? `${entry.label} · ${context}` : entry.label }
  })
  const selected = choices.find((entry) => entry.value === value)
  return (
    <Select
      value={key(value)}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((entry) => key(entry.value) === next)
        if (option) onValueChange(option.value)
      }}
    >
      <SelectTrigger
        ref={ref}
        aria-label={label}
        className={cn(
          'text-left',
          compact ? 'h-8 gap-1.5 px-2.5 text-xs shadow-none' : selected?.context && 'h-auto min-h-9',
          className,
        )}
      >
        <SelectValue>
          {selected?.context && !compact ? (
            <>
              <span className="block truncate">{selected.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{selected.context}</span>
            </>
          ) : (
            selected?.text
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start" collisionPadding={8}>
        {choices.map((option) => (
          <SelectItem
            key={option.value}
            value={key(option.value)}
            disabled={option.disabled}
            aria-label={option.text}
            textValue={option.text}
            className={compact ? 'text-xs' : undefined}
          >
            {option.label}
            {option.context && (
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{option.context}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function SwarmSearch({
  label,
  placeholder,
  value,
  onChange,
  className,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={input}
        role="searchbox"
        enterKeyHint="search"
        aria-label={label}
        className="h-8 border-transparent bg-secondary/60 pr-8 pl-8 text-[13px] shadow-none"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute top-1/2 right-1 size-6 -translate-y-1/2 text-muted-foreground [&_svg]:size-3.5"
          aria-label="清除搜索"
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          <X />
        </Button>
      )}
    </div>
  )
}

export function SwarmTextButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      variant="link"
      size="xs"
      className={cn(
        'h-auto max-w-full justify-start gap-1 px-0 py-0 text-xs whitespace-normal [&_svg]:size-3',
        className,
      )}
      {...props}
    />
  )
}

export function SwarmInlineDetails({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible className="min-w-0 max-w-full">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          className="group h-auto min-h-6 max-w-full justify-start gap-1 px-1 text-left text-xs whitespace-normal text-muted-foreground [&_svg]:size-3"
        >
          <ChevronRight
            aria-hidden="true"
            className="transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
          />
          {title}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-1 pt-1">{children}</CollapsibleContent>
    </Collapsible>
  )
}
