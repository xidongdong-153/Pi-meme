function normalizeSegments(segments: string[]): string[] | null {
  const stack: string[] = []
  for (const part of segments) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length === 0) return null
      stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack
}

function normalizeAbsolute(raw: string): { prefix: string; segments: string[]; caseInsensitiveDrive: boolean } | null {
  const normalized = raw.replace(/\\/g, '/')
  const winDrive = /^([a-zA-Z]:)(?:\/(.*))?$/.exec(normalized)
  if (winDrive) {
    const segments = normalizeSegments((winDrive[2] ?? '').split('/'))
    if (!segments) return null
    return { prefix: winDrive[1].toLowerCase(), segments, caseInsensitiveDrive: true }
  }
  if (normalized.startsWith('/')) {
    const segments = normalizeSegments(normalized.slice(1).split('/'))
    if (!segments) return null
    return { prefix: '/', segments, caseInsensitiveDrive: false }
  }
  return null
}

/**
 * 拆分路径中可能携带的 `#hash` 锚点（仅识别非行号锚点，行号已由上层解析）。
 */
export function splitPathHash(rawPath: string): { path: string; hash?: string } {
  const index = rawPath.indexOf('#')
  if (index === -1) return { path: rawPath }
  const hash = rawPath.slice(index + 1).trim()
  return { path: rawPath.slice(0, index), hash: hash || undefined }
}

/**
 * 判断文件路径是否位于当前工作区目录内；若在内返回 POSIX 相对路径，否则返回 `null`。
 */
export function resolveWorkspaceRelativePath(filePath: string, workspaceCwd: string): string | null {
  const trimmedPath = filePath.trim()
  const trimmedCwd = workspaceCwd.trim()
  if (!trimmedPath || !trimmedCwd || /[\r\n\0]/.test(trimmedPath)) return null
  if (trimmedPath === '~' || trimmedPath.startsWith('~/') || trimmedPath.startsWith('~\\')) return null

  const normalizedInput = trimmedPath.replace(/\\/g, '/')
  const isAbsolute = normalizedInput.startsWith('/') || /^[a-zA-Z]:\//.test(normalizedInput)
  if (!isAbsolute) {
    const segments = normalizeSegments(normalizedInput.split('/'))
    if (!segments || segments.length === 0) return null
    return segments.join('/')
  }

  const cwdInfo = normalizeAbsolute(trimmedCwd)
  const targetInfo = normalizeAbsolute(normalizedInput)
  if (!cwdInfo || !targetInfo) return null
  if (cwdInfo.prefix !== targetInfo.prefix) return null
  if (targetInfo.segments.length <= cwdInfo.segments.length) return null

  for (let i = 0; i < cwdInfo.segments.length; i += 1) {
    const a = cwdInfo.segments[i]
    const b = targetInfo.segments[i]
    const equal = cwdInfo.caseInsensitiveDrive ? a.toLowerCase() === b.toLowerCase() : a === b
    if (!equal) return null
  }

  return targetInfo.segments.slice(cwdInfo.segments.length).join('/')
}
