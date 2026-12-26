import { useCallback, useEffect, useId, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { EditorView } from '@codemirror/view'
import { createCodeMirrorFindAdapter } from './cm-find-extension'
import { createDomFindAdapter, releaseOwnedCssHighlights } from './dom-find-adapter'
import {
  DEFAULT_FIND_OPTIONS,
  EMPTY_FIND_SNAPSHOT,
  type FileFindAdapter,
  type FindOptions,
  type FindSnapshot,
} from './file-search-engine'
import { isImeComposing, matchFindOptionShortcut, type FileFindBarController } from './file-find-bar'

export type FileEditorView = EditorView
export type FileFindMode = 'editor' | 'dom' | 'none'

export type UseFileFindParams = {
  mode: FileFindMode
  /** True while the newly selected file tab is still loading its preview (do not auto-close find). */
  loading?: boolean
  /** Stable identifier of the currently active file path (used to reset inSelection on tab switch). */
  fileKey: string
  visible: boolean
  editorViewRef: MutableRefObject<EditorView | null>
  domRootRef: MutableRefObject<HTMLElement | null>
}

export function useFileFind({ mode, loading = false, fileKey, visible, editorViewRef, domRootRef }: UseFileFindParams) {
  const ownerId = useId()
  const [open, setOpen] = useState(false)
  const [openSeq, setOpenSeq] = useState(0)
  const [dismissSelectionSeq, setDismissSelectionSeq] = useState(0)
  const [options, setOptions] = useState<FindOptions>(DEFAULT_FIND_OPTIONS)
  const [snapshot, setSnapshot] = useState<FindSnapshot>(EMPTY_FIND_SNAPSHOT)
  const controllerRef = useRef<FileFindBarController | null>(null)
  const openRef = useRef(open)
  openRef.current = open
  const optionsRef = useRef(options)
  optionsRef.current = options
  const prevFileKeyRef = useRef(fileKey)
  const prevModeRef = useRef(mode)

  const cmAdapter = useMemo(() => createCodeMirrorFindAdapter(() => editorViewRef.current), [editorViewRef])
  const domAdapter = useMemo(() => createDomFindAdapter(() => domRootRef.current, ownerId), [domRootRef, ownerId])

  const adapter: FileFindAdapter | null = mode === 'editor' ? cmAdapter : mode === 'dom' ? domAdapter : null
  const adapterRef = useRef(adapter)
  adapterRef.current = adapter

  // Auto-hide find bar if current file is definitively not searchable (image / unsupported / empty),
  // but keep it open while a newly opened tab is transiently loading its content.
  useEffect(() => {
    if (mode === 'none' && !loading && open) {
      setOpen(false)
      setSnapshot(EMPTY_FIND_SNAPSHOT)
    }
  }, [mode, loading, open])

  // Clear previous adapter highlights when switching between editor and DOM preview modes.
  useEffect(() => {
    const prevMode = prevModeRef.current
    prevModeRef.current = mode
    if (prevMode === mode) return
    if (prevMode === 'editor') cmAdapter.clear({ commitActiveToSelection: false })
    if (prevMode === 'dom') domAdapter.clear({ commitActiveToSelection: false })
    if (mode !== 'editor') {
      setOptions((prev) => (prev.inSelection ? { ...prev, inSelection: false } : prev))
    }
  }, [mode, cmAdapter, domAdapter])

  // Reset locked selection scope when switching to a different file tab, keeping query & toggles.
  useEffect(() => {
    if (prevFileKeyRef.current === fileKey) return
    prevFileKeyRef.current = fileKey
    cmAdapter.setSelectionScope(false)
    setOptions((prev) => (prev.inSelection ? { ...prev, inSelection: false } : prev))
  }, [fileKey, cmAdapter])

  // Release owned CSS highlights on unmount.
  useEffect(() => {
    return () => {
      releaseOwnedCssHighlights(ownerId)
    }
  }, [ownerId])

  const openFind = useCallback(() => {
    const activeAdapter = adapterRef.current
    if (!activeAdapter) return

    // Dismiss any open FileSelectionMenu so Escape won't be stolen by it.
    setDismissSelectionSeq((seq) => seq + 1)

    const seed = activeAdapter.readInitialSeed()
    if (seed.seedQuery !== undefined) {
      activeAdapter.setSelectionScope(false)
      setOptions((prev) => ({
        ...prev,
        query: seed.seedQuery!,
        inSelection: false,
      }))
    } else if (seed.suggestInSelection && activeAdapter.supportsSelectionScope) {
      const locked = activeAdapter.setSelectionScope(true)
      setOptions((prev) => ({
        ...prev,
        inSelection: locked,
      }))
    } else if (optionsRef.current.inSelection) {
      // Re-opening without an active selection must not stay stuck in stale inSelection=true.
      activeAdapter.setSelectionScope(false)
      setOptions((prev) => (prev.inSelection ? { ...prev, inSelection: false } : prev))
    }

    setOpen(true)
    setOpenSeq((seq) => seq + 1)
  }, [])

  const closeFind = useCallback((opts?: { restoreFocus?: boolean }) => {
    if (!openRef.current) return false
    setOpen(false)
    adapterRef.current?.clear({ commitActiveToSelection: opts?.restoreFocus })
    setOptions((prev) => (prev.inSelection ? { ...prev, inSelection: false } : prev))
    setSnapshot(EMPTY_FIND_SNAPSHOT)
    return true
  }, [])

  const stepFind = useCallback((delta: 1 | -1): boolean => {
    if (openRef.current && controllerRef.current) {
      return controllerRef.current.step(delta)
    }
    if (!openRef.current && optionsRef.current.query.length > 0 && adapterRef.current) {
      setDismissSelectionSeq((seq) => seq + 1)
      setOpen(true)
      setOpenSeq((seq) => seq + 1)
      return true
    }
    return false
  }, [])

  /**
   * Handle find navigation & option toggle shortcuts when focus is in the document (outside the input).
   */
  const handleDocumentFindKeyDown = useCallback(
    (
      event: Pick<
        KeyboardEvent,
        | 'key'
        | 'code'
        | 'ctrlKey'
        | 'metaKey'
        | 'altKey'
        | 'shiftKey'
        | 'isComposing'
        | 'keyCode'
        | 'preventDefault'
        | 'stopPropagation'
      >,
    ): boolean => {
      if (!visible || !openRef.current) return false
      if (isImeComposing(event)) return false

      const mod = event.ctrlKey || event.metaKey
      const lowerKey = event.key.toLowerCase()

      if ((mod && !event.altKey && lowerKey === 'g') || event.key === 'F3') {
        event.preventDefault()
        event.stopPropagation()
        stepFind(event.shiftKey ? -1 : 1)
        return true
      }

      const optionKey = matchFindOptionShortcut(event)
      if (optionKey) {
        event.preventDefault()
        event.stopPropagation()
        controllerRef.current?.toggleOption(optionKey)
        return true
      }

      return false
    },
    [visible, stepFind],
  )

  return {
    open,
    openSeq,
    dismissSelectionSeq,
    options,
    setOptions,
    snapshot,
    setSnapshot,
    adapter,
    controllerRef,
    openFind,
    closeFind,
    stepFind,
    handleDocumentFindKeyDown,
  }
}
