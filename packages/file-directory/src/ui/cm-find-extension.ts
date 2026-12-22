import type { MutableRefObject } from 'react'
import { EditorSelection, Prec, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import {
  EMPTY_FIND_SNAPSHOT,
  normalizeSeedText,
  pickInitialMatchIndex,
  searchTextInRanges,
  type FileFindAdapter,
  type FindOptions,
  type FindRulerPositions,
  type FindSnapshot,
  type TextMatchRange,
} from './file-search-engine'

const CM_MAX_MATCHES = 9999
const CM_SEARCH_BUDGET_MS = 50

export type CmFindState = {
  matches: readonly TextMatchRange[]
  activeIndex: number
  scopeRanges: readonly TextMatchRange[]
}

const INITIAL_CM_FIND_STATE: CmFindState = {
  matches: [],
  activeIndex: -1,
  scopeRanges: [],
}

export const setFindMatchesEffect = StateEffect.define<{
  matches: readonly TextMatchRange[]
  activeIndex: number
}>()
export const setFindActiveEffect = StateEffect.define<number>()
export const setFindScopeEffect = StateEffect.define<readonly TextMatchRange[]>()
export const clearFindEffect = StateEffect.define<void>()

function mapRangesThroughChanges(
  ranges: readonly TextMatchRange[],
  mapPos: (pos: number, assoc?: number) => number,
  keepZeroWidth: boolean,
): TextMatchRange[] {
  if (ranges.length === 0) return []
  const mapped: TextMatchRange[] = []
  for (const range of ranges) {
    const from = mapPos(range.from, 1)
    const to = mapPos(range.to, -1)
    if (to > from || (keepZeroWidth && to === from)) {
      mapped.push({ from, to })
    }
  }
  return mapped
}

export const findStateField = StateField.define<CmFindState>({
  create: () => INITIAL_CM_FIND_STATE,
  update(value, tr) {
    let next = value

    if (tr.docChanged && (next.matches.length > 0 || next.scopeRanges.length > 0)) {
      const scopeRanges = mapRangesThroughChanges(
        next.scopeRanges,
        (pos, assoc) => tr.changes.mapPos(pos, assoc),
        false,
      )
      const matches = mapRangesThroughChanges(next.matches, (pos, assoc) => tr.changes.mapPos(pos, assoc), true)
      const activeIndex = matches.length === 0 ? -1 : Math.max(0, Math.min(next.activeIndex, matches.length - 1))
      next = { matches, activeIndex, scopeRanges }
    }

    for (const effect of tr.effects) {
      if (effect.is(clearFindEffect)) {
        next = INITIAL_CM_FIND_STATE
      } else if (effect.is(setFindScopeEffect)) {
        next = { ...next, scopeRanges: effect.value }
      } else if (effect.is(setFindMatchesEffect)) {
        next = {
          ...next,
          matches: effect.value.matches,
          activeIndex: effect.value.activeIndex,
        }
      } else if (effect.is(setFindActiveEffect)) {
        next = {
          ...next,
          activeIndex: effect.value,
        }
      }
    }

    return next
  },
})

class ZeroWidthMatchWidget extends WidgetType {
  constructor(readonly active: boolean) {
    super()
  }

  eq(other: ZeroWidthMatchWidget) {
    return this.active === other.active
  }

  toDOM() {
    const span = document.createElement('span')
    span.className = this.active ? 'cm-find-match-zero cm-find-match-zero-active' : 'cm-find-match-zero'
    span.setAttribute('aria-hidden', 'true')
    return span
  }
}

const matchMark = Decoration.mark({ class: 'cm-find-match' })
const activeMatchMark = Decoration.mark({ class: 'cm-find-match-active' })
const scopeMark = Decoration.mark({ class: 'cm-find-scope' })
const zeroMatchWidget = Decoration.widget({ widget: new ZeroWidthMatchWidget(false), side: 1 })
const zeroActiveWidget = Decoration.widget({ widget: new ZeroWidthMatchWidget(true), side: 1 })

function lowerBoundMatchEnd(matches: readonly TextMatchRange[], targetFrom: number): number {
  let lo = 0
  let hi = matches.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (matches[mid]!.to < targetFrom) lo = mid + 1
    else hi = mid
  }
  return lo
}

function buildVisibleFindDecorations(view: EditorView): DecorationSet {
  const state = view.state.field(findStateField, false)
  if (!state || (state.matches.length === 0 && state.scopeRanges.length === 0)) {
    return Decoration.none
  }

  const docLength = view.state.doc.length
  const items: Array<{ from: number; to: number; deco: Decoration; order: number }> = []

  for (const visible of view.visibleRanges) {
    const visFrom = visible.from
    const visTo = visible.to

    for (const scope of state.scopeRanges) {
      if (scope.to <= visFrom || scope.from >= visTo) continue
      const from = Math.max(visFrom, Math.min(scope.from, docLength))
      const to = Math.min(visTo, Math.min(scope.to, docLength))
      if (to > from) {
        items.push({ from, to, deco: scopeMark, order: 0 })
      }
    }

    if (state.matches.length > 0) {
      let idx = lowerBoundMatchEnd(state.matches, visFrom)
      while (idx < state.matches.length) {
        const match = state.matches[idx]!
        if (match.from > visTo) break
        const from = Math.max(0, Math.min(match.from, docLength))
        const to = Math.max(from, Math.min(match.to, docLength))
        const isActive = idx === state.activeIndex
        if (to > from) {
          items.push({
            from,
            to,
            deco: isActive ? activeMatchMark : matchMark,
            order: isActive ? 2 : 1,
          })
        } else {
          items.push({
            from,
            to: from,
            deco: isActive ? zeroActiveWidget : zeroMatchWidget,
            order: isActive ? 2 : 1,
          })
        }
        idx += 1
      }
    }
  }

  if (items.length === 0) return Decoration.none

  items.sort((a, b) => a.from - b.from || a.to - b.to || a.order - b.order)

  const builder = new RangeSetBuilder<Decoration>()
  for (const item of items) {
    builder.add(item.from, item.to, item.deco)
  }
  return builder.finish()
}

export const findHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = buildVisibleFindDecorations(view)
    }

    update(update: ViewUpdate) {
      const prevState = update.startState.field(findStateField, false)
      const nextState = update.state.field(findStateField, false)
      if (update.docChanged || update.viewportChanged || prevState !== nextState) {
        this.decorations = buildVisibleFindDecorations(update.view)
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
)

export type CmFindKeymapCallbacks = {
  onOpenFind?: () => void
  onStep?: (delta: 1 | -1) => boolean
  onEscape?: () => boolean
}

/**
 * High-precedence keymap that overrides basicSetup's built-in `@codemirror/search` bindings
 * so CodeMirror's native bottom English search panel can never open.
 */
export function createCmFindKeymap(callbacksRef: MutableRefObject<CmFindKeymapCallbacks>): Extension {
  return [
    Prec.highest(
      EditorView.domEventHandlers({
        keydown(event) {
          if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) {
            return false
          }
          if (callbacksRef.current.onEscape?.()) {
            event.preventDefault()
            event.stopPropagation()
            return true
          }
          return false
        },
      }),
    ),
    Prec.highest(
      keymap.of([
        {
          key: 'Mod-f',
          run: () => {
            callbacksRef.current.onOpenFind?.()
            return true
          },
          preventDefault: true,
        },
        {
          key: 'Mod-g',
          run: () => {
            const handled = callbacksRef.current.onStep?.(1)
            if (!handled) callbacksRef.current.onOpenFind?.()
            return true
          },
          preventDefault: true,
        },
        {
          key: 'Shift-Mod-g',
          run: () => {
            const handled = callbacksRef.current.onStep?.(-1)
            if (!handled) callbacksRef.current.onOpenFind?.()
            return true
          },
          preventDefault: true,
        },
        {
          key: 'F3',
          run: () => {
            const handled = callbacksRef.current.onStep?.(1)
            if (!handled) callbacksRef.current.onOpenFind?.()
            return true
          },
          preventDefault: true,
        },
        {
          key: 'Shift-F3',
          run: () => {
            const handled = callbacksRef.current.onStep?.(-1)
            if (!handled) callbacksRef.current.onOpenFind?.()
            return true
          },
          preventDefault: true,
        },
        {
          key: 'Escape',
          run: () => Boolean(callbacksRef.current.onEscape?.()),
          stopPropagation: true,
        },
      ]),
    ),
  ]
}

function computeCmRulerPositions(
  view: EditorView,
  matches: readonly TextMatchRange[],
  activeIndex: number,
): FindRulerPositions | undefined {
  if (matches.length === 0) return undefined
  const doc = view.state.doc
  const totalLines = Math.max(1, doc.lines)
  const ratios = new Float32Array(matches.length)
  for (let i = 0; i < matches.length; i += 1) {
    const pos = Math.max(0, Math.min(matches[i]!.from, doc.length))
    const lineNo = doc.lineAt(pos).number
    ratios[i] = totalLines <= 1 ? 0.5 : (lineNo - 1) / (totalLines - 1)
  }
  const activeRatio = activeIndex >= 0 && activeIndex < ratios.length ? ratios[activeIndex]! : -1
  return { ratios, activeRatio }
}

export function createCodeMirrorFindAdapter(getView: () => EditorView | null): FileFindAdapter {
  let lastCapped = false
  let lastError: string | undefined

  const buildSnapshot = (view: EditorView, state: CmFindState): FindSnapshot => ({
    total: state.matches.length,
    capped: lastCapped,
    activeIndex: state.activeIndex,
    ...(lastError ? { error: lastError } : {}),
    hasSelectionScope: state.scopeRanges.length > 0,
    rulerPositions: computeCmRulerPositions(view, state.matches, state.activeIndex),
  })

  return {
    supportsSelectionScope: true,

    readInitialSeed() {
      const view = getView()
      if (!view) return {}
      const main = view.state.selection.main
      if (main.empty) return {}
      const selected = view.state.sliceDoc(main.from, main.to)
      return normalizeSeedText(selected)
    },

    setSelectionScope(enabled) {
      const view = getView()
      if (!view) return false
      if (!enabled) {
        view.dispatch({ effects: setFindScopeEffect.of([]) })
        return false
      }
      const ranges: TextMatchRange[] = []
      for (const range of view.state.selection.ranges) {
        if (!range.empty) {
          ranges.push({ from: range.from, to: range.to })
        }
      }
      if (ranges.length === 0) {
        view.dispatch({ effects: setFindScopeEffect.of([]) })
        return false
      }
      view.dispatch({ effects: setFindScopeEffect.of(ranges) })
      return true
    },

    search(options: FindOptions, opts) {
      const view = getView()
      if (!view) return EMPTY_FIND_SNAPSHOT

      const currentField = view.state.field(findStateField, false) ?? INITIAL_CM_FIND_STATE
      let scopeRanges = currentField.scopeRanges

      if (options.inSelection && scopeRanges.length === 0) {
        const locked: TextMatchRange[] = []
        for (const range of view.state.selection.ranges) {
          if (!range.empty) locked.push({ from: range.from, to: range.to })
        }
        scopeRanges = locked
        if (locked.length > 0) {
          view.dispatch({ effects: setFindScopeEffect.of(locked) })
        }
      } else if (!options.inSelection && scopeRanges.length > 0) {
        scopeRanges = []
        view.dispatch({ effects: setFindScopeEffect.of([]) })
      }

      if (options.query.length === 0) {
        lastCapped = false
        lastError = undefined
        view.dispatch({ effects: setFindMatchesEffect.of({ matches: [], activeIndex: -1 }) })
        return {
          ...EMPTY_FIND_SNAPSHOT,
          hasSelectionScope: scopeRanges.length > 0,
        }
      }

      if (options.inSelection && scopeRanges.length === 0) {
        lastCapped = false
        lastError = undefined
        view.dispatch({ effects: setFindMatchesEffect.of({ matches: [], activeIndex: -1 }) })
        return {
          ...EMPTY_FIND_SNAPSHOT,
          hasSelectionScope: false,
        }
      }

      const text = view.state.doc.toString()
      const searchRanges: readonly TextMatchRange[] = options.inSelection ? scopeRanges : [{ from: 0, to: text.length }]

      const result = searchTextInRanges(text, searchRanges, options, {
        maxMatches: CM_MAX_MATCHES,
        budgetMs: CM_SEARCH_BUDGET_MS,
      })
      lastCapped = result.capped
      lastError = result.error

      let activeIndex = -1
      if (result.matches.length > 0) {
        if (opts?.preserveActiveNearCursor) {
          const main = view.state.selection.main
          activeIndex = pickInitialMatchIndex(result.matches, main.from, main.to)
        } else if (currentField.activeIndex >= 0) {
          activeIndex = Math.min(currentField.activeIndex, result.matches.length - 1)
        } else {
          activeIndex = 0
        }
      }

      const effects: StateEffect<unknown>[] = [setFindMatchesEffect.of({ matches: result.matches, activeIndex })]
      if (opts?.scrollToActive && activeIndex >= 0) {
        const active = result.matches[activeIndex]!
        effects.push(
          EditorView.scrollIntoView(EditorSelection.range(active.from, active.to), {
            y: 'center',
            x: 'nearest',
          }),
        )
      }
      view.dispatch({ effects })

      const updatedField = view.state.field(findStateField, false) ?? INITIAL_CM_FIND_STATE
      return buildSnapshot(view, updatedField)
    },

    step(delta) {
      const view = getView()
      if (!view) return EMPTY_FIND_SNAPSHOT
      const currentField = view.state.field(findStateField, false)
      if (!currentField || currentField.matches.length === 0) {
        return {
          ...EMPTY_FIND_SNAPSHOT,
          ...(lastError ? { error: lastError } : {}),
          hasSelectionScope: Boolean(currentField && currentField.scopeRanges.length > 0),
        }
      }

      const total = currentField.matches.length
      const base = currentField.activeIndex >= 0 ? currentField.activeIndex : delta > 0 ? -1 : 0
      const nextIndex = (base + delta + total) % total
      const active = currentField.matches[nextIndex]!

      // Never mutate view.state.selection during stepping so FileSelectionMenu and locked scopes stay intact.
      view.dispatch({
        effects: [
          setFindActiveEffect.of(nextIndex),
          EditorView.scrollIntoView(EditorSelection.range(active.from, active.to), {
            y: 'center',
            x: 'nearest',
          }),
        ],
      })

      const updatedField = view.state.field(findStateField, false) ?? currentField
      return buildSnapshot(view, updatedField)
    },

    clear(opts) {
      lastCapped = false
      lastError = undefined
      const view = getView()
      if (!view) return

      const currentField = view.state.field(findStateField, false)
      const activeMatch =
        currentField && currentField.activeIndex >= 0 ? currentField.matches[currentField.activeIndex] : undefined
      const hadScope = Boolean(currentField && currentField.scopeRanges.length > 0)

      if (opts?.commitActiveToSelection && activeMatch && !hadScope) {
        const pos = Math.max(0, Math.min(activeMatch.from, view.state.doc.length))
        // Place a collapsed caret (not a non-empty range) so FileSelectionMenu does not pop up on Escape.
        view.dispatch({
          selection: { anchor: pos },
          effects: clearFindEffect.of(),
        })
        view.focus()
        return
      }

      view.dispatch({ effects: clearFindEffect.of() })
      if (opts?.commitActiveToSelection) {
        view.focus()
      }
    },
  }
}
