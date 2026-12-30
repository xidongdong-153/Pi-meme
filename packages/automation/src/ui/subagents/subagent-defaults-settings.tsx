import { useState } from 'react'
import { CrossfadeText } from '@pi-meme/ui/components/crossfade-text'
import { RevealContent } from '@pi-meme/ui/components/reveal-content'
import type { PiModel, ThinkingLevel } from '@pi-meme/contracts/pi'
import { thinkingLevels } from '@pi-meme/contracts/pi'
import type { SubagentDefaults, SubagentDefaultsPatch } from '@pi-meme/contracts/settings'
import { Button } from '@pi-meme/ui/components/ui/button'
import { SettingsCard, SettingsRow, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@pi-meme/ui/components/ui/select'

const labels: Record<ThinkingLevel, string> = {
  off: '关闭',
  minimal: '极小',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最大',
}
const modelKey = (model: Pick<PiModel, 'provider' | 'id'>) => JSON.stringify([model.provider, model.id])

export function SubagentDefaultsSettings({
  models,
  value,
  loading,
  connected,
  pending,
  status,
  failed,
  onSave,
  onModels,
}: {
  models: PiModel[]
  value: SubagentDefaults
  loading: boolean
  connected: boolean
  pending: SubagentDefaultsPatch
  status: Partial<Record<keyof SubagentDefaults, string>>
  failed: SubagentDefaultsPatch
  onSave: (patch: SubagentDefaultsPatch) => void
  onModels: () => void
}) {
  const [hasLoaded, setHasLoaded] = useState(!loading)
  if (!loading && !hasLoaded) setHasLoaded(true)
  const ready = hasLoaded || !loading
  const selectedModel = value.model && models.find((model) => modelKey(model) === modelKey(value.model!))
  const unavailable = value.model && !models.some((model) => modelKey(model) === modelKey(value.model!))
  const fields = [
    { field: 'model' as const, title: '成员默认模型' },
    { field: 'thinkingLevel' as const, title: '成员默认思考强度' },
  ]
  return (
    <div className="flex flex-col gap-6">
      <SettingsCard>
        {fields.map(({ field, title }) => (
          <div key={field}>
            <SettingsRow>
              <div className="flex min-w-0 flex-col gap-1">
                <h3 className="font-medium">{title}</h3>
              </div>
              <Select
                value={
                  !ready
                    ? ''
                    : field === 'model'
                      ? value.model
                        ? modelKey(value.model)
                        : 'inherit'
                      : (value.thinkingLevel ?? 'inherit')
                }
                disabled={!ready || !connected || field in pending}
                onValueChange={(selection) => {
                  if (field === 'model') {
                    const model = models.find((entry) => modelKey(entry) === selection)
                    if (selection === 'inherit') onSave({ model: null })
                    else if (model) onSave({ model: { provider: model.provider, id: model.id } })
                  } else onSave({ thinkingLevel: selection === 'inherit' ? null : (selection as ThinkingLevel) })
                }}
              >
                <SelectTrigger
                  aria-label={title}
                  className="h-8 w-full max-w-full text-xs sm:w-60 rounded-lg shadow-none"
                >
                  <SelectValue placeholder="读取中…">
                    <CrossfadeText className="max-w-full" textClassName="truncate">
                      {!ready
                        ? '读取中…'
                        : field === 'model'
                          ? value.model
                            ? `${value.model.provider} / ${selectedModel?.name ?? value.model.id}${unavailable ? '（当前不可用）' : ''}`
                            : '继承主会话'
                          : value.thinkingLevel
                            ? labels[value.thinkingLevel]
                            : '继承主会话'}
                    </CrossfadeText>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent side="bottom">
                  <SelectItem value="inherit">继承主会话</SelectItem>
                  {field === 'model' ? (
                    <>
                      {unavailable && value.model && (
                        <SelectItem value={modelKey(value.model)} disabled>
                          {value.model.provider} / {value.model.id}（当前不可用）
                        </SelectItem>
                      )}
                      {models.map((model) => (
                        <SelectItem key={modelKey(model)} value={modelKey(model)}>
                          {model.provider} / {model.name ?? model.id}
                        </SelectItem>
                      ))}
                    </>
                  ) : (
                    thinkingLevels.map((level) => (
                      <SelectItem key={level} value={level}>
                        {labels[level]}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </SettingsRow>
            <RevealContent ready={field === 'model' && ready && Boolean(unavailable || !models.length)}>
              <div className="px-4 pb-3 text-chrome-xs text-muted-foreground">
                {unavailable ? '已保存的模型当前不可用，请重新选择或恢复继承。' : '暂无可用模型。'}
                <Button className={settingsControlClassName} variant="link" size="sm" onClick={onModels}>
                  前往模型设置
                </Button>
              </div>
            </RevealContent>
            <RevealContent ready={Boolean(status[field])}>
              <p role="status" className="px-4 pb-3 text-chrome-xs text-muted-foreground">
                <CrossfadeText>{status[field] ?? ''}</CrossfadeText>
                {field in failed && (
                  <Button
                    className={settingsControlClassName}
                    variant="link"
                    size="sm"
                    disabled={!connected || field in pending}
                    onClick={() =>
                      onSave(field === 'model' ? { model: failed.model! } : { thinkingLevel: failed.thinkingLevel! })
                    }
                  >
                    重试
                  </Button>
                )}
              </p>
            </RevealContent>
          </div>
        ))}
      </SettingsCard>
      {!connected && (
        <p role="status" className="text-xs text-destructive">
          服务未连接，暂时无法保存设置。
        </p>
      )}
    </div>
  )
}
