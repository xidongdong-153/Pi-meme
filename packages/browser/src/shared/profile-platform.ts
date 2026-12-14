import type { BrowserPlatform } from '@pi-meme/contracts/browser'

// Tab operations already carry a tab ID or owner. Bind the remaining calls to the
// profile that opened the surface, even if another profile is selected meanwhile.
export function profilePlatform(platform: BrowserPlatform, profileId: string): BrowserPlatform {
  return {
    ...platform,
    snapshot: () => platform.snapshot(profileId),
    settings: (patch) => platform.settings(patch, profileId),
    permission: (value) => platform.permission(value, profileId),
    history: (id) => platform.history(id, profileId),
    suggest: (query) => platform.suggest(query, profileId),
    searchQuery: (value) => platform.searchQuery(value, profileId),
    download: (id, action) => platform.download(id, action, profileId),
    clear: (parts) => platform.clear(parts, profileId),
    agent: undefined,
    agentInteraction: undefined,
    endAgent: undefined,
    takeOver: undefined,
    stopAgent: undefined,
    resolveHandOff: undefined,
    agentState: undefined,
  }
}
