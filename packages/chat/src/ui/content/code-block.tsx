import * as React from 'react'
import { ChevronRight, Maximize2 } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@pi-meme/ui/components/ui/collapsible'
import { Dialog, DialogContent, DialogTitle } from '@pi-meme/ui/components/ui/dialog'
import { FileIcon } from '@pi-meme/ui/components/file-icon'
import { cn } from '@pi-meme/ui/lib/utils'
import { normalizeCodeLanguage, useHighlighter } from '@pi-meme/ui/lib/use-highlighter'

const codeLanguages: Record<string, [label: string, extension: string]> = {
  text: ['TEXT', ''],
  plaintext: ['TEXT', ''],
  plain: ['TEXT', ''],
  txt: ['TEXT', ''],
  typescript: ['TypeScript', 'ts'],
  ts: ['TypeScript', 'ts'],
  javascript: ['JavaScript', 'js'],
  js: ['JavaScript', 'js'],
  tsx: ['TSX', 'tsx'],
  jsx: ['JSX', 'jsx'],
  python: ['Python', 'py'],
  py: ['Python', 'py'],
  html: ['HTML', 'html'],
  css: ['CSS', 'css'],
  json: ['JSON', 'json'],
  jsonc: ['JSONC', 'jsonc'],
  markdown: ['Markdown', 'md'],
  md: ['Markdown', 'md'],
  shellscript: ['Shell', 'sh'],
  bash: ['Bash', 'sh'],
  sh: ['Shell', 'sh'],
  yaml: ['YAML', 'yaml'],
  yml: ['YAML', 'yaml'],
  sql: ['SQL', 'sql'],
  rust: ['Rust', 'rs'],
  rs: ['Rust', 'rs'],
  go: ['Go', 'go'],
  java: ['Java', 'java'],
  c: ['C', 'c'],
  cpp: ['C++', 'cpp'],
  csharp: ['C#', 'cs'],
  cs: ['C#', 'cs'],
  vue: ['Vue', 'vue'],
  svelte: ['Svelte', 'svelte'],
  ruby: ['Ruby', 'rb'],
  rb: ['Ruby', 'rb'],
  php: ['PHP', 'php'],
  swift: ['Swift', 'swift'],
  kotlin: ['Kotlin', 'kt'],
  kt: ['Kotlin', 'kt'],
  toml: ['TOML', 'toml'],
  diff: ['Diff', 'diff'],
  docker: ['Dockerfile', 'dockerfile'],
  dockerfile: ['Dockerfile', 'dockerfile'],
}

export interface CodeBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  code: string
  language?: string
}

export function CodeBlock({ code, language = 'text', className, ...props }: CodeBlockProps) {
  const [open, setOpen] = React.useState(true)
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle')
  const [fullscreen, setFullscreen] = React.useState(false)
  const fullscreenTrigger = React.useRef<HTMLButtonElement>(null)
  const normalizedLanguage = normalizeCodeLanguage(language)
  const [languageLabel, extension] = Object.hasOwn(codeLanguages, normalizedLanguage)
    ? codeLanguages[normalizedLanguage]
    : [language, '']
  const highlighter = useHighlighter()
  const html = React.useMemo(() => {
    if (!highlighter) return ''
    try {
      return highlighter.codeToHtml(code, {
        lang: normalizeCodeLanguage(language),
        themes: { light: 'github-light-default', dark: 'github-dark-default' },
        defaultColor: 'light-dark()',
      })
    } catch {
      // 未标记或不支持的语言保留原文。
      return ''
    }
  }, [highlighter, code, language])

  React.useEffect(() => {
    if (copyState !== 'copied') return
    const timer = setTimeout(setCopyState, 2000, 'idle')
    return () => clearTimeout(timer)
  }, [copyState])

  const handleCopy = React.useCallback(async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }, [code])
  const copied = copyState === 'copied'

  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <div className={cn('pi-code-block relative my-4 min-w-0 max-w-full font-mono text-sm', className)} {...props}>
        <div className="pi-code-block-header flex min-h-8 items-center justify-between gap-4 pb-3 pl-4 select-none">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className="h-8 min-w-0 justify-start gap-2 rounded-sm px-0 py-1 font-sans text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground"
              aria-label={open ? '折叠代码块' : '展开代码块'}
            >
              {extension ? (
                <FileIcon path={`code.${extension}`} />
              ) : (
                <span aria-hidden="true" className="mx-1 size-1.5 shrink-0 rounded-full bg-muted-foreground/70" />
              )}
              <span className="truncate">{languageLabel}</span>
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  'size-3 transition-[rotate] duration-200 ease-out motion-reduce:transition-none',
                  open && 'rotate-90',
                )}
              />
            </Button>
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              ref={fullscreenTrigger}
              variant="ghost"
              size="xs"
              className="pi-fullscreen-trigger h-7 shrink-0 border-0 bg-transparent px-1 font-sans text-xs font-normal text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
              onClick={() => setFullscreen(true)}
              aria-label="全屏查看代码"
            >
              <Maximize2 aria-hidden="true" className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="h-7 shrink-0 border-0 bg-transparent px-1 font-sans text-xs font-normal text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
              onClick={handleCopy}
              aria-label={copied ? '已复制' : '复制代码'}
            >
              {copied ? '已复制' : '复制'}
            </Button>
          </div>
        </div>
        {!fullscreen && copyState === 'failed' && (
          <p role="alert" className="px-4 pb-2 font-sans text-xs text-destructive">
            复制代码失败，请重试
          </p>
        )}
        <div
          data-state={open ? 'open' : 'closed'}
          className="grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=closed]:grid-rows-[0fr] data-[state=closed]:opacity-0 data-[state=open]:grid-rows-[1fr] data-[state=open]:opacity-100"
        >
          <CollapsibleContent forceMount aria-hidden={!open} inert={!open} className="min-h-0 overflow-hidden">
            {html ? (
              <div
                className="pi-code-block-content overflow-auto px-4 pb-2 text-sm leading-[1.75] select-text"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <pre className="pi-code-block-content overflow-auto px-4 pb-2 text-sm leading-[1.75] text-foreground select-text font-mono">
                <code>{code}</code>
              </pre>
            )}
          </CollapsibleContent>
        </div>
        {fullscreen && (
          <Dialog open onOpenChange={setFullscreen}>
            <DialogContent
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                fullscreenTrigger.current?.focus({ preventScroll: true })
              }}
              className="flex h-[90dvh] max-h-none w-[calc(100vw-16px)] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl p-0"
              closeButtonProps={{
                'aria-label': '关闭全屏代码',
                className:
                  'right-3 top-2.5 inline-flex size-9 items-center justify-center rounded-xl text-muted-foreground opacity-100 active:bg-secondary active:text-foreground',
              }}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 pl-4 pr-14 py-2.5">
                <DialogTitle className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  {extension && <FileIcon path={`code.${extension}`} />}
                  <span className="truncate">{languageLabel}</span>
                </DialogTitle>
                <Button variant="outline" size="sm" className="h-8 rounded-full px-3 text-xs" onClick={handleCopy}>
                  {copied ? '已复制' : '复制代码'}
                </Button>
              </div>
              {copyState === 'failed' && (
                <p role="alert" className="px-4 py-2 font-sans text-xs text-destructive">
                  复制代码失败，请重试
                </p>
              )}
              <div className="min-h-0 flex-1 overflow-auto p-4 font-mono text-sm leading-[1.75] select-text">
                {html ? (
                  <div className="pi-code-block-content" dangerouslySetInnerHTML={{ __html: html }} />
                ) : (
                  <pre className="pi-code-block-content text-foreground font-mono">
                    <code>{code}</code>
                  </pre>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </Collapsible>
  )
}
