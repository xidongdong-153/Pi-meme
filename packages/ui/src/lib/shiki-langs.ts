import type { LanguageInput } from 'shiki/core'
import { normalizeLanguage } from './code-language'

/**
 * 全按需懒加载 Shiki 语言 loader 表（128 门语言）。
 * 不在初始化时预加载任何语言，避免冷启动拉取大体积语法 chunk。
 */
export const shikiLanguageLoaders: Record<string, () => LanguageInput> = {
  // 核心常用语言（已从初始化预加载迁入全按需懒加载）
  javascript: () => import('shiki/langs/javascript.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsonc: () => import('shiki/langs/jsonc.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),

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
  bibtex: () => import('shiki/langs/bibtex.mjs'),
  typst: () => import('shiki/langs/typst.mjs'),
  asciidoc: () => import('shiki/langs/asciidoc.mjs'),
  rst: () => import('shiki/langs/rst.mjs'),
  jinja: () => import('shiki/langs/jinja.mjs'),
  handlebars: () => import('shiki/langs/handlebars.mjs'),
  pug: () => import('shiki/langs/pug.mjs'),
  twig: () => import('shiki/langs/twig.mjs'),
  liquid: () => import('shiki/langs/liquid.mjs'),
  mermaid: () => import('shiki/langs/mermaid.mjs'),

  // 常见脚本、编程语言与硬件/着色器语言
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
  'objective-cpp': () => import('shiki/langs/objective-cpp.mjs'),
  solidity: () => import('shiki/langs/solidity.mjs'),
  wasm: () => import('shiki/langs/wasm.mjs'),
  asm: () => import('shiki/langs/asm.mjs'),
  coffeescript: () => import('shiki/langs/coffeescript.mjs'),
  crystal: () => import('shiki/langs/crystal.mjs'),
  elm: () => import('shiki/langs/elm.mjs'),
  gdscript: () => import('shiki/langs/gdscript.mjs'),
  glsl: () => import('shiki/langs/glsl.mjs'),
  gleam: () => import('shiki/langs/gleam.mjs'),
  hlsl: () => import('shiki/langs/hlsl.mjs'),
  lisp: () => import('shiki/langs/lisp.mjs'),
  matlab: () => import('shiki/langs/matlab.mjs'),
  mojo: () => import('shiki/langs/mojo.mjs'),
  nim: () => import('shiki/langs/nim.mjs'),
  pascal: () => import('shiki/langs/pascal.mjs'),
  racket: () => import('shiki/langs/racket.mjs'),
  regex: () => import('shiki/langs/regex.mjs'),
  scheme: () => import('shiki/langs/scheme.mjs'),
  sparql: () => import('shiki/langs/sparql.mjs'),
  'system-verilog': () => import('shiki/langs/system-verilog.mjs'),
  tcl: () => import('shiki/langs/tcl.mjs'),
  vb: () => import('shiki/langs/vb.mjs'),
  verilog: () => import('shiki/langs/verilog.mjs'),
  vhdl: () => import('shiki/langs/vhdl.mjs'),
  wgsl: () => import('shiki/langs/wgsl.mjs'),
}

/** 判断规范化后的语言标识是否在 Shiki 懒加载表中。 */
export function hasShikiLanguage(lang?: string): boolean {
  if (!lang) return false
  const normalized = normalizeLanguage(lang)
  return normalized !== 'text' && Object.hasOwn(shikiLanguageLoaders, normalized)
}

/** 将任意语言标识解析为可交给 Shiki 加载的规范语言 ID，未知则回退 `'text'`。 */
export function resolveShikiLanguage(lang?: string): string {
  if (!lang) return 'text'
  const normalized = normalizeLanguage(lang)
  return normalized !== 'text' && Object.hasOwn(shikiLanguageLoaders, normalized) ? normalized : 'text'
}
