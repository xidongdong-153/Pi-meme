import { useEffect, useRef } from 'react'
import { removeCodeMirrorTitles } from '@pi-meme/ui/lib/codemirror-titles'
import { basicSetup, EditorView } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { go } from '@codemirror/lang-go'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { yaml } from '@codemirror/lang-yaml'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { EditorState, Prec, type Extension } from '@codemirror/state'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'

const dockerfileLanguage = StreamLanguage.define(dockerFile)
const shellLanguage = StreamLanguage.define(shell)
const tomlLanguage = StreamLanguage.define(toml)

const colors = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.number, tags.bool, tags.null],
      color: 'var(--primary)',
    },
    { tag: [tags.string, tags.regexp], color: 'var(--color-success)' },
    { tag: [tags.comment, tags.meta], color: 'var(--muted-foreground)', fontStyle: 'italic' },
    { tag: [tags.variableName, tags.propertyName, tags.typeName], color: 'var(--foreground)' },
  ]),
)
const yamlColors = Prec.high(
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.definition(tags.propertyName), color: 'var(--primary)' },
      { tag: tags.content, color: 'var(--color-success)' },
    ]),
  ),
)
const shellColors = Prec.high(
  syntaxHighlighting(HighlightStyle.define([{ tag: tags.standard(tags.variableName), color: 'var(--primary)' }])),
)

const foldGutterTheme = EditorView.theme({
  '.cm-foldGutter span': {
    display: 'inline-block',
    width: '16px',
    height: '16px',
    padding: '0',
    verticalAlign: 'middle',
    fontSize: '0',
  },
  '.cm-foldGutter span::before': {
    content: '""',
    display: 'block',
    width: '100%',
    height: '100%',
    backgroundColor: 'currentColor',
    maskImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
  },
  '.cm-foldGutter .is-folded::before': {
    transform: 'rotate(-90deg)',
  },
})

function language(path: string): Extension {
  const filename = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? ''
  const extensionStart = filename.lastIndexOf('.')
  const ext = extensionStart >= 0 ? filename.slice(extensionStart + 1) : ''
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext))
    return javascript({ typescript: ['ts', 'tsx', 'mts', 'cts'].includes(ext), jsx: ['jsx', 'tsx'].includes(ext) })
  if (ext === 'json') return json()
  if (['md', 'markdown', 'mdx'].includes(ext)) return markdown()
  if (ext === 'html') return html()
  if (ext === 'css' || ext === 'scss') return css()
  if (ext === 'go') return go()
  if (['py', 'pyi', 'pyw'].includes(ext)) return python()
  if (ext === 'yaml' || ext === 'yml') return [yaml(), yamlColors]
  if (ext === 'sql') return sql()
  if (['sh', 'bash', 'zsh'].includes(ext) || filename === '.bashrc' || filename === '.zshrc') {
    return [shellLanguage, shellColors]
  }
  if (ext === 'toml') return tomlLanguage
  if (ext === 'dockerfile' || filename === 'dockerfile') return dockerfileLanguage
  return []
}
export function FileEditor({
  path,
  content,
  editable,
  onChange,
  line,
  column,
}: {
  path: string
  content: string
  editable: boolean
  onChange: (value: string) => void
  line?: number
  column?: number
}) {
  const parent = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const change = useRef(onChange)
  change.current = onChange
  const initial = useRef(content)
  initial.current = content
  useEffect(() => {
    if (!parent.current) return
    const view = new EditorView({
      parent: parent.current,
      doc: initial.current,
      extensions: [
        basicSetup,
        foldGutterTheme,
        colors,
        language(path),
        EditorState.readOnly.of(!editable),
        EditorView.editable.of(editable),
        EditorView.contentAttributes.of({ 'aria-label': `文件编辑器：${path}`, spellcheck: 'false' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) change.current(update.state.doc.toString())
        }),
      ],
    })
    editor.current = view
    const disposeTitles = removeCodeMirrorTitles(view.dom)
    return () => {
      disposeTitles()
      editor.current = null
      view.destroy()
    }
  }, [path, editable])
  useEffect(() => {
    const view = editor.current
    if (!view || !line || !Number.isFinite(line)) return
    const target = view.state.doc.line(Math.max(1, Math.min(Math.trunc(line), view.state.doc.lines)))
    const offset = target.from + Math.max(0, Math.min((column ?? 1) - 1, target.length))
    view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) })
  }, [line, column, path, editable])
  return <div ref={parent} className="file-editor min-h-0 flex-1 overflow-hidden" />
}
