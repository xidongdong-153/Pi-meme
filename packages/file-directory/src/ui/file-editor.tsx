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
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state'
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

type CachedEditorEntry = {
  state: EditorState
  scrollTop: number
  loadId: number
  editableCompartment: Compartment
}

const MAX_EDITOR_CACHE = 24
const editorStateCache = new Map<string, CachedEditorEntry>()

function touchCache(key: string, entry: CachedEditorEntry) {
  editorStateCache.delete(key)
  editorStateCache.set(key, entry)
  while (editorStateCache.size > MAX_EDITOR_CACHE) {
    const oldest = editorStateCache.keys().next().value
    if (oldest !== undefined) editorStateCache.delete(oldest)
  }
}

export function evictEditorStateCache(keys: string[]) {
  for (const key of keys) {
    editorStateCache.delete(key)
  }
}

export type FileEditorProps = {
  path: string
  content: string
  editable: boolean
  onChange: (value: string) => void
  line?: number
  column?: number
  /** Optional stable cache key (e.g. `${rootKey}:${path}`) to preserve cursor, scroll, and undo history across tab switches. */
  cacheKey?: string
  /** Incrementing reload counter; forces a fresh EditorState (resetting undo stack) when changed. */
  loadId?: number
  /** Initial scroll position when no cached EditorState exists yet. */
  scrollTop?: number
  onScrollChange?: (scrollTop: number) => void
  onLineHandled?: () => void
  subscribeEvict?: (listener: (keys: string[]) => void) => () => void
}

export function FileEditor({
  path,
  content,
  editable,
  onChange,
  line,
  column,
  cacheKey,
  loadId = 0,
  scrollTop = 0,
  onScrollChange,
  onLineHandled,
  subscribeEvict,
}: FileEditorProps) {
  const parent = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const compartmentRef = useRef<Compartment>(new Compartment())
  const activeKeyRef = useRef<string | undefined>(undefined)
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const scrollChangeRef = useRef(onScrollChange)
  scrollChangeRef.current = onScrollChange
  const lineHandledRef = useRef(onLineHandled)
  lineHandledRef.current = onLineHandled
  const applyingExternalRef = useRef(false)

  const createState = (doc: string, filePath: string, isEditable: boolean, compartment: Compartment) =>
    EditorState.create({
      doc,
      extensions: [
        basicSetup,
        foldGutterTheme,
        colors,
        language(filePath),
        compartment.of([EditorState.readOnly.of(!isEditable), EditorView.editable.of(isEditable)]),
        EditorView.contentAttributes.of({ 'aria-label': `文件编辑器：${filePath}`, spellcheck: 'false' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applyingExternalRef.current) {
            changeRef.current(update.state.doc.toString())
          }
        }),
      ],
    })

  // Mount EditorView once for the lifetime of this FileEditor instance.
  useEffect(() => {
    const container = parent.current
    if (!container) return

    const compartment = new Compartment()
    compartmentRef.current = compartment

    const view = new EditorView({
      parent: container,
      state: createState('', '', false, compartment),
    })
    viewRef.current = view
    const disposeTitles = removeCodeMirrorTitles(view.dom)

    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const currentView = viewRef.current
        if (!currentView) return
        scrollChangeRef.current?.(currentView.scrollDOM.scrollTop)
      })
    }
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      view.scrollDOM.removeEventListener('scroll', onScroll)
      if (activeKeyRef.current) {
        const existing = editorStateCache.get(activeKeyRef.current)
        if (existing) {
          touchCache(activeKeyRef.current, {
            ...existing,
            state: view.state,
            scrollTop: view.scrollDOM.scrollTop,
          })
        }
      }
      disposeTitles()
      viewRef.current = null
      view.destroy()
    }
  }, [])

  // Switch active document / restore cached EditorState without destroying EditorView.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return

    const prevKey = activeKeyRef.current
    if (prevKey && prevKey !== cacheKey) {
      const existing = editorStateCache.get(prevKey)
      if (existing) {
        touchCache(prevKey, {
          ...existing,
          state: view.state,
          scrollTop: view.scrollDOM.scrollTop,
        })
      }
    }

    activeKeyRef.current = cacheKey

    const cached = cacheKey ? editorStateCache.get(cacheKey) : undefined
    if (cached && cached.loadId === loadId) {
      compartmentRef.current = cached.editableCompartment
      view.setState(cached.state)
      view.dispatch({
        effects: cached.editableCompartment.reconfigure([
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
        ]),
      })
      if (view.state.doc.toString() !== content) {
        const savedScroll = cached.scrollTop
        applyingExternalRef.current = true
        try {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: content },
          })
        } finally {
          applyingExternalRef.current = false
        }
        requestAnimationFrame(() => {
          if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
        })
      } else {
        const savedScroll = cached.scrollTop
        requestAnimationFrame(() => {
          if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
        })
      }
      touchCache(cacheKey!, { ...cached, state: view.state })
      return
    }

    const compartment = new Compartment()
    compartmentRef.current = compartment
    const freshState = createState(content, path, editable, compartment)
    view.setState(freshState)

    if (cacheKey) {
      touchCache(cacheKey, {
        state: freshState,
        scrollTop,
        loadId,
        editableCompartment: compartment,
      })
    }

    if (scrollTop > 0) {
      requestAnimationFrame(() => {
        if (viewRef.current === view) view.scrollDOM.scrollTop = scrollTop
      })
    }
  }, [cacheKey, path, loadId])

  // Reconfigure editable / readOnly in place via Compartment without rebuilding EditorView or losing undo stack.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: compartmentRef.current.reconfigure([
        EditorState.readOnly.of(!editable),
        EditorView.editable.of(editable),
      ]),
    })
  }, [editable])

  // Reconcile external clean content updates (e.g., refreshActiveIfChanged) while preserving scroll position.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (view.state.doc.toString() === content) return
    const savedScroll = view.scrollDOM.scrollTop
    applyingExternalRef.current = true
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: content },
      })
    } finally {
      applyingExternalRef.current = false
    }
    requestAnimationFrame(() => {
      if (viewRef.current === view) view.scrollDOM.scrollTop = savedScroll
    })
  }, [content])

  // Subscribe to store eviction events so closed/LRU-evicted tabs release their EditorStates.
  useEffect(() => {
    if (!subscribeEvict) return
    return subscribeEvict(evictEditorStateCache)
  }, [subscribeEvict])

  // Jump to requested line / column.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !line || !Number.isFinite(line)) return
    const target = view.state.doc.line(Math.max(1, Math.min(Math.trunc(line), view.state.doc.lines)))
    const offset = target.from + Math.max(0, Math.min((column ?? 1) - 1, target.length))
    view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) })
    lineHandledRef.current?.()
  }, [line, column, path, cacheKey])

  return <div ref={parent} className="file-editor min-h-0 flex-1 overflow-hidden" />
}
