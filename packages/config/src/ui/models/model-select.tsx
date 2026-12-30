import { Sparkles } from 'lucide-react'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import type { PiModel } from '@pi-meme/contracts/pi'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'

export function ModelSelect({
  models,
  current,
  disabled,
  placeholder,
  displayText,
  onSelect,
}: {
  models: PiModel[]
  current?: PiModel
  disabled: boolean
  placeholder?: string
  displayText?: string
  onSelect: (model: PiModel) => void
}) {
  const key = (model: PiModel) => JSON.stringify([model.provider, model.id])
  const choices = current && !models.some((model) => key(model) === key(current)) ? [current, ...models] : models
  const currentValue = current ? key(current) : ''

  return (
    <div className="flex items-center min-w-0">
      <Select
        value={currentValue}
        disabled={disabled || !models.length}
        onValueChange={(val) => {
          const model = choices.find((entry) => key(entry) === val)
          if (model) onSelect(model)
        }}
      >
        <SelectTrigger
          aria-label="模型选择"
          className="h-8 min-w-[140px] max-w-[220px] text-xs bg-secondary/50 border-border hover:bg-secondary/80 focus:outline-none gap-1"
        >
          <Sparkles className="size-3.5 text-muted-foreground shrink-0" />
          {displayText !== undefined ? (
            <CrossfadeText className="w-40 text-left" textClassName="truncate">
              {displayText}
            </CrossfadeText>
          ) : (
            <SelectValue
              placeholder={models.length ? (placeholder ?? '选择模型') : disabled ? '加载模型中...' : '暂无可用模型'}
            />
          )}
        </SelectTrigger>
        <SelectContent className="max-h-72 rounded-xl p-1">
          {choices.map((model) => (
            <SelectItem
              key={key(model)}
              value={key(model)}
              className="min-h-7 min-w-0 rounded-lg px-2 py-1 text-[length:var(--text-chrome-sm)] [&>span:first-child]:block [&>span:first-child]:min-w-0 [&>span:first-child]:flex-1 [&>span:first-child]:overflow-hidden"
            >
              <span
                title={`${model.provider} / ${model.name ?? model.id}`}
                className="block truncate whitespace-nowrap"
              >
                <span className="text-foreground">{model.provider}</span>
                <span className="ml-1 text-muted-foreground">/ {model.name ?? model.id}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
