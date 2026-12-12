import fs from 'node:fs'
import { isBuiltin } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const root = path.resolve(import.meta.dirname, '..')
const areas = ['apps', 'packages', 'plugins']
const foundations = new Set([
  'packages/pi-runtime',
  'packages/pi-adapter',
  'packages/plugin-runtime',
  'packages/plugin-sdk',
  'packages/plugin-devkit',
  'packages/client',
  'packages/ui',
  'packages/assets',
  'packages/windows-native',
])

function layer(directory) {
  if (directory.startsWith('apps/')) return 'app'
  if (directory.startsWith('plugins/')) return 'plugin'
  if (directory === 'packages/contracts') return 'contracts'
  if (directory === 'packages/host' || directory === 'packages/app-ui') return 'composition'
  return foundations.has(directory) ? 'foundation' : 'business'
}

function readManifests() {
  const manifests = new Map()
  for (const area of areas) {
    const folder = path.join(root, area)
    if (!fs.existsSync(folder)) continue
    for (const name of fs.readdirSync(folder)) {
      const directory = `${area}/${name}`
      const file = path.join(root, directory, 'package.json')
      if (!fs.existsSync(file)) continue
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
      manifests.set(directory, {
        name: manifest.name,
        directory,
        layer: layer(directory),
        deps: { ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.devDependencies },
      })
    }
  }
  return manifests
}

function moduleLiteral(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal
  if (ts.isExternalModuleReference(node)) return node.expression
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
  )
    return node.arguments[0]
}

const relative = (file) => path.relative(root, file).split(path.sep).join('/')
const locate = (file) => file.match(/^(?:apps|packages|plugins)\/[^/]+/)?.[0]
const browserGuidance = '请改用浏览器 API，或通过 @pi-meme/contracts 声明接口，由 Host 或 PlatformAdapter 提供能力。'
const sharedGuidance = '请将共享类型放入 @pi-meme/contracts，通过 Host 服务或 app-ui 的 Props 装配。'

export function createPackageBoundaryChecker() {
  const manifests = readManifests()
  const byName = new Map([...manifests.values()].map((manifest) => [manifest.name, manifest]))
  return (full, text) => {
    const file = relative(full)
    const owner = locate(file)
    const manifest = manifests.get(owner)
    const browser =
      /\/src\/(?:ui|renderer)\//.test(file) || /^(?:apps\/web|packages\/(?:client|app-ui|ui))\/src\//.test(file)
    const buildConfiguration = /\.config\.(?:ts|mts)$/.test(file)
    const source = ts.createSourceFile(full, text, ts.ScriptTarget.Latest)
    const failures = []
    function check(literal) {
      const value = literal.text
      const fail = (message) => {
        const { line, character } = source.getLineAndCharacterOfPosition(literal.getStart(source))
        failures.push({ line: line + 1, column: character, message: `${value} — ${message}` })
      }
      const electron = value === 'electron' || value.startsWith('electron/')
      if (value.startsWith('node:') || isBuiltin(value) || electron) {
        if (browser) fail(`浏览器代码不得导入 Node.js 或 Electron。${browserGuidance}`)
        else if (electron && owner !== 'apps/desktop' && !file.includes('/tests/'))
          fail('Electron 仅用于桌面平台层。请通过 contracts 的 PlatformAdapter 暴露本机操作。')
        return
      }
      if (value.startsWith('.')) {
        const target = relative(path.resolve(path.dirname(full), value))
        const fixture = file.includes('/tests/') && target.startsWith('tests/fixtures/')
        if (owner !== locate(target) && !fixture && !buildConfiguration)
          fail('相对导入穿透到包外。请使用目标包的公开子路径并声明依赖。')
        if (browser && /\/src\/(?:server|agent|main)(?:\/|$)/.test(target))
          fail(`浏览器代码不得导入 Server、Agent 或主进程实现。${browserGuidance}`)
        return
      }
      const base = value.startsWith('@') ? value.split('/').slice(0, 2).join('/') : value.split('/')[0]
      const target = byName.get(base)
      if (target) {
        if (target.layer === 'app' && !buildConfiguration) return fail(`包不得反向导入应用。${sharedGuidance}`)
        if (manifest?.layer === 'contracts') return fail('contracts 不得依赖其他工作区包。请在 contracts 内定义契约。')
        if (
          owner !== target.directory &&
          (manifest?.layer === 'business' || manifest?.layer === 'plugin') &&
          manifest.layer === target.layer
        )
          return fail(`业务包之间、插件之间不得直接导入。${sharedGuidance}`)
        if (manifest?.layer === 'foundation' && (target.layer === 'business' || target.layer === 'plugin'))
          return fail(`基础包不得反向依赖业务实现或插件。${sharedGuidance}`)
        if (browser && /\/(?:server|agent|main)(?:\/|$)/.test(value))
          return fail(`浏览器代码不得导入 Server、Agent 或主进程实现。${browserGuidance}`)
        if (
          browser &&
          [
            'packages/host',
            'packages/pi-runtime',
            'packages/pi-adapter',
            'packages/plugin-runtime',
            'packages/windows-native',
          ].includes(target.directory)
        )
          return fail(`浏览器代码不得导入 Host 运行时。${browserGuidance}`)
      }
      if (
        (base === 'react' || base === 'react-dom') &&
        (file.includes('/src/server/') ||
          file.includes('/src/main/') ||
          ['packages/contracts', 'packages/pi-runtime', 'packages/pi-adapter', 'packages/host'].includes(owner))
      )
        return fail('服务或基础契约不得导入 React。请把渲染移至 UI，数据放入 contracts。')
      if (manifest && !Object.hasOwn(manifest.deps, base)) fail('请在当前包的 package.json 中声明依赖。')
    }
    function visit(node) {
      const literal = moduleLiteral(node)
      if (literal && ts.isStringLiteralLike(literal)) check(literal)
      ts.forEachChild(node, visit)
    }
    visit(source)
    return failures
  }
}

function* walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', 'out', '.vite', '.vitest', '.git', 'dist'].includes(entry.name)) continue
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else if (/\.(?:ts|tsx|mts|cts|mjs)$/.test(entry.name)) yield full
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const check = createPackageBoundaryChecker()
  const failures = []
  let count = 0
  for (const area of areas) {
    const folder = path.join(root, area)
    if (!fs.existsSync(folder)) continue
    for (const file of walk(folder)) {
      count++
      for (const { line, column, message } of check(file, fs.readFileSync(file, 'utf8')))
        failures.push(`${relative(file)}:${line}:${column + 1} ${message}`)
    }
  }
  if (failures.length) {
    console.error(`包依赖检查失败（${failures.length} 项）：`)
    for (const failure of failures) console.error(`  ${failure}`)
    process.exitCode = 1
  } else console.log(`包依赖检查通过：${count} 个文件`)
}
