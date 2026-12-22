/**
 * 统一代码语言识别与别名归一化（纯函数，无 React / Node 依赖）。
 * 供文件预览、CodeMirror 6、Diff 视图与 CodeBlock 共用。
 */

const languageAliases: Record<string, string> = {
  // 纯文本
  plaintext: 'text',
  plain: 'text',
  txt: 'text',
  text: 'text',
  none: 'text',

  // JavaScript / TypeScript / 前端框架
  js: 'javascript',
  cjs: 'javascript',
  mjs: 'javascript',
  es: 'javascript',
  es6: 'javascript',
  ecmascript: 'javascript',
  node: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  cts: 'typescript',
  mts: 'typescript',
  typescript: 'typescript',
  javascriptreact: 'jsx',
  jsx: 'jsx',
  typescriptreact: 'tsx',
  tsx: 'tsx',
  vue: 'vue',
  'vue-html': 'vue',
  svelte: 'svelte',
  astro: 'astro',

  // Python
  py: 'python',
  py2: 'python',
  py3: 'python',
  python2: 'python',
  python3: 'python',
  pyw: 'python',
  pyi: 'python',
  pyx: 'python',
  python: 'python',
  mojo: 'mojo',

  // Go / Rust / Systems
  golang: 'go',
  go: 'go',
  rs: 'rust',
  rust: 'rust',
  c: 'c',
  h: 'c',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  ino: 'cpp',
  'objective-c': 'objective-c',
  objc: 'objective-c',
  'obj-c': 'objective-c',
  objectivec: 'objective-c',
  m: 'objective-c',
  'objective-cpp': 'objective-cpp',
  objcpp: 'objective-cpp',
  'obj-c++': 'objective-cpp',
  mm: 'objective-cpp',
  zig: 'zig',
  nim: 'nim',
  asm: 'asm',
  assembly: 'asm',
  s: 'asm',
  wasm: 'wasm',
  wat: 'wasm',
  wast: 'wasm',
  glsl: 'glsl',
  hlsl: 'hlsl',
  wgsl: 'wgsl',
  shader: 'glsl',
  verilog: 'verilog',
  v: 'verilog',
  sv: 'system-verilog',
  systemverilog: 'system-verilog',
  'system-verilog': 'system-verilog',
  vhdl: 'vhdl',
  vhd: 'vhdl',

  // JVM / .NET / Mobile
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  kotlin: 'kotlin',
  scala: 'scala',
  sc: 'scala',
  sbt: 'scala',
  groovy: 'groovy',
  gradle: 'groovy',
  gvy: 'groovy',
  'c#': 'csharp',
  cs: 'csharp',
  csx: 'csharp',
  csharp: 'csharp',
  fs: 'fsharp',
  fsi: 'fsharp',
  fsx: 'fsharp',
  'f#': 'fsharp',
  fsharp: 'fsharp',
  vb: 'vb',
  vbnet: 'vb',
  swift: 'swift',
  dart: 'dart',

  // Ruby / PHP / Perl / Lua / 脚本语言
  rb: 'ruby',
  ruby: 'ruby',
  rake: 'ruby',
  gemspec: 'ruby',
  ru: 'ruby',
  erb: 'ruby',
  php: 'php',
  php3: 'php',
  php4: 'php',
  php5: 'php',
  phtml: 'php',
  pl: 'perl',
  pm: 'perl',
  t: 'perl',
  perl: 'perl',
  lua: 'lua',
  r: 'r',
  rmd: 'markdown',
  jl: 'julia',
  julia: 'julia',
  tcl: 'tcl',
  awk: 'awk',
  gawk: 'awk',
  vim: 'viml',
  viml: 'viml',
  vimscript: 'viml',
  vimrc: 'viml',
  coffee: 'coffeescript',
  coffeescript: 'coffeescript',
  cr: 'crystal',
  crystal: 'crystal',
  gd: 'gdscript',
  gdscript: 'gdscript',
  matlab: 'matlab',
  octave: 'matlab',

  // 函数式语言
  ex: 'elixir',
  exs: 'elixir',
  elixir: 'elixir',
  erl: 'erlang',
  hrl: 'erlang',
  erlang: 'erlang',
  hs: 'haskell',
  lhs: 'haskell',
  haskell: 'haskell',
  ml: 'ocaml',
  mli: 'ocaml',
  ocaml: 'ocaml',
  clj: 'clojure',
  cljs: 'clojure',
  cljc: 'clojure',
  edn: 'clojure',
  clojure: 'clojure',
  lisp: 'lisp',
  el: 'lisp',
  elisp: 'lisp',
  cl: 'lisp',
  scm: 'scheme',
  scheme: 'scheme',
  rkt: 'racket',
  racket: 'racket',
  elm: 'elm',
  gleam: 'gleam',
  pas: 'pascal',
  pascal: 'pascal',

  // Shell / Terminal
  sh: 'shellscript',
  bash: 'shellscript',
  shell: 'shellscript',
  shellscript: 'shellscript',
  zsh: 'shellscript',
  ksh: 'shellscript',
  dash: 'shellscript',
  ash: 'shellscript',
  csh: 'shellscript',
  tcsh: 'shellscript',
  envrc: 'shellscript',
  bashrc: 'shellscript',
  zshrc: 'shellscript',
  fish: 'fish',
  nu: 'nushell',
  nushell: 'nushell',
  ps: 'powershell',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  pwsh: 'powershell',
  powershell: 'powershell',
  bat: 'bat',
  batch: 'bat',
  cmd: 'bat',
  console: 'shellsession',
  shellsession: 'shellsession',
  terminal: 'shellsession',

  // HTML / CSS / 模板 / 文档
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  shtml: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  postcss: 'postcss',
  pcss: 'postcss',
  styl: 'stylus',
  stylus: 'stylus',
  md: 'markdown',
  markdown: 'markdown',
  mkd: 'markdown',
  mdown: 'markdown',
  mdx: 'mdx',
  rst: 'rst',
  rest: 'rst',
  adoc: 'asciidoc',
  asciidoc: 'asciidoc',
  tex: 'latex',
  latex: 'latex',
  sty: 'latex',
  cls: 'latex',
  bib: 'bibtex',
  bibtex: 'bibtex',
  typ: 'typst',
  typst: 'typst',
  jinja: 'jinja',
  jinja2: 'jinja',
  j2: 'jinja',
  hbs: 'handlebars',
  handlebars: 'handlebars',
  mustache: 'handlebars',
  jade: 'pug',
  pug: 'pug',
  twig: 'twig',
  liquid: 'liquid',
  mermaid: 'mermaid',
  mmd: 'mermaid',

  // JSON / YAML / XML / 配置与基础设施
  json: 'json',
  jsonc: 'jsonc',
  'json-with-comments': 'jsonc',
  tsconfig: 'jsonc',
  jsconfig: 'jsonc',
  json5: 'json5',
  jsonl: 'jsonl',
  ndjson: 'jsonl',
  'json-lines': 'jsonl',
  hjson: 'hjson',
  jsonnet: 'jsonnet',
  libsonnet: 'jsonnet',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  properties: 'ini',
  conf: 'ini',
  cfg: 'ini',
  cnf: 'ini',
  editorconfig: 'ini',
  gitconfig: 'ini',
  gitignore: 'ini',
  dockerignore: 'ini',
  npmignore: 'ini',
  env: 'dotenv',
  dotenv: 'dotenv',
  nginx: 'nginx',
  caddy: 'nginx',
  caddyfile: 'nginx',
  apache: 'apache',
  htaccess: 'apache',
  apacheconf: 'apache',
  xml: 'xml',
  svg: 'xml',
  plist: 'xml',
  xaml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  xslt: 'xml',
  csproj: 'xml',
  vbproj: 'xml',
  fsproj: 'xml',
  props: 'xml',
  targets: 'xml',
  rss: 'xml',
  atom: 'xml',
  hcl: 'hcl',
  terraform: 'terraform',
  tf: 'terraform',
  tfvars: 'terraform',
  bicep: 'bicep',
  nix: 'nix',
  cue: 'cue',
  kdl: 'kdl',
  ron: 'ron',
  reg: 'reg',
  make: 'make',
  makefile: 'make',
  mk: 'make',
  gnumake: 'make',
  cmake: 'cmake',
  just: 'just',
  justfile: 'just',
  docker: 'docker',
  dockerfile: 'docker',
  containerfile: 'docker',
  systemd: 'systemd',
  service: 'systemd',
  socket: 'systemd',
  timer: 'systemd',
  mount: 'systemd',
  target: 'systemd',
  'ssh-config': 'ssh-config',
  sshconfig: 'ssh-config',
  ssh_config: 'ssh-config',
  codeowners: 'codeowners',
  desktop: 'desktop',

  // 数据库 / Schema / API / Git / 其他
  sql: 'sql',
  mysql: 'sql',
  pgsql: 'sql',
  postgresql: 'sql',
  postgres: 'sql',
  sqlite: 'sql',
  sqlite3: 'sql',
  plsql: 'sql',
  tsql: 'sql',
  mssql: 'sql',
  sparql: 'sparql',
  rq: 'sparql',
  proto: 'proto',
  protobuf: 'proto',
  proto3: 'proto',
  graphql: 'graphql',
  gql: 'graphql',
  prisma: 'prisma',
  csv: 'csv',
  tsv: 'tsv',
  log: 'log',
  logs: 'log',
  http: 'http',
  hurl: 'hurl',
  diff: 'diff',
  patch: 'diff',
  udiff: 'diff',
  'git-commit': 'git-commit',
  gitcommit: 'git-commit',
  'git-rebase': 'git-rebase',
  gitrebase: 'git-rebase',
  sol: 'solidity',
  solidity: 'solidity',
  regex: 'regex',
  regexp: 'regex',
}

/** 规范化语言标识：去除 `:meta` 后缀、转小写并解析 150+ 常见别名；空值或未收录标识回退 `'text'`。 */
export function normalizeLanguage(lang?: string): string {
  if (!lang) return 'text'
  const raw = lang.trim().toLowerCase()
  if (!raw) return 'text'
  if (Object.hasOwn(languageAliases, raw)) return languageAliases[raw]!
  const colonIndex = raw.indexOf(':')
  if (colonIndex > 0) {
    const base = raw.slice(0, colonIndex).trim()
    if (Object.hasOwn(languageAliases, base)) return languageAliases[base]!
  }
  return 'text'
}

const exactFileNames: Record<string, string> = {
  dockerfile: 'docker',
  containerfile: 'docker',
  makefile: 'make',
  gnumakefile: 'make',
  'cmakelists.txt': 'cmake',
  justfile: 'just',
  '.justfile': 'just',
  jenkinsfile: 'groovy',
  vagrantfile: 'ruby',
  brewfile: 'ruby',
  gemfile: 'ruby',
  rakefile: 'ruby',
  podfile: 'ruby',
  fastfile: 'ruby',
  appfile: 'ruby',
  'cargo.lock': 'toml',
  'tsconfig.json': 'jsonc',
  'jsconfig.json': 'jsonc',
  '.eslintrc': 'jsonc',
  '.prettierrc': 'jsonc',
  '.babelrc': 'jsonc',
  '.gitignore': 'ini',
  '.dockerignore': 'ini',
  '.npmignore': 'ini',
  '.eslintignore': 'ini',
  '.prettierignore': 'ini',
  '.hgignore': 'ini',
  '.gitattributes': 'ini',
  '.editorconfig': 'ini',
  '.gitconfig': 'ini',
  '.npmrc': 'ini',
  '.yarnrc': 'ini',
  caddyfile: 'nginx',
  'nginx.conf': 'nginx',
  '.env': 'dotenv',
  '.bashrc': 'shellscript',
  '.zshrc': 'shellscript',
  '.profile': 'shellscript',
  '.bash_profile': 'shellscript',
  '.zprofile': 'shellscript',
  '.envrc': 'shellscript',
  '.htaccess': 'apache',
  codeowners: 'codeowners',
}

const shebangLanguages: Record<string, string> = {
  node: 'javascript',
  nodejs: 'javascript',
  bun: 'javascript',
  deno: 'javascript',
  tsx: 'typescript',
  'ts-node': 'typescript',
  python: 'python',
  python2: 'python',
  python3: 'python',
  pypy: 'python',
  pypy3: 'python',
  bash: 'shellscript',
  zsh: 'shellscript',
  sh: 'shellscript',
  dash: 'shellscript',
  ksh: 'shellscript',
  ash: 'shellscript',
  fish: 'fish',
  ruby: 'ruby',
  irb: 'ruby',
  perl: 'perl',
  pwsh: 'powershell',
  powershell: 'powershell',
  lua: 'lua',
  awk: 'awk',
  gawk: 'awk',
  php: 'php',
}

function detectLanguageFromShebang(firstLine?: string): string {
  if (!firstLine) return 'text'
  const line = firstLine.trim()
  if (!line.startsWith('#!')) return 'text'
  const tokens = line.slice(2).trim().split(/\s+/).filter(Boolean)
  if (!tokens.length) return 'text'
  const bin = tokens[0]!.split('/').pop()?.toLowerCase() ?? ''
  let target = bin
  if (bin === 'env') {
    let idx = 1
    while (idx < tokens.length && tokens[idx]!.startsWith('-')) {
      idx++
    }
    target = tokens[idx]?.split('/').pop()?.toLowerCase() ?? ''
  }
  if (!target) return 'text'
  if (Object.hasOwn(shebangLanguages, target)) return shebangLanguages[target]!
  // 支持 python3.12 / node20 等带版本后缀的解释器名
  const stripped = target.replace(/[\d.]+$/, '')
  if (stripped && Object.hasOwn(shebangLanguages, stripped)) return shebangLanguages[stripped]!
  return 'text'
}

/**
 * 从文件路径（以及可选的首行 Shebang）推断 Shiki 标准语言 ID。
 * 无法识别时回退 `'text'`。
 */
export function detectLanguageFromPath(filePath: string, firstLine?: string): string {
  if (!filePath) return detectLanguageFromShebang(firstLine)
  const normalizedPath = filePath.replace(/\\/g, '/')
  const lowerPath = normalizedPath.toLowerCase()
  const fileName = lowerPath.split('/').pop() ?? ''
  if (!fileName) return detectLanguageFromShebang(firstLine)

  // 特殊目录规则：.vscode/*.json / .devcontainer/*.json -> jsonc
  if (/(?:^|\/)\.(?:vscode|devcontainer)\/[^/]+\.json$/.test(lowerPath)) {
    return 'jsonc'
  }

  // 精确文件名
  if (Object.hasOwn(exactFileNames, fileName)) {
    return exactFileNames[fileName]!
  }

  // 前缀规则
  if (fileName.startsWith('dockerfile.') || fileName.startsWith('containerfile.')) return 'docker'
  if (fileName.startsWith('makefile.') || fileName.startsWith('gnumakefile.')) return 'make'
  if (fileName.startsWith('.env.')) return 'dotenv'

  // 多段后缀规则
  if (/^(?:tsconfig|jsconfig)\..+\.json$/.test(fileName)) return 'jsonc'
  if (fileName.endsWith('.d.ts') || fileName.endsWith('.d.mts') || fileName.endsWith('.d.cts')) return 'typescript'
  if (fileName.endsWith('.blade.php')) return 'php'

  // 单扩展名规则
  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex > 0 && dotIndex < fileName.length - 1) {
    const ext = fileName.slice(dotIndex + 1)
    const normalized = normalizeLanguage(ext)
    if (normalized !== 'text') return normalized
  }

  // 无后缀或未知后缀时尝试 Shebang
  return detectLanguageFromShebang(firstLine)
}
