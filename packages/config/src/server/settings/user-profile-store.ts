import { constants } from 'node:fs'
import { lstat, open, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import { maxImagePreviewBytes } from '@pi-meme/contracts/app-host'
import { storageLayoutRelativePaths as layout } from '@pi-meme/contracts/storage-paths'
import { writeConfigFile } from '@pi-meme/pi-runtime/config-file'
import { DEFAULT_USER_PROFILE } from '../../shared/settings/user-profile'

async function readProfileBytes(filename: string, maximum: number) {
  const before = await lstat(filename)
  if (!before.isFile() || path.relative(path.dirname(filename), path.dirname(await realpath(filename))) !== '')
    throw new Error('个人资料文件不允许符号链接或目录跳转')
  const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > maximum || info.dev !== before.dev || info.ino !== before.ino)
      throw new Error('个人资料文件类型、大小或身份无效')
    const bytes = Buffer.alloc(info.size + 1)
    let length = 0
    while (length < bytes.length) {
      const result = await file.read(bytes, length, bytes.length - length, length)
      if (!result.bytesRead) break
      length += result.bytesRead
    }
    if (length !== info.size) throw new Error('个人资料文件在读取期间发生变化')
    return bytes.subarray(0, length)
  } finally {
    await file.close()
  }
}
function avatarMime(bytes: Buffer) {
  if (
    bytes.length >= 45 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.toString('ascii', 12, 16) === 'IHDR' &&
    bytes.toString('ascii', bytes.length - 8, bytes.length - 4) === 'IEND'
  )
    return 'image/png'
  if (
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes.readUInt16BE(bytes.length - 2) === 65497
  )
    return 'image/jpeg'
  if (
    bytes.length >= 20 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) + 8 === bytes.length &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16))
  )
    return 'image/webp'
  if (
    bytes.length >= 14 &&
    ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) &&
    bytes[bytes.length - 1] === 59
  )
    return 'image/gif'
  return undefined
}

const avatarFilename = /^avatar\.(?:png|jpe?g|webp|gif)$/i
const profileLimit = 64 * 1024
type UserProfileInput = Partial<typeof DEFAULT_USER_PROFILE> & { avatarData?: string }

function checkedAvatarName(value: unknown) {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !avatarFilename.test(value))
    throw new Error('profile.json 的 avatarFile 只能是 avatar.png、avatar.jpg、avatar.jpeg、avatar.webp 或 avatar.gif')
  return value
}

async function assertRegularAvatar(directory: string, filename: string) {
  const info = await lstat(path.join(directory, filename)).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code !== 'ENOENT') throw cause
  })
  if (info && !info.isFile()) throw new Error('头像必须是普通文件，不能使用符号链接')
}

async function profileBytes(file: string) {
  try {
    return await readProfileBytes(file, profileLimit)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
    return undefined
  }
}

function parseProfile(bytes?: Buffer) {
  const value: unknown = bytes ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) : {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('个人资料格式无效')
  const record = value as Record<string, unknown>
  const field = (key: keyof typeof DEFAULT_USER_PROFILE) => {
    const text = record[key]
    if (text !== undefined && typeof text !== 'string') throw new Error('个人资料字段必须是文本')
    return text?.trim() || DEFAULT_USER_PROFILE[key]
  }
  return {
    name: field('name'),
    username: field('username'),
    email: field('email'),
    avatarText: field('avatarText'),
    avatarFile: checkedAvatarName(record.avatarFile),
  }
}

function decodeAvatar(data: string) {
  if (data.length > 64 + 4 * Math.ceil(maxImagePreviewBytes / 3)) throw new Error('头像过大')
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data)
  if (!match) throw new Error('头像必须是 PNG、JPEG、WebP 或 GIF 图片')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > maxImagePreviewBytes || avatarMime(bytes) !== `image/${match[1]}`)
    throw new Error('头像内容或大小无效')
  return { filename: `avatar.${match[1] === 'jpeg' ? 'jpg' : match[1]}`, bytes }
}

export class UserProfileStore {
  constructor(private readonly root: string) {}

  async read() {
    const directory = await realpath(this.root)
    const { avatarFile, ...profile } = parseProfile(await profileBytes(path.join(directory, layout.profileConfigFile)))
    let avatarUrl: string | undefined
    if (avatarFile) {
      try {
        const bytes = await readProfileBytes(path.join(directory, avatarFile), maxImagePreviewBytes)
        const mime = avatarMime(bytes)
        if (mime) avatarUrl = `data:${mime};base64,${bytes.toString('base64')}`
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause
      }
    }
    return { ...profile, avatarUrl }
  }

  async save(input: UserProfileInput) {
    const directory = await realpath(this.root)
    const file = path.join(directory, layout.profileConfigFile)
    const before = await profileBytes(file)
    const current = parseProfile(before)
    const assertUnchanged = async () => {
      const latest = await profileBytes(file)
      if (latest === undefined ? before !== undefined : !before || !latest.equals(before))
        throw new Error('个人资料已被外部修改，请重新读取后保存')
    }
    const previousAvatar = current.avatarFile
    if (previousAvatar) await assertRegularAvatar(directory, previousAvatar)
    const avatar = input.avatarData ? decodeAvatar(input.avatarData) : undefined
    const avatarFile = input.avatarData === '' ? undefined : (avatar?.filename ?? previousAvatar)
    const next = {
      ...parseProfileFields(current, input),
      avatarFile,
      updatedAt: new Date().toISOString(),
    }
    const raw = `${JSON.stringify(next, null, 2)}\n`
    if (Buffer.byteLength(raw) > profileLimit) throw new Error('个人资料过大')
    if (avatar) {
      await writeConfigFile(path.join(directory, avatar.filename), avatar.bytes, async () => {
        await assertUnchanged()
        await assertRegularAvatar(directory, avatar.filename)
      })
    }
    await writeConfigFile(file, raw, assertUnchanged)
    if (previousAvatar && (avatarFile === undefined || previousAvatar.toLowerCase() !== avatarFile.toLowerCase())) {
      await assertRegularAvatar(directory, previousAvatar)
      await rm(path.join(directory, previousAvatar), { force: true })
    }
    return this.read()
  }
}

function parseProfileFields(current: typeof DEFAULT_USER_PROFILE, input: UserProfileInput) {
  const field = (key: keyof typeof DEFAULT_USER_PROFILE) =>
    (input[key] ?? current[key]).trim() || DEFAULT_USER_PROFILE[key]
  return { name: field('name'), username: field('username'), email: field('email'), avatarText: field('avatarText') }
}
