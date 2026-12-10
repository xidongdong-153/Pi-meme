import { execFile } from 'node:child_process'
import path from 'node:path'

export type WindowsLinkType = 'file' | 'dir' | 'junction'

// fs.lstat() 在 Windows 上不区分目录符号链接和 junction；目标缺失时 stat() 也无从判断。
export async function windowsLinkTypes(files: string[]): Promise<WindowsLinkType[]> {
  if (!files.length) return []
  const shell = path.win32.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  )
  const command = `
$ErrorActionPreference = 'Stop'
$paths = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
foreach ($p in $paths) {
  $item = Get-Item -LiteralPath $p -Force
  if ($item.LinkType -eq 'Junction') { 'junction' }
  elseif ($item.LinkType -ne 'SymbolicLink') { throw 'Unsupported reparse point' }
  elseif ($item.Attributes -band [IO.FileAttributes]::Directory) { 'dir' }
  else { 'file' }
}`
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      shell,
      ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', command],
      {
        windowsHide: true,
        maxBuffer: Math.max(1024 * 1024, files.length * 16),
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
    child.stdin?.on('error', reject)
    child.stdin?.end(Buffer.from(JSON.stringify(files)).toString('base64'))
  })
  const types = output.trim().split(/\r?\n/)
  if (
    types.length !== files.length ||
    !types.every((type): type is WindowsLinkType => type === 'dir' || type === 'junction' || type === 'file')
  )
    throw new Error('无法确认 Windows 链接类型，未重建链接')
  return types
}
