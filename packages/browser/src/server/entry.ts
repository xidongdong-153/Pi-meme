import type { BuiltinModuleContext, BuiltinModuleDescriptor } from '@pi-meme/contracts/builtin-module'
import type { BrowserDownload, BrowserWorkspace } from '@pi-meme/contracts/browser'
import { BrowserStores } from './profiles'

export const manifest: BuiltinModuleDescriptor = {
  name: '@pi-meme/browser',
  version: '0.0.0',
  piMeme: { sdkVersion: 3 },
}

function readOwner(owner: unknown) {
  if (typeof owner !== 'string' || !owner || owner.length > 2048) throw new Error('浏览器工作区目标无效')
  return owner
}

export async function create(context: BuiltinModuleContext) {
  const stores = new BrowserStores(context.dataDirectory)
  await stores.collaboration.initialize()
  context.registerHandlers({
    'browser:profiles': (change) => stores.profiles(change),
    'browser:snapshot': async (id) => (await stores.forProfile(id)).snapshot(),
    'browser:settings': async (value, id) => (await stores.forProfile(id)).settings(value),
    'browser:permission': async (value, id) => (await stores.forProfile(id)).permission(value),
    'browser:history': async (value, id) => (await stores.forProfile(id)).history(value),
    'browser:search-query': async (value, id) => (await stores.forProfile(id)).searchQuery(value ?? undefined),
    'browser:download': async (value, id) => (await stores.forProfile(id)).download(value as BrowserDownload | string),
    'browser:clear-downloads': async (id) => (await stores.forProfile(id)).clearDownloads(),
    'browser:workspace': async (target, reset) => {
      const owner = readOwner(target)
      return (await stores.forOwner(owner)).workspace(owner, reset === true)
    },
    'browser:save-workspace': async (target, value) => {
      const owner = readOwner(target)
      return (await stores.forOwner(owner)).saveWorkspace(owner, value as BrowserWorkspace)
    },
    'browser:agent-tabs': (owner, change) => stores.collaboration.agentTabs(readOwner(owner), change),
    'browser:peek-workspace': (owner) => stores.collaboration.peekWorkspace(readOwner(owner)),
    'browser:annotation-image': (owner, id) => {
      if (typeof id !== 'string') throw new Error('批注读取目标无效')
      return stores.collaboration.annotationImage(readOwner(owner), id)
    },
    'browser:rebind': (from, to) => stores.collaboration.rebind(readOwner(from), readOwner(to)),
  })
}
