import { useMemo, type CSSProperties } from 'react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { detectLanguageFromPath } from '@pi-meme/ui/lib/code-language'
import { getCrossAppearanceSurfaceVars } from '@pi-meme/ui/lib/syntax-themes'
import { useAppAppearance, useCodeTheme } from '@pi-meme/ui/lib/use-app-appearance'
import { isHighlighterLanguageLoaded, isHighlighterThemeLoaded, useHighlighter } from '@pi-meme/ui/lib/use-highlighter'
import { cn } from '@pi-meme/ui/lib/utils'

// @shikijs/vscode-textmate FontStyle 位掩码（保持零直接依赖 shiki 内部包）
const FONT_STYLE_ITALIC = 1
const FONT_STYLE_BOLD = 2
const FONT_STYLE_UNDERLINE = 4
const FONT_STYLE_STRIKETHROUGH = 8

type DiffToken = {
  content: string
  color?: string
  fontStyle?: number
}

function tokenStyleToCss(token: DiffToken): CSSProperties | undefined {
  const style: CSSProperties = {}
  if (token.color) style.color = token.color
  const fs = token.fontStyle ?? 0
  if (fs > 0) {
    if (fs & FONT_STYLE_ITALIC) style.fontStyle = 'italic'
    if (fs & FONT_STYLE_BOLD) style.fontWeight = 'bold'
    const decorations: string[] = []
    if (fs & FONT_STYLE_UNDERLINE) decorations.push('underline')
    if (fs & FONT_STYLE_STRIKETHROUGH) decorations.push('line-through')
    if (decorations.length > 0) style.textDecoration = decorations.join(' ')
  }
  return Object.keys(style).length > 0 ? style : undefined
}

type DiffRow = {
  kind: 'context' | 'removed' | 'added'
  diskLine?: number
  localLine?: number
  text: string
}

const MAX_LCS_CELLS = 400_000

/**
 * Compute a clean line-by-line diff between diskText (base) and localText (modified)
 * using prefix/suffix trimming + LCS DP, with a linear fallback for huge files.
 */
function computeLineDiff(diskText: string, localText: string): { rows: DiffRow[]; added: number; removed: number } {
  const diskLines = diskText.split('\n')
  const localLines = localText.split('\n')

  let prefix = 0
  while (prefix < diskLines.length && prefix < localLines.length && diskLines[prefix] === localLines[prefix]) {
    prefix += 1
  }

  let suffix = 0
  while (
    suffix < diskLines.length - prefix &&
    suffix < localLines.length - prefix &&
    diskLines[diskLines.length - 1 - suffix] === localLines[localLines.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const rows: DiffRow[] = []
  let added = 0
  let removed = 0

  for (let i = 0; i < prefix; i += 1) {
    rows.push({ kind: 'context', diskLine: i + 1, localLine: i + 1, text: diskLines[i] })
  }

  const a = diskLines.slice(prefix, diskLines.length - suffix)
  const b = localLines.slice(prefix, localLines.length - suffix)
  const m = a.length
  const n = b.length

  if (m === 0 && n > 0) {
    for (let j = 0; j < n; j += 1) {
      rows.push({ kind: 'added', localLine: prefix + j + 1, text: b[j] })
      added += 1
    }
  } else if (n === 0 && m > 0) {
    for (let i = 0; i < m; i += 1) {
      rows.push({ kind: 'removed', diskLine: prefix + i + 1, text: a[i] })
      removed += 1
    }
  } else if (m * n <= MAX_LCS_CELLS) {
    const dp = new Uint32Array((m + 1) * (n + 1))
    const cols = n + 1
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (a[i] === b[j]) {
          dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1
        } else {
          const down = dp[(i + 1) * cols + j]
          const right = dp[i * cols + (j + 1)]
          dp[i * cols + j] = down >= right ? down : right
        }
      }
    }

    let i = 0
    let j = 0
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        rows.push({ kind: 'context', diskLine: prefix + i + 1, localLine: prefix + j + 1, text: a[i] })
        i += 1
        j += 1
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
        rows.push({ kind: 'removed', diskLine: prefix + i + 1, text: a[i] })
        removed += 1
        i += 1
      } else {
        rows.push({ kind: 'added', localLine: prefix + j + 1, text: b[j] })
        added += 1
        j += 1
      }
    }
    while (i < m) {
      rows.push({ kind: 'removed', diskLine: prefix + i + 1, text: a[i] })
      removed += 1
      i += 1
    }
    while (j < n) {
      rows.push({ kind: 'added', localLine: prefix + j + 1, text: b[j] })
      added += 1
      j += 1
    }
  } else {
    // Fallback for very large changed regions: show removed block then added block.
    for (let i = 0; i < m; i += 1) {
      rows.push({ kind: 'removed', diskLine: prefix + i + 1, text: a[i] })
      removed += 1
    }
    for (let j = 0; j < n; j += 1) {
      rows.push({ kind: 'added', localLine: prefix + j + 1, text: b[j] })
      added += 1
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const diskIdx = diskLines.length - suffix + s
    const localIdx = localLines.length - suffix + s
    rows.push({ kind: 'context', diskLine: diskIdx + 1, localLine: localIdx + 1, text: diskLines[diskIdx] })
  }

  return { rows, added, removed }
}

export type FileConflictDiffDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  path: string
  diskContent: string
  localContent: string
  onAcceptDisk: () => void
  onKeepLocal: () => void
}

export function FileConflictDiffDialog({
  open,
  onOpenChange,
  path,
  diskContent,
  localContent,
  onAcceptDisk,
  onKeepLocal,
}: FileConflictDiffDialogProps) {
  const appAppearance = useAppAppearance()
  const codeTheme = useCodeTheme()
  const crossSurfaceVars = useMemo(
    () => getCrossAppearanceSurfaceVars(codeTheme, appAppearance) as CSSProperties | undefined,
    [codeTheme, appAppearance],
  )
  const language = useMemo(() => {
    const firstLine = (localContent || diskContent).split('\n', 1)[0] ?? ''
    return detectLanguageFromPath(path, firstLine)
  }, [path, localContent, diskContent])
  const highlighter = useHighlighter(open ? language : undefined, open ? codeTheme : undefined)
  const languageLoaded = isHighlighterLanguageLoaded(highlighter, language)
  const themeLoaded = isHighlighterThemeLoaded(highlighter, codeTheme)

  const diff = useMemo(
    () => (open ? computeLineDiff(diskContent, localContent) : { rows: [], added: 0, removed: 0 }),
    [open, diskContent, localContent],
  )

  const highlightedLines = useMemo<{ disk: DiffToken[][]; local: DiffToken[][] } | null>(() => {
    if (!open || !highlighter || !languageLoaded || !themeLoaded || language === 'text') return null
    try {
      const disk = highlighter.codeToTokensBase(diskContent, {
        lang: language,
        theme: codeTheme,
        tokenizeMaxLineLength: 4000,
        tokenizeTimeLimit: 500,
      })
      const local = highlighter.codeToTokensBase(localContent, {
        lang: language,
        theme: codeTheme,
        tokenizeMaxLineLength: 4000,
        tokenizeTimeLimit: 500,
      })
      return { disk, local }
    } catch {
      return null
    }
  }, [open, highlighter, languageLoaded, themeLoaded, language, codeTheme, diskContent, localContent])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[82vh] max-w-4xl flex-col gap-3">
        <div>
          <DialogTitle>外部修改差异对比</DialogTitle>
          <DialogDescription className="mt-1 flex flex-wrap items-center gap-2">
            <span className="font-mono text-chrome-sm text-foreground [overflow-wrap:anywhere]">{path}</span>
            <span className="text-chrome-sm tabular-nums text-muted-foreground">
              （<span className="text-destructive">-{diff.removed} 磁盘</span> /{' '}
              <span className="text-[var(--color-success)]">+{diff.added} 本地</span>）
            </span>
          </DialogDescription>
        </div>

        <div
          className="min-h-0 flex-1 overflow-auto rounded-md border border-border bg-background font-mono text-chrome-sm"
          style={crossSurfaceVars}
        >
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-10 border-b border-border bg-card text-chrome-xs text-muted-foreground">
              <tr>
                <th className="w-10 border-r border-border/60 px-2 py-1 text-right font-normal">磁盘</th>
                <th className="w-10 border-r border-border/60 px-2 py-1 text-right font-normal">本地</th>
                <th className="w-5 px-1 py-1 text-center font-normal" />
                <th className="px-2 py-1 text-left font-normal">内容（- 为磁盘最新版本，+ 为本地未保存草稿）</th>
              </tr>
            </thead>
            <tbody>
              {diff.rows.map((row, index) => {
                const lineTokens = highlightedLines
                  ? row.kind === 'removed'
                    ? row.diskLine
                      ? highlightedLines.disk[row.diskLine - 1]
                      : undefined
                    : row.localLine
                      ? highlightedLines.local[row.localLine - 1]
                      : undefined
                  : undefined
                return (
                  <tr
                    key={index}
                    className={cn(
                      row.kind === 'removed' && 'bg-destructive/10',
                      row.kind === 'added' && 'bg-[var(--color-success)]/12',
                      !lineTokens && row.kind === 'removed' && 'text-destructive',
                      !lineTokens && row.kind === 'added' && 'text-[var(--color-success)]',
                    )}
                  >
                    <td className="select-none border-r border-border/40 px-2 py-0.5 text-right text-chrome-xs tabular-nums text-muted-foreground">
                      {row.diskLine ?? ''}
                    </td>
                    <td className="select-none border-r border-border/40 px-2 py-0.5 text-right text-chrome-xs tabular-nums text-muted-foreground">
                      {row.localLine ?? ''}
                    </td>
                    <td
                      className={cn(
                        'select-none px-1 py-0.5 text-center font-semibold',
                        row.kind === 'removed' && 'text-destructive',
                        row.kind === 'added' && 'text-[var(--color-success)]',
                      )}
                    >
                      {row.kind === 'removed' ? '-' : row.kind === 'added' ? '+' : ' '}
                    </td>
                    <td className="whitespace-pre-wrap break-all px-2 py-0.5">
                      {lineTokens && lineTokens.length > 0
                        ? lineTokens.map((token, tokenIdx) => (
                            <span key={tokenIdx} style={tokenStyleToCss(token)}>
                              {token.content}
                            </span>
                          ))
                        : row.text || ' '}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              onAcceptDisk()
              onOpenChange(false)
            }}
          >
            采用磁盘版本（丢弃本地）
          </Button>
          <Button
            onClick={() => {
              onKeepLocal()
              onOpenChange(false)
            }}
          >
            保留本地修改
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
