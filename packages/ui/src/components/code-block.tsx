import * as React from 'react'
import { Check, ChevronRight, Copy, Maximize2 } from 'lucide-react'
import { Button } from './ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { FileIcon } from './file-icon'
import { cn } from '../lib/utils'
import { getCrossAppearanceSurfaceVars } from '../lib/syntax-themes'
import { useAppAppearance, useCodeTheme } from '../lib/use-app-appearance'
import {
  isHighlighterLanguageLoaded,
  isHighlighterThemeLoaded,
  normalizeCodeLanguage,
  useHighlighter,
} from '../lib/use-highlighter'

const codeLanguages: Record<string, [label: string, extension: string]> = {
  text: ['TEXT', ''],
  plaintext: ['TEXT', ''],
  plain: ['TEXT', ''],
  txt: ['TEXT', ''],
  typescript: ['TypeScript', 'ts'],
  ts: ['TypeScript', 'ts'],
  cts: ['TypeScript', 'ts'],
  mts: ['TypeScript', 'ts'],
  javascript: ['JavaScript', 'js'],
  js: ['JavaScript', 'js'],
  cjs: ['JavaScript', 'js'],
  mjs: ['JavaScript', 'js'],
  tsx: ['TSX', 'tsx'],
  jsx: ['JSX', 'jsx'],
  python: ['Python', 'py'],
  py: ['Python', 'py'],
  py3: ['Python', 'py'],
  python3: ['Python', 'py'],
  pyw: ['Python', 'py'],
  pyi: ['Python', 'py'],
  html: ['HTML', 'html'],
  htm: ['HTML', 'html'],
  xhtml: ['HTML', 'html'],
  css: ['CSS', 'css'],
  scss: ['SCSS', 'scss'],
  sass: ['Sass', 'sass'],
  less: ['Less', 'less'],
  postcss: ['PostCSS', 'css'],
  stylus: ['Stylus', 'css'],
  styl: ['Stylus', 'css'],
  json: ['JSON', 'json'],
  jsonc: ['JSONC', 'jsonc'],
  json5: ['JSON5', 'json5'],
  jsonl: ['JSONL', 'jsonl'],
  ndjson: ['NDJSON', 'jsonl'],
  hjson: ['Hjson', 'hjson'],
  jsonnet: ['Jsonnet', 'json'],
  markdown: ['Markdown', 'md'],
  md: ['Markdown', 'md'],
  mdx: ['MDX', 'mdx'],
  shellscript: ['Shell', 'sh'],
  shell: ['Shell', 'sh'],
  bash: ['Bash', 'bash'],
  sh: ['Shell', 'sh'],
  zsh: ['Zsh', 'zsh'],
  fish: ['Fish', 'fish'],
  nushell: ['Nushell', 'sh'],
  nu: ['Nushell', 'sh'],
  shellsession: ['Console', 'sh'],
  console: ['Console', 'sh'],
  yaml: ['YAML', 'yaml'],
  yml: ['YAML', 'yaml'],
  toml: ['TOML', 'toml'],
  ini: ['INI', 'ini'],
  properties: ['Properties', 'properties'],
  conf: ['Config', 'conf'],
  cfg: ['Config', 'cfg'],
  cnf: ['Config', 'conf'],
  editorconfig: ['EditorConfig', 'ini'],
  gitconfig: ['Git Config', 'ini'],
  dotenv: ['.env', 'env'],
  env: ['.env', 'env'],
  nginx: ['Nginx', 'nginx'],
  caddy: ['Caddyfile', 'conf'],
  caddyfile: ['Caddyfile', 'conf'],
  apache: ['Apache', 'conf'],
  htaccess: ['Apache', 'conf'],
  apacheconf: ['Apache', 'conf'],
  xml: ['XML', 'xml'],
  svg: ['SVG', 'svg'],
  plist: ['Plist', 'xml'],
  xaml: ['XAML', 'xml'],
  xsd: ['XSD', 'xml'],
  xsl: ['XSL', 'xml'],
  hcl: ['HCL', 'tf'],
  terraform: ['Terraform', 'tf'],
  tf: ['Terraform', 'tf'],
  tfvars: ['Terraform', 'tf'],
  make: ['Makefile', 'mk'],
  makefile: ['Makefile', 'mk'],
  mk: ['Makefile', 'mk'],
  cmake: ['CMake', 'cmake'],
  just: ['Justfile', 'just'],
  justfile: ['Justfile', 'just'],
  proto: ['Protobuf', 'proto'],
  protobuf: ['Protobuf', 'proto'],
  graphql: ['GraphQL', 'graphql'],
  gql: ['GraphQL', 'gql'],
  prisma: ['Prisma', 'prisma'],
  systemd: ['Systemd', 'ini'],
  service: ['Systemd', 'ini'],
  'ssh-config': ['SSH Config', 'conf'],
  sshconfig: ['SSH Config', 'conf'],
  csv: ['CSV', 'csv'],
  tsv: ['TSV', 'tsv'],
  log: ['Log', 'log'],
  http: ['HTTP', 'http'],
  hurl: ['Hurl', 'http'],
  nix: ['Nix', 'nix'],
  cue: ['CUE', 'cue'],
  kdl: ['KDL', 'kdl'],
  ron: ['RON', 'ron'],
  bicep: ['Bicep', 'bicep'],
  reg: ['Registry', 'ini'],
  codeowners: ['CODEOWNERS', 'txt'],
  desktop: ['Desktop Entry', 'ini'],
  'git-commit': ['Git Commit', 'patch'],
  'git-rebase': ['Git Rebase', 'patch'],
  sql: ['SQL', 'sql'],
  mysql: ['MySQL', 'sql'],
  pgsql: ['PostgreSQL', 'sql'],
  postgresql: ['PostgreSQL', 'sql'],
  postgres: ['PostgreSQL', 'sql'],
  sqlite: ['SQLite', 'sql'],
  plsql: ['PL/SQL', 'sql'],
  rust: ['Rust', 'rs'],
  rs: ['Rust', 'rs'],
  go: ['Go', 'go'],
  golang: ['Go', 'go'],
  java: ['Java', 'java'],
  c: ['C', 'c'],
  h: ['C', 'c'],
  cpp: ['C++', 'cpp'],
  'c++': ['C++', 'cpp'],
  cc: ['C++', 'cpp'],
  cxx: ['C++', 'cpp'],
  hpp: ['C++', 'cpp'],
  csharp: ['C#', 'cs'],
  'c#': ['C#', 'cs'],
  cs: ['C#', 'cs'],
  vue: ['Vue', 'vue'],
  svelte: ['Svelte', 'svelte'],
  astro: ['Astro', 'astro'],
  ruby: ['Ruby', 'rb'],
  rb: ['Ruby', 'rb'],
  php: ['PHP', 'php'],
  swift: ['Swift', 'swift'],
  kotlin: ['Kotlin', 'kt'],
  kt: ['Kotlin', 'kt'],
  kts: ['Kotlin', 'kt'],
  powershell: ['PowerShell', 'ps1'],
  ps: ['PowerShell', 'ps1'],
  ps1: ['PowerShell', 'ps1'],
  pwsh: ['PowerShell', 'ps1'],
  bat: ['Batch', 'bat'],
  batch: ['Batch', 'bat'],
  cmd: ['CMD', 'cmd'],
  groovy: ['Groovy', 'groovy'],
  gradle: ['Gradle', 'gradle'],
  awk: ['AWK', 'sh'],
  viml: ['Vimscript', 'vim'],
  vim: ['Vimscript', 'vim'],
  vimscript: ['Vimscript', 'vim'],
  lua: ['Lua', 'lua'],
  perl: ['Perl', 'pl'],
  pl: ['Perl', 'pl'],
  r: ['R', 'r'],
  dart: ['Dart', 'dart'],
  elixir: ['Elixir', 'ex'],
  ex: ['Elixir', 'ex'],
  erlang: ['Erlang', 'ex'],
  scala: ['Scala', 'scala'],
  zig: ['Zig', 'zig'],
  haskell: ['Haskell', 'hs'],
  ocaml: ['OCaml', 'ml'],
  clojure: ['Clojure', 'clj'],
  julia: ['Julia', 'jl'],
  fsharp: ['F#', 'fs'],
  'objective-c': ['Objective-C', 'm'],
  objc: ['Objective-C', 'm'],
  solidity: ['Solidity', 'sol'],
  sol: ['Solidity', 'sol'],
  wasm: ['WebAssembly', 'wasm'],
  wat: ['WebAssembly', 'wasm'],
  latex: ['LaTeX', 'tex'],
  tex: ['LaTeX', 'tex'],
  typst: ['Typst', 'typ'],
  typ: ['Typst', 'typ'],
  asciidoc: ['AsciiDoc', 'adoc'],
  adoc: ['AsciiDoc', 'adoc'],
  rst: ['reStructuredText', 'rst'],
  jinja: ['Jinja', 'jinja'],
  jinja2: ['Jinja', 'jinja'],
  handlebars: ['Handlebars', 'hbs'],
  hbs: ['Handlebars', 'hbs'],
  pug: ['Pug', 'html'],
  twig: ['Twig', 'html'],
  liquid: ['Liquid', 'html'],
  diff: ['Diff', 'patch'],
  patch: ['Patch', 'patch'],
  docker: ['Dockerfile', 'dockerfile'],
  dockerfile: ['Dockerfile', 'dockerfile'],
  containerfile: ['Containerfile', 'dockerfile'],
}

function resolveCodeLanguageMeta(language: string, normalizedLanguage: string): [label: string, extension: string] {
  const raw = language.trim().toLowerCase()
  const base = raw.includes(':') ? raw.slice(0, raw.indexOf(':')).trim() : raw
  if (Object.hasOwn(codeLanguages, raw)) return codeLanguages[raw]!
  if (Object.hasOwn(codeLanguages, base)) return codeLanguages[base]!
  if (Object.hasOwn(codeLanguages, normalizedLanguage)) return codeLanguages[normalizedLanguage]!
  return [language, '']
}

export interface CodeBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  code: string
  language?: string
}

export function CodeBlock({ code, language = 'text', className, style, ...props }: CodeBlockProps) {
  const [open, setOpen] = React.useState(true)
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle')
  const [fullscreen, setFullscreen] = React.useState(false)
  const fullscreenTrigger = React.useRef<HTMLButtonElement>(null)
  const appAppearance = useAppAppearance()
  const codeTheme = useCodeTheme()
  const crossSurfaceVars = React.useMemo(
    () => getCrossAppearanceSurfaceVars(codeTheme, appAppearance) as React.CSSProperties | undefined,
    [codeTheme, appAppearance],
  )
  const normalizedLanguage = normalizeCodeLanguage(language)
  const [languageLabel, extension] = resolveCodeLanguageMeta(language, normalizedLanguage)
  const highlighter = useHighlighter(normalizedLanguage, codeTheme)
  const languageLoaded = isHighlighterLanguageLoaded(highlighter, normalizedLanguage)
  const themeLoaded = isHighlighterThemeLoaded(highlighter, codeTheme)
  const html = React.useMemo(() => {
    if (!highlighter || !languageLoaded || !themeLoaded) return ''
    try {
      return highlighter.codeToHtml(code, {
        lang: normalizedLanguage,
        theme: codeTheme,
      })
    } catch {
      // 未标记或不支持的语言保留原文。
      return ''
    }
  }, [highlighter, languageLoaded, themeLoaded, code, normalizedLanguage, codeTheme])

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
      <div
        className={cn(
          'pi-code-block relative my-3 min-w-0 max-w-full overflow-hidden rounded-[10px] border border-border/70 bg-card/60 font-mono text-sm',
          className,
        )}
        style={crossSurfaceVars ? { ...crossSurfaceVars, ...style } : style}
        {...props}
      >
        <div
          className={cn(
            'pi-code-block-header flex min-h-7 items-center justify-between gap-3 border-b px-3 py-1 text-xs select-none transition-colors',
            open ? 'border-border/50' : 'border-transparent',
          )}
        >
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className="h-6 min-w-0 justify-start gap-1.5 rounded-md px-0.5 py-0 font-sans text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground [&_svg]:size-3.5"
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
                  '!size-3 transition-[rotate] duration-200 ease-out motion-reduce:transition-none',
                  open && 'rotate-90',
                )}
              />
            </Button>
          </CollapsibleTrigger>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              ref={fullscreenTrigger}
              variant="ghost"
              size="xs"
              className="pi-fullscreen-trigger size-6 shrink-0 rounded-md border-0 bg-transparent p-0 text-muted-foreground shadow-none hover:bg-secondary/70 hover:text-foreground [&_svg]:size-3.5"
              onClick={() => setFullscreen(true)}
              aria-label="全屏查看代码"
              title="全屏查看代码"
            >
              <Maximize2 aria-hidden="true" className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="size-6 shrink-0 rounded-md border-0 bg-transparent p-0 text-muted-foreground shadow-none hover:bg-secondary/70 hover:text-foreground [&_svg]:size-3.5"
              onClick={handleCopy}
              aria-label={copied ? '已复制' : '复制代码'}
              title={copied ? '已复制' : '复制代码'}
            >
              {copied ? (
                <Check aria-hidden="true" className="size-3.5 text-foreground" />
              ) : (
                <Copy aria-hidden="true" className="size-3.5" />
              )}
            </Button>
          </div>
        </div>
        {!fullscreen && copyState === 'failed' && (
          <p role="alert" className="px-3.5 py-1.5 font-sans text-xs text-destructive">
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
                className="pi-code-block-content overflow-auto px-3.5 py-2.5 text-sm leading-[1.52] select-text"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <pre className="pi-code-block-content overflow-auto px-3.5 py-2.5 font-mono text-sm leading-[1.52] text-foreground select-text">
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
              <div
                className="min-h-0 flex-1 overflow-auto p-4 font-mono text-sm leading-[1.75] select-text"
                style={crossSurfaceVars}
              >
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
