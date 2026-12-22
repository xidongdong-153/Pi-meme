import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react'
import { ArrowDown, ArrowUp, CaseSensitive, Regex, TextSelect, WholeWord, X } from 'lucide-react'
import { Button } from '@pi-meme/ui/components/ui/button'
import { cn } from '@pi-meme/ui/lib/utils'
import { EMPTY_FIND_SNAPSHOT, type FileFindAdapter, type FindOptions, type FindSnapshot } from './file-search-engine'

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
}

export type FindOptionToggleKey = 'caseSensitive' | 'wholeWord' | 'regexp' | 'inSelection'

export function matchFindOptionShortcut(
  event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>,
): FindOptionToggleKey | null {
  const isMac = isMacPlatform()
  const matchedModifier = isMac
    ? event.altKey && event.metaKey && !event.ctrlKey && !event.shiftKey
    : event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
  if (!matchedModifier) return null

  switch (event.code) {
    case 'KeyC':
      return 'caseSensitive'
    case 'KeyW':
      return 'wholeWord'
    case 'KeyR':
      return 'regexp'
    case 'KeyL':
      return 'inSelection'
    default:
      return null
  }
}

export function isImeComposing(event: {
  nativeEvent?: { isComposing?: boolean }
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return Boolean(event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229)
}

export type FileFindBarController = {
  step: (delta: 1 | -1) => boolean
  focusInput: () => void
  toggleOption: (key: FindOptionToggleKey) => void
}

export type FileFindBarProps = {
  open: boolean
  /** Increments on each explicit Cmd/Ctrl+F trigger to re-focus & re-select the input. */
  openSeq: number
  adapter: FileFindAdapter | null
  /** Changes when the active file, content revision, or view mode changes. */
  documentKey: string
  /** Current document text length used for adaptive debounce (<= 100 KB: 40ms, > 100 KB: 140ms). */
  contentLength?: number
  /** Whether the enclosing panel is visible (prevents RetainedToolPanels highlight clashes). */
  visible?: boolean
  /** True renders a full-width docked bar below the breadcrumb instead of top-right floating overlay. */
  compact?: boolean
  mobile?: boolean
  options: FindOptions
  onOptionsChange: (next: FindOptions | ((prev: FindOptions) => FindOptions)) => void
  snapshot: FindSnapshot
  onSnapshotChange: (snapshot: FindSnapshot) => void
  onClose: (opts?: { restoreFocus?: boolean }) => void
  controllerRef?: MutableRefObject<FileFindBarController | null>
}

export function FileFindBar({
  open,
  openSeq,
  adapter,
  documentKey,
  contentLength = 0,
  visible = true,
  compact = false,
  mobile = false,
  options,
  onOptionsChange,
  snapshot,
  onSnapshotChange,
  onClose,
  controllerRef,
}: FileFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastOptionsRef = useRef(options)
  const prevQueryOrToggleRef = useRef({
    query: options.query,
    caseSensitive: options.caseSensitive,
    wholeWord: options.wholeWord,
    regexp: options.regexp,
    inSelection: options.inSelection,
  })
  const prevOpenRef = useRef(false)
  const prevOpenSeqRef = useRef(openSeq)
  lastOptionsRef.current = options

  const isMac = isMacPlatform()
  const supportsSelectionScope = Boolean(adapter?.supportsSelectionScope)

  const runSearchNow = useCallback(
    (targetOptions: FindOptions, searchOpts?: { preserveActiveNearCursor?: boolean; scrollToActive?: boolean }) => {
      if (!adapter || !open || !visible) return
      const nextSnapshot = adapter.search(targetOptions, searchOpts)
      onSnapshotChange(nextSnapshot)
    },
    [adapter, open, visible, onSnapshotChange],
  )

  const step = useCallback(
    (delta: 1 | -1): boolean => {
      if (!adapter || !open || !visible) return false
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = undefined
        const refreshed = adapter.search(lastOptionsRef.current, {
          preserveActiveNearCursor: true,
          scrollToActive: false,
        })
        onSnapshotChange(refreshed)
      }
      if (lastOptionsRef.current.query.length === 0) return false
      const next = adapter.step(delta)
      onSnapshotChange(next)
      return true
    },
    [adapter, open, visible, onSnapshotChange],
  )

  const focusInput = useCallback(() => {
    if (mobile) return
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [mobile])

  const toggleOption = useCallback(
    (key: FindOptionToggleKey) => {
      if (key === 'inSelection') {
        if (!adapter?.supportsSelectionScope) return
        const wantEnabled = !lastOptionsRef.current.inSelection
        const actualEnabled = adapter.setSelectionScope(wantEnabled)
        onOptionsChange((prev) => (prev.inSelection === actualEnabled ? prev : { ...prev, inSelection: actualEnabled }))
        return
      }
      onOptionsChange((prev) => ({ ...prev, [key]: !prev[key] }))
    },
    [adapter, onOptionsChange],
  )

  // Expose imperative controls for Cmd/Ctrl+G, F3, and option shortcuts from the document container.
  useEffect(() => {
    if (!controllerRef) return
    controllerRef.current = { step, focusInput, toggleOption }
    return () => {
      if (controllerRef.current?.step === step) controllerRef.current = null
    }
  }, [controllerRef, step, focusInput, toggleOption])

  // Focus and select input whenever Cmd/Ctrl+F is triggered.
  useEffect(() => {
    if (!open || !visible) return
    focusInput()
  }, [open, openSeq, visible, focusInput])

  // Clear highlights whenever closed or hidden.
  useEffect(() => {
    if (open && visible) return
    if (debounceTimerRef.current !== undefined) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = undefined
    }
    if (prevOpenRef.current || !visible) {
      adapter?.clear({ commitActiveToSelection: false })
      onSnapshotChange(EMPTY_FIND_SNAPSHOT)
    }
    prevOpenRef.current = false
  }, [open, visible, adapter, onSnapshotChange])

  // Run debounced search when query, options, documentKey, openSeq, or adapter changes while open & visible.
  useEffect(() => {
    if (!open || !visible || !adapter) return
    if (composingRef.current) return

    const wasOpen = prevOpenRef.current
    prevOpenRef.current = true
    const reopened = prevOpenSeqRef.current !== openSeq
    prevOpenSeqRef.current = openSeq

    const prev = prevQueryOrToggleRef.current
    const queryOrToggleChanged =
      prev.query !== options.query ||
      prev.caseSensitive !== options.caseSensitive ||
      prev.wholeWord !== options.wholeWord ||
      prev.regexp !== options.regexp ||
      prev.inSelection !== options.inSelection
    prevQueryOrToggleRef.current = {
      query: options.query,
      caseSensitive: options.caseSensitive,
      wholeWord: options.wholeWord,
      regexp: options.regexp,
      inSelection: options.inSelection,
    }

    if (debounceTimerRef.current !== undefined) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = undefined
    }

    if (options.query.length === 0) {
      runSearchNow(options, { preserveActiveNearCursor: false, scrollToActive: false })
      return
    }

    // Immediate on first open or explicit Cmd/Ctrl+F re-trigger; adaptive debounce while typing / editing.
    const delay = !wasOpen || reopened ? 0 : contentLength > 100_000 ? 140 : 40
    const searchOpts = reopened
      ? { preserveActiveNearCursor: true, scrollToActive: false }
      : queryOrToggleChanged
        ? { preserveActiveNearCursor: true, scrollToActive: wasOpen }
        : { preserveActiveNearCursor: !wasOpen, scrollToActive: false }

    if (delay === 0) {
      runSearchNow(options, searchOpts)
      return
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = undefined
      runSearchNow(lastOptionsRef.current, searchOpts)
    }, delay)

    return () => {
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = undefined
      }
    }
  }, [open, openSeq, visible, adapter, documentKey, contentLength, options, runSearchNow])

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = undefined
      }
    }
  }, [])

  const handleContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (composingRef.current || isImeComposing(event)) return

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose({ restoreFocus: true })
      return
    }

    const mod = event.ctrlKey || event.metaKey
    const lowerKey = event.key.toLowerCase()

    if (mod && !event.shiftKey && !event.altKey && lowerKey === 'f') {
      event.preventDefault()
      event.stopPropagation()
      inputRef.current?.focus()
      inputRef.current?.select()
      return
    }

    if ((mod && !event.altKey && lowerKey === 'g') || event.key === 'F3') {
      event.preventDefault()
      event.stopPropagation()
      step(event.shiftKey ? -1 : 1)
      return
    }

    const optionKey = matchFindOptionShortcut(event.nativeEvent)
    if (optionKey) {
      event.preventDefault()
      event.stopPropagation()
      toggleOption(optionKey)
    }
  }

  if (!open) return null

  const hasQuery = options.query.length > 0
  const hasError = Boolean(snapshot.error)
  const hasMatches = snapshot.total > 0
  const noResults = hasQuery && !hasError && !hasMatches
  const statusText = !hasQuery
    ? ''
    : hasError
      ? ''
      : hasMatches
        ? `第 ${snapshot.activeIndex + 1} 项，共 ${snapshot.total}${snapshot.capped ? '+' : ''} 项`
        : '无结果'

  const docked = compact || mobile
  const toggleBtnBase = cn(
    'inline-flex items-center justify-center rounded border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
    mobile ? 'size-7' : 'size-[22px]',
  )
  const toggleBtnActive = 'border-primary/35 bg-primary/18 text-primary'
  const toggleBtnIdle = 'text-muted-foreground hover:bg-secondary/80 hover:text-foreground'
  const actionBtnClass = cn('shrink-0 text-muted-foreground hover:text-foreground', mobile ? 'size-8' : 'size-6')

  return (
    <div
      data-file-find-bar="true"
      role="search"
      aria-label="在文件中查找"
      onKeyDown={handleContainerKeyDown}
      className={cn(
        docked
          ? 'flex shrink-0 flex-col border-b border-border/70 bg-card/95 px-2.5 py-1.5 text-foreground'
          : 'file-find-floating absolute top-2 right-3.5 z-[15] flex max-w-[calc(100%-1.75rem)] flex-col rounded-xl border border-border/80 bg-popover/95 px-2 py-1.5 text-popover-foreground shadow-lg backdrop-blur-sm',
      )}
    >
      <div className="flex items-center gap-1">
        {/* Search input with inline Aa / Whole Word / Regex toggles */}
        <div
          className={cn(
            'relative flex min-w-0 items-center rounded-md border bg-background/90 transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/35',
            docked ? 'flex-1' : 'w-[228px]',
            hasError
              ? 'border-destructive focus-within:border-destructive focus-within:ring-destructive/30'
              : 'border-input',
          )}
        >
          <input
            ref={inputRef}
            type="text"
            aria-label="查找"
            aria-invalid={hasError || undefined}
            placeholder="查找"
            spellCheck={false}
            autoComplete="off"
            value={options.query}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(event) => {
              composingRef.current = false
              const committed = event.currentTarget.value
              const nextOptions = { ...lastOptionsRef.current, query: committed }
              onOptionsChange(nextOptions)
              runSearchNow(nextOptions, { preserveActiveNearCursor: true, scrollToActive: true })
            }}
            onChange={(event) => {
              const value = event.target.value
              onOptionsChange((prev) => ({ ...prev, query: value }))
            }}
            onKeyDown={(event) => {
              if (composingRef.current || isImeComposing(event)) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.stopPropagation()
                step(event.shiftKey ? -1 : 1)
              }
            }}
            className={cn(
              'min-w-0 flex-1 bg-transparent pl-2 text-foreground placeholder:text-muted-foreground/75 focus:outline-none',
              mobile ? 'h-8 pr-[92px] text-base' : 'h-[26px] pr-[76px] text-xs',
            )}
          />
          <div className="absolute right-0.5 flex items-center gap-0.5">
            <button
              type="button"
              aria-label="区分大小写"
              aria-pressed={options.caseSensitive}
              title={isMac ? '区分大小写 (⌥⌘C)' : '区分大小写 (Alt+C)'}
              onClick={() => toggleOption('caseSensitive')}
              className={cn(toggleBtnBase, options.caseSensitive ? toggleBtnActive : toggleBtnIdle)}
            >
              <CaseSensitive className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="全字匹配"
              aria-pressed={options.wholeWord}
              title={isMac ? '全字匹配 (⌥⌘W)' : '全字匹配 (Alt+W)'}
              onClick={() => toggleOption('wholeWord')}
              className={cn(toggleBtnBase, options.wholeWord ? toggleBtnActive : toggleBtnIdle)}
            >
              <WholeWord className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="使用正则表达式"
              aria-pressed={options.regexp}
              title={isMac ? '使用正则表达式 (⌥⌘R)' : '使用正则表达式 (Alt+R)'}
              onClick={() => toggleOption('regexp')}
              className={cn(toggleBtnBase, options.regexp ? toggleBtnActive : toggleBtnIdle)}
            >
              <Regex className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Match counter */}
        <span
          role="status"
          aria-live="polite"
          className={cn(
            'shrink-0 select-none px-1 text-right text-[11px] tabular-nums',
            docked ? 'min-w-[4.5rem]' : 'min-w-[5.5rem]',
            noResults ? 'font-medium text-destructive' : 'text-muted-foreground',
          )}
        >
          {statusText}
        </span>

        {/* Navigation & controls */}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="上一个匹配项"
          title="上一个匹配项 (⇧Enter)"
          disabled={!hasMatches}
          onClick={() => step(-1)}
          className={actionBtnClass}
        >
          <ArrowUp className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="下一个匹配项"
          title="下一个匹配项 (Enter)"
          disabled={!hasMatches}
          onClick={() => step(1)}
          className={actionBtnClass}
        >
          <ArrowDown className="size-3.5" />
        </Button>
        {supportsSelectionScope && (
          <button
            type="button"
            aria-label="在选区中查找"
            aria-pressed={options.inSelection}
            title={isMac ? '在选区中查找 (⌥⌘L)' : '在选区中查找 (Alt+L)'}
            onClick={() => toggleOption('inSelection')}
            className={cn(
              'inline-flex shrink-0 items-center justify-center rounded-md border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              mobile ? 'size-8' : 'size-6',
              options.inSelection ? toggleBtnActive : toggleBtnIdle,
            )}
          >
            <TextSelect className="size-3.5" />
          </button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="关闭查找"
          title="关闭 (Esc)"
          onClick={() => onClose({ restoreFocus: true })}
          className={actionBtnClass}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      {hasError && (
        <p role="alert" className="mt-1 px-1 text-[11px] leading-snug text-destructive">
          {snapshot.error}
        </p>
      )}
    </div>
  )
}
