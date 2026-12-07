import { useEffect, useState } from 'react'
import { Monitor } from 'lucide-react'
import { desktopComputer, type ComputerState } from '@pi-meme/contracts/computer-use'
import { SettingsCard, SettingsGroup, SettingsRow, settingsControlClassName } from '@pi-meme/ui/components/settings'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Switch } from '@pi-meme/ui/components/ui/switch'
import { cn } from '@pi-meme/ui/lib/utils'

function useComputerState() {
  const computer = desktopComputer()
  const [state, setState] = useState<ComputerState>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!computer) return
    let revision = 0
    function refresh() {
      const epoch = ++revision
      void computer?.state().then(
        (value) => {
          if (epoch === revision) setState(value)
        },
        (cause) => {
          if (epoch === revision) setError(String(cause))
        },
      )
    }
    const remove = computer.onChange(refresh)
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      revision++
      remove()
      window.removeEventListener('focus', refresh)
    }
  }, [computer])
  function act(work: Promise<void>) {
    setError('')
    void work.catch((cause) => setError(String(cause)))
  }
  return { computer, state, error, act }
}

function PermissionStatusBadge({ granted, pendingLabel = '未允许' }: { granted: boolean; pendingLabel?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium',
        granted
          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
      )}
    >
      {granted ? '已允许' : pendingLabel}
    </span>
  )
}

export function ComputerSettings({ onTry }: { onTry: () => void }) {
  const { computer, state, error, act } = useComputerState()
  if (!computer) {
    return (
      <SettingsCard>
        <SettingsRow className="justify-start gap-2.5 text-muted-foreground">
          <Monitor className="size-4 shrink-0" />
          <span>电脑操控仅支持 macOS 与 Windows 桌面客户端。</span>
        </SettingsRow>
      </SettingsCard>
    )
  }
  if (!state) {
    return (
      <SettingsCard>
        <SettingsRow role="status" className="text-muted-foreground">
          {error || '正在读取本机设置…'}
        </SettingsRow>
      </SettingsCard>
    )
  }
  const isMac = state.platform === 'darwin'
  const screenGranted = state.screenRecording === 'granted'

  return (
    <div className="space-y-6">
      <SettingsGroup title="通用">
        <SettingsCard>
          <SettingsRow className="flex-nowrap">
            <div className="min-w-0">
              <p className="font-medium">允许使用本机应用</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                开启后，Agent 可在普通任务与完全权限下通过 @电脑 查看窗口并操作本机应用。
              </p>
            </div>
            <Switch
              label="允许使用本机应用"
              checked={state.enabled}
              onChange={(value) => act(computer.enable(value))}
            />
          </SettingsRow>
          <SettingsRow className="flex-nowrap">
            <div className="min-w-0">
              <p className="font-medium">显示 Agent 操作光标</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                操作本机应用时，在目标位置显示独立于鼠标指针的虚拟光标与点击动效。
              </p>
            </div>
            <Switch
              label="显示 Agent 操作光标"
              checked={state.agentCursor}
              onChange={(value) => act(computer.setAgentCursor(value))}
            />
          </SettingsRow>
          <SettingsRow className="flex-nowrap">
            <div className="min-w-0">
              <p className="font-medium">快速体验</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                新建对话并预填 @电脑，尝试读取应用窗口或执行界面操作。
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className={settingsControlClassName}
              disabled={!state.enabled}
              onClick={onTry}
            >
              立即试用
            </Button>
          </SettingsRow>
        </SettingsCard>
      </SettingsGroup>

      {isMac && (
        <SettingsGroup title="macOS 系统权限">
          <SettingsCard>
            <SettingsRow className="flex-nowrap">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">辅助功能</span>
                  <PermissionStatusBadge granted={state.accessibility} />
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  用于读取应用窗口控件结构，并执行点击、填写与按键操作。
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className={settingsControlClassName}
                onClick={() => act(computer.permission('accessibility'))}
              >
                {state.accessibility ? '系统设置' : '前往授权'}
              </Button>
            </SettingsRow>
            <SettingsRow className="flex-nowrap">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">屏幕录制</span>
                  <PermissionStatusBadge granted={screenGranted} pendingLabel="截图需授权" />
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  仅在需要截取应用窗口画面时使用。
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className={settingsControlClassName}
                onClick={() => act(computer.permission('screen'))}
              >
                {screenGranted ? '系统设置' : '前往授权'}
              </Button>
            </SettingsRow>
          </SettingsCard>
        </SettingsGroup>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  )
}
