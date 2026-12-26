import type { SecureCredentialStorage } from '@pi-meme/contracts/secure-storage'
import { loadPiSdk } from '@pi-meme/pi-runtime/sdk/load'
import {
  createDesktopModelRuntime,
  modelProviderAllowsOrigin,
  modelProviderTokenForOrigin,
} from '@pi-meme/pi-runtime/sdk/model-runtime'

/** 配置页和 Worker 均校验当前声明，以及实际签发令牌的那份模型快照。 */
export function createMcpProviderTokenReader(agentDir: string, credentials: SecureCredentialStorage) {
  let runtime: ReturnType<typeof createDesktopModelRuntime> | undefined
  return async (id: string, url: string) => {
    const origin = new URL(url).origin
    if (!(await modelProviderAllowsOrigin(agentDir, credentials, id, origin)))
      throw new Error('MCP 服务地址与模型凭据目标不一致')
    runtime ??= loadPiSdk()
      .then((sdk) => createDesktopModelRuntime(sdk, agentDir, credentials))
      .catch((cause: unknown) => {
        runtime = undefined
        throw cause
      })
    return modelProviderTokenForOrigin(await runtime, id, origin)
  }
}
