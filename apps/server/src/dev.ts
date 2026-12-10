import { homedir } from 'node:os'
import path from 'node:path'
import { defaultDevHomeRelativePath } from '@pi-meme/contracts/storage-paths'
import { defaultDevelopmentHostPort } from '@pi-meme/contracts/host-runtime'

process.env.NODE_ENV = 'development'
process.env.PI_MEME_PORT ??= String(defaultDevelopmentHostPort)
process.env.PI_MEME_HOME ??= process.env.PI_MEME_DEV_HOME ?? path.join(homedir(), defaultDevHomeRelativePath)

await import('./main')
