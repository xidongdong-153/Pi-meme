export type BrowserProfile = { id: string; name: string }
export type BrowserProfiles = { profiles: BrowserProfile[]; activeId: string }
export type BrowserProfileChange =
  { type: 'create'; name: string } | { type: 'rename'; id: string; name: string } | { type: 'select'; id: string }

export const profileNameLimit = 40
export const personalTabLimit = 100
export const browserBookmarkLimit = 10_000
export const recentlyClosedLimit = 20
export const bookmarkFolderLimit = 512
export const bookmarkTitleLimit = 1024
export const bookmarkUrlLimit = 8192

const personalPrefix = 'personal:'

export function personalBrowserOwner(profileId: string): string {
  return personalPrefix + profileId
}

export function personalBrowserProfileId(owner: string): string | undefined {
  return owner.startsWith(personalPrefix) ? owner.slice(personalPrefix.length) : undefined
}

export function isBrowserProfileId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
}
