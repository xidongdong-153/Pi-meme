import { useEffect, useState } from 'react'
import { type HighlighterCore, type LanguageInput, createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'

let instance: HighlighterCore | null = null
let pending: Promise<HighlighterCore> | null = null
const pendingLanguages = new Map<string, Promise<boolean>>()
const failedLanguages = new Set<string>()

const lazyLanguageLoaders: Record<string, () => LanguageInput> = {
  // 框架与常用应用语言
  vue: () => import('shiki/langs/vue.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),

  // 常见配置、数据与基础设施语言
  ini: () => import('shiki/langs/ini.mjs'),
  dotenv: () => import('shiki/langs/dotenv.mjs'),
  nginx: () => import('shiki/langs/nginx.mjs'),
  apache: () => import('shiki/langs/apache.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  json5: () => import('shiki/langs/json5.mjs'),
  jsonl: () => import('shiki/langs/jsonl.mjs'),
  hjson: () => import('shiki/langs/hjson.mjs'),
  jsonnet: () => import('shiki/langs/jsonnet.mjs'),
  hcl: () => import('shiki/langs/hcl.mjs'),
  terraform: () => import('shiki/langs/terraform.mjs'),
  make: () => import('shiki/langs/make.mjs'),
  cmake: () => import('shiki/langs/cmake.mjs'),
  just: () => import('shiki/langs/just.mjs'),
  proto: () => import('shiki/langs/proto.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  prisma: () => import('shiki/langs/prisma.mjs'),
  systemd: () => import('shiki/langs/systemd.mjs'),
  'ssh-config': () => import('shiki/langs/ssh-config.mjs'),
  csv: () => import('shiki/langs/csv.mjs'),
  tsv: () => import('shiki/langs/tsv.mjs'),
  log: () => import('shiki/langs/log.mjs'),
  http: () => import('shiki/langs/http.mjs'),
  hurl: () => import('shiki/langs/hurl.mjs'),
  nix: () => import('shiki/langs/nix.mjs'),
  cue: () => import('shiki/langs/cue.mjs'),
  kdl: () => import('shiki/langs/kdl.mjs'),
  ron: () => import('shiki/langs/ron.mjs'),
  bicep: () => import('shiki/langs/bicep.mjs'),
  reg: () => import('shiki/langs/reg.mjs'),
  codeowners: () => import('shiki/langs/codeowners.mjs'),
  desktop: () => import('shiki/langs/desktop.mjs'),
  'git-commit': () => import('shiki/langs/git-commit.mjs'),
  'git-rebase': () => import('shiki/langs/git-rebase.mjs'),
  shellsession: () => import('shiki/langs/shellsession.mjs'),

  // 样式、模板与文档语言
  scss: () => import('shiki/langs/scss.mjs'),
  sass: () => import('shiki/langs/sass.mjs'),
  less: () => import('shiki/langs/less.mjs'),
  postcss: () => import('shiki/langs/postcss.mjs'),
  stylus: () => import('shiki/langs/stylus.mjs'),
  mdx: () => import('shiki/langs/mdx.mjs'),
  astro: () => import('shiki/langs/astro.mjs'),
  latex: () => import('shiki/langs/latex.mjs'),
  typst: () => import('shiki/langs/typst.mjs'),
  asciidoc: () => import('shiki/langs/asciidoc.mjs'),
  rst: () => import('shiki/langs/rst.mjs'),
  jinja: () => import('shiki/langs/jinja.mjs'),
  handlebars: () => import('shiki/langs/handlebars.mjs'),
  pug: () => import('shiki/langs/pug.mjs'),
  twig: () => import('shiki/langs/twig.mjs'),
  liquid: () => import('shiki/langs/liquid.mjs'),

  // 常见脚本与编程语言
  powershell: () => import('shiki/langs/powershell.mjs'),
  bat: () => import('shiki/langs/bat.mjs'),
  groovy: () => import('shiki/langs/groovy.mjs'),
  fish: () => import('shiki/langs/fish.mjs'),
  nushell: () => import('shiki/langs/nushell.mjs'),
  awk: () => import('shiki/langs/awk.mjs'),
  viml: () => import('shiki/langs/viml.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  perl: () => import('shiki/langs/perl.mjs'),
  r: () => import('shiki/langs/r.mjs'),
  dart: () => import('shiki/langs/dart.mjs'),
  elixir: () => import('shiki/langs/elixir.mjs'),
  erlang: () => import('shiki/langs/erlang.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
  haskell: () => import('shiki/langs/haskell.mjs'),
  ocaml: () => import('shiki/langs/ocaml.mjs'),
  clojure: () => import('shiki/langs/clojure.mjs'),
  julia: () => import('shiki/langs/julia.mjs'),
  fsharp: () => import('shiki/langs/fsharp.mjs'),
  'objective-c': () => import('shiki/langs/objective-c.mjs'),
  solidity: () => import('shiki/langs/solidity.mjs'),
  wasm: () => import('shiki/langs/wasm.mjs'),
}

export async function getHighlighter(): Promise<HighlighterCore> {
  if (instance) return instance
  if (!pending) {
    pending = createHighlighterCore({
      engine: createOnigurumaEngine(import('shiki/wasm')),
      themes: [import('shiki/themes/github-dark-default.mjs'), import('shiki/themes/github-light-default.mjs')],
      langs: [
        import('shiki/langs/javascript.mjs'),
        import('shiki/langs/typescript.mjs'),
        import('shiki/langs/tsx.mjs'),
        import('shiki/langs/jsx.mjs'),
        import('shiki/langs/python.mjs'),
        import('shiki/langs/go.mjs'),
        import('shiki/langs/rust.mjs'),
        import('shiki/langs/java.mjs'),
        import('shiki/langs/c.mjs'),
        import('shiki/langs/cpp.mjs'),
        import('shiki/langs/csharp.mjs'),
        import('shiki/langs/html.mjs'),
        import('shiki/langs/css.mjs'),
        import('shiki/langs/json.mjs'),
        import('shiki/langs/jsonc.mjs'),
        import('shiki/langs/markdown.mjs'),
        import('shiki/langs/yaml.mjs'),
        import('shiki/langs/toml.mjs'),
        import('shiki/langs/shellscript.mjs'),
        import('shiki/langs/sql.mjs'),
        import('shiki/langs/diff.mjs'),
        import('shiki/langs/docker.mjs'),
      ],
    })
      .then((h) => {
        instance = h
        return h
      })
      .catch((cause: unknown) => {
        pending = null
        throw cause
      })
  }
  return pending
}

const languageAliases: Record<string, string> = {
  // 纯文本
  plaintext: 'text',
  plain: 'text',
  txt: 'text',

  // Go / Python / YAML 与常见核心语言别名
  golang: 'go',
  yml: 'yaml',
  py: 'python',
  py3: 'python',
  python3: 'python',
  pyw: 'python',
  pyi: 'python',
  js: 'javascript',
  cjs: 'javascript',
  mjs: 'javascript',
  ts: 'typescript',
  cts: 'typescript',
  mts: 'typescript',
  md: 'markdown',
  rs: 'rust',
  h: 'c',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  rb: 'ruby',
  kt: 'kotlin',
  kts: 'kotlin',
  htm: 'html',
  xhtml: 'html',
  sh: 'shellscript',
  bash: 'shellscript',
  shell: 'shellscript',
  zsh: 'shellscript',
  ksh: 'shellscript',
  envrc: 'shellscript',
  bashrc: 'shellscript',
  zshrc: 'shellscript',
  console: 'shellsession',
  dockerfile: 'docker',
  containerfile: 'docker',
  patch: 'diff',
  mysql: 'sql',
  pgsql: 'sql',
  postgresql: 'sql',
  postgres: 'sql',
  sqlite: 'sql',
  plsql: 'sql',

  // 常见配置与基础设施语言别名
  properties: 'ini',
  conf: 'ini',
  cfg: 'ini',
  cnf: 'ini',
  editorconfig: 'ini',
  gitconfig: 'ini',
  env: 'dotenv',
  caddy: 'nginx',
  caddyfile: 'nginx',
  htaccess: 'apache',
  apacheconf: 'apache',
  svg: 'xml',
  plist: 'xml',
  xaml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  csproj: 'xml',
  vbproj: 'xml',
  ndjson: 'jsonl',
  'json-lines': 'jsonl',
  tf: 'terraform',
  tfvars: 'terraform',
  makefile: 'make',
  mk: 'make',
  justfile: 'just',
  protobuf: 'proto',
  gql: 'graphql',
  service: 'systemd',
  socket: 'systemd',
  timer: 'systemd',
  mount: 'systemd',
  sshconfig: 'ssh-config',
  ssh_config: 'ssh-config',

  // 样式、模板与文档别名
  styl: 'stylus',
  tex: 'latex',
  typ: 'typst',
  adoc: 'asciidoc',
  jinja2: 'jinja',
  j2: 'jinja',
  hbs: 'handlebars',
  jade: 'pug',

  // 脚本与编程语言别名
  ps: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  batch: 'bat',
  cmd: 'bat',
  gradle: 'groovy',
  nu: 'nushell',
  vim: 'viml',
  vimscript: 'viml',
  pl: 'perl',
  pm: 'perl',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hrl: 'erlang',
  hs: 'haskell',
  ml: 'ocaml',
  mli: 'ocaml',
  clj: 'clojure',
  cljs: 'clojure',
  cljc: 'clojure',
  jl: 'julia',
  fs: 'fsharp',
  fsi: 'fsharp',
  fsx: 'fsharp',
  objc: 'objective-c',
  m: 'objective-c',
  mm: 'objective-c',
  sol: 'solidity',
  wat: 'wasm',
}

export function normalizeCodeLanguage(language: string) {
  const name = language.trim().toLowerCase()
  if (!name) return ''
  if (Object.hasOwn(languageAliases, name)) return languageAliases[name]!
  const colonIndex = name.indexOf(':')
  if (colonIndex > 0) {
    const base = name.slice(0, colonIndex).trim()
    return Object.hasOwn(languageAliases, base) ? languageAliases[base]! : base
  }
  return name
}

const fileNameLanguages: Record<string, string> = {
  dockerfile: 'docker',
  containerfile: 'docker',
  makefile: 'make',
  gnumakefile: 'make',
  'cmakelists.txt': 'cmake',
  justfile: 'just',
  '.justfile': 'just',
  caddyfile: 'nginx',
  'nginx.conf': 'nginx',
  '.env': 'dotenv',
  '.editorconfig': 'ini',
  '.gitconfig': 'ini',
  '.npmrc': 'ini',
  '.yarnrc': 'ini',
  '.bashrc': 'shellscript',
  '.zshrc': 'shellscript',
  '.profile': 'shellscript',
  '.bash_profile': 'shellscript',
  '.zprofile': 'shellscript',
  '.envrc': 'shellscript',
  '.htaccess': 'apache',
  codeowners: 'codeowners',
  jenkinsfile: 'groovy',
  gemfile: 'ruby',
  rakefile: 'ruby',
  podfile: 'ruby',
  fastfile: 'ruby',
}

export function resolveCodeLanguageFromPath(path?: string): string {
  if (!path) return 'text'
  const fileName = path.split(/[\\/]/).pop()?.toLowerCase() ?? ''
  if (!fileName) return 'text'
  if (Object.hasOwn(fileNameLanguages, fileName)) return fileNameLanguages[fileName]!
  if (fileName.startsWith('dockerfile.') || fileName.startsWith('containerfile.')) return 'docker'
  if (fileName.startsWith('makefile.')) return 'make'
  if (fileName.startsWith('.env.')) return 'dotenv'
  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === fileName.length - 1) return 'text'
  return normalizeCodeLanguage(fileName.slice(dotIndex + 1)) || 'text'
}

export function isHighlighterLanguageLoaded(highlighter: HighlighterCore | null, language: string): boolean {
  if (!highlighter) return false
  const normalized = normalizeCodeLanguage(language)
  if (!normalized || normalized === 'text') return false
  return highlighter.getLoadedLanguages().includes(normalized)
}

export async function ensureHighlighterLanguage(language: string): Promise<boolean> {
  const normalized = normalizeCodeLanguage(language)
  if (!normalized || normalized === 'text') return false
  const highlighter = await getHighlighter()
  if (highlighter.getLoadedLanguages().includes(normalized)) return true
  if (failedLanguages.has(normalized) || !Object.hasOwn(lazyLanguageLoaders, normalized)) return false

  let loading = pendingLanguages.get(normalized)
  if (!loading) {
    const loader = lazyLanguageLoaders[normalized]!
    loading = highlighter
      .loadLanguage(loader())
      .then(() => true)
      .catch(() => {
        failedLanguages.add(normalized)
        return false
      })
      .finally(() => {
        pendingLanguages.delete(normalized)
      })
    pendingLanguages.set(normalized, loading)
  }
  return loading
}

export function useHighlighter(language?: string) {
  const [highlighter, setHighlighter] = useState<HighlighterCore | null>(instance)
  const [, setLanguageRevision] = useState(0)
  const normalizedLanguage = language ? normalizeCodeLanguage(language) : ''

  useEffect(() => {
    if (instance) {
      setHighlighter(instance)
      return
    }
    let current = true
    void getHighlighter()
      .then((value) => {
        if (current) setHighlighter(value)
      })
      .catch(() => {
        // 加载失败时继续显示代码原文。
      })
    return () => {
      current = false
    }
  }, [])

  useEffect(() => {
    if (!highlighter || !normalizedLanguage || normalizedLanguage === 'text') return
    if (highlighter.getLoadedLanguages().includes(normalizedLanguage)) return
    if (failedLanguages.has(normalizedLanguage) || !Object.hasOwn(lazyLanguageLoaders, normalizedLanguage)) return

    let current = true
    void ensureHighlighterLanguage(normalizedLanguage).then((loaded) => {
      if (current && loaded) setLanguageRevision((value) => value + 1)
    })
    return () => {
      current = false
    }
  }, [highlighter, normalizedLanguage])

  return highlighter
}
