import { spawn } from 'node:child_process'
import { once } from 'node:events'
import electron from 'electron'
import { desktopRelaunchExitCode, forgeDesktopSwitch } from './lifecycle.mjs'

// Forge 的 Vite 服务跟随此进程；存储维护只重启 Electron，不结束整个开发入口。
const args = [`--${forgeDesktopSwitch}`, ...process.argv.slice(2)]
let desktop
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopping = true
    desktop?.kill(signal === 'SIGHUP' ? 'SIGTERM' : signal)
  })
}
for (;;) {
  desktop = spawn(electron, args, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] })
  const [code, signal] = await once(desktop, 'exit')
  if (!stopping && code === desktopRelaunchExitCode) continue
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1)
  break
}
