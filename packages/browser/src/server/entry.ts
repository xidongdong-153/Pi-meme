import type { BuiltinModuleContext, BuiltinModuleDescriptor } from '@pi-meme/contracts/builtin-module'
import type { BrowserDownload, BrowserWorkspace } from '@pi-meme/contracts/browser'
import { BrowserStore } from './store'

export const manifest: BuiltinModuleDescriptor = {
  name: '@pi-meme/browser',
  version: '0.0.0',
  piMeme: { sdkVersion: 3 },
}
export async function create(context: BuiltinModuleContext) {
  const store = new BrowserStore(context.dataDirectory)
  await store.initialize()
  const optProfileId = (value: unknown) => (typeof value === 'string' ? value : undefined)
  context.registerHandlers({
    'browser:snapshot': () => store.snapshot(),
    'browser:settings': (value) => store.settings(value),
    'browser:permission': (value, profileId) => store.permission(value, optProfileId(profileId)),
    'browser:history': (value, profileId) => store.history(value, optProfileId(profileId)),
    'browser:search-query': (value, profileId) => store.searchQuery(value, optProfileId(profileId)),
    'browser:download': (value, profileId) =>
      store.download(value as BrowserDownload | string, optProfileId(profileId)),
    'browser:clear-downloads': (profileId) => store.clearDownloads(optProfileId(profileId)),
    'browser:profile-create': (input) => store.profileCreate(input),
    'browser:profile-update': (id, patch) => store.profileUpdate(String(id), patch),
    'browser:profile-select': (id) => store.profileSelect(String(id)),
    'browser:profile-delete': (id) => store.profileDelete(String(id)),
    'browser:bookmark-save': (input, profileId) => store.bookmarkSave(input, optProfileId(profileId)),
    'browser:bookmark-remove': (id, profileId) => store.bookmarkRemove(String(id), optProfileId(profileId)),
    'browser:profile-data': (profileId) => store.profileData(optProfileId(profileId)),
    'browser:workspace': (owner) => store.workspace(String(owner)),
    'browser:peek-workspace': (owner) => {
      if (typeof owner !== 'string') throw new Error('浏览器读取目标无效')
      return store.peekWorkspace(owner)
    },
    'browser:annotation-image': (owner, id) => {
      if (typeof owner !== 'string' || typeof id !== 'string') throw new Error('批注读取目标无效')
      return store.annotationImage(owner, id)
    },
    'browser:save-workspace': (owner, value) => store.saveWorkspace(String(owner), value as BrowserWorkspace),
    'browser:rebind': (from, to) => store.rebind(String(from), String(to)),
  })
}
