import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { ClipboardEvent, MouseEvent, PointerEvent } from 'react'
import { Copy, ExternalLink, ImagePlus, Trash2 } from 'lucide-react'
import {
  formatFileReferenceClipboardText,
  formatFileReferenceFullLabel,
  type FileCodeReference,
} from '@pi-meme/contracts/file-references'
import { Button } from '@pi-meme/ui/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@pi-meme/ui/components/ui/popover'
import type { AgentPluginOption, ComposerGoalPopoverAnchor, ComposerProps } from './composer'
import { useCommandCompletion } from './use-command-completion'
import { FileSuggestions } from './file-suggestions'
import { CommandSuggestions } from './command-suggestions'
import { SessionNamePanel } from './session-name-panel'
import { completionQuery, composerReferences } from './completion-query'
import { skillMarker } from '@pi-meme/contracts/skills'
import { cn } from '@pi-meme/ui/lib/utils'
import { editorCaret, editorSelection, readEditorText, setEditorCaret, setEditorSelection } from './rich-draft'
import { adjacentAtomicToken, editorPluginPositions, movePluginPositions } from './editor-plugin-tokens'
import { editorFileRefPositions } from './editor-file-ref-tokens'
import { swarmCommandTokens } from './editor-swarm-token'
import type { ComposerModeTokens } from './editor-plan-goal-tokens'
import { applyEditorTransaction, editorDraftNodes, editorMatchesDraft } from './composer-editor-transaction'
import type { ComposerDraftData } from './composer-state'

const emptyPlugins: AgentPluginOption[] = []
const emptyFileReferences: FileCodeReference[] = []
const emptyFileReferenceAnchors: Record<string, number> = {}

function readClipboardText(node: Node, fileRefsById: ReadonlyMap<string, FileCodeReference>): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node instanceof HTMLElement && node.dataset.fileRefId !== undefined) {
    const ref = fileRefsById.get(node.dataset.fileRefId)
    return ref ? formatFileReferenceClipboardText(ref) : ''
  }
  if (node instanceof HTMLElement && node.dataset.pluginToken !== undefined) return ''
  if (node instanceof HTMLElement && node.dataset.planToken !== undefined) return ''
  if (node instanceof HTMLElement && node.dataset.goalToken !== undefined) return ''
  if (node instanceof HTMLElement && node.dataset.skillToken !== undefined) return skillMarker
  if (node instanceof HTMLElement && node.dataset.fileToken !== undefined) return node.dataset.fileToken
  if (node instanceof HTMLElement && node.dataset.swarmToken !== undefined) return node.dataset.swarmToken
  if (node.nodeName === 'BR') return '\n'
  let text = ''
  for (const child of node.childNodes) {
    if (child.nodeName === 'BR' && child === node.lastChild && node instanceof HTMLElement) continue
    if ((child.nodeName === 'DIV' || child.nodeName === 'P') && text && !text.endsWith('\n')) text += '\n'
    text += readClipboardText(child, fileRefsById)
  }
  return text
}

export function ComposerEditor({
  mobile = false,
  placeholder,
  composerStore,
  disabled,
  sessionKey,
  agentPlugins,
  mcp,
  planToken,
  goalToken,
  renderGoalPopover,
  onPlanCommand,
  onGoalCommand,
  onCompact,
  swarmEnabled = true,
  sessionStarted = true,
  sessionBusy = false,
  onError,
  sessionName,
  sessionNameSuggestion,
  onRenameSession,
  projectPath,
  loadProjectFiles,
  browserTabs,
  selectedSkills,
  onSkills,
  fileReferences = emptyFileReferences,
  fileReferenceAnchors = emptyFileReferenceAnchors,
  onRemoveFileReference,
  onOpenFileReference,
  draft,
  onDraft,
  hint,
  onAcceptHint,
  onDismissHint,
  commands,
  onOpenCommands,
  focusVersion,
  onClearQueue,
  hasQueue,
  paste,
  dragging,
  onEscape,
  editing,
}: Pick<
  ComposerProps,
  | 'composerStore'
  | 'planToken'
  | 'goalToken'
  | 'renderGoalPopover'
  | 'onPlanCommand'
  | 'onGoalCommand'
  | 'onCompact'
  | 'swarmEnabled'
  | 'sessionStarted'
  | 'sessionName'
  | 'sessionNameSuggestion'
  | 'onRenameSession'
  | 'sessionKey'
  | 'agentPlugins'
  | 'mcp'
  | 'projectPath'
  | 'loadProjectFiles'
  | 'browserTabs'
  | 'draft'
  | 'onDraft'
  | 'hint'
  | 'onAcceptHint'
  | 'onDismissHint'
  | 'selectedSkills'
  | 'onSkills'
  | 'commands'
  | 'onOpenCommands'
  | 'focusVersion'
  | 'onClearQueue'
> & {
  disabled?: boolean
  sessionBusy?: boolean
  onError?: (message: string) => void
  hasQueue: boolean
  paste: (event: ClipboardEvent<HTMLDivElement>) => void
  dragging: boolean
  editing?: boolean
  mobile?: boolean
  placeholder?: string
  fileReferences?: FileCodeReference[]
  fileReferenceAnchors?: Record<string, number>
  onRemoveFileReference?: (id: string) => void
  onOpenFileReference?: (ref: FileCodeReference) => void
  /** Escape 未被命令补全或队列清空消费时触发，例如取消排队消息编辑。 */
  onEscape?: () => void
}) {
  const positions = useRef({ sessionKey, draft, offsets: new Map<string, number>() })
  const editorHadFocus = useRef(false)
  const wasFocusedBeforeDisable = useRef(false)
  const prevDisabled = useRef(Boolean(disabled))
  const disabledRef = useRef(Boolean(disabled))
  disabledRef.current = Boolean(disabled)
  const plugins = agentPlugins?.mentions ?? emptyPlugins
  const [pluginRevision, redrawPlugins] = useReducer((value: number) => value + 1, 0)
  const [namingSession, setNamingSession] = useState<string | null>(null)
  const naming = namingSession === (sessionKey ?? '')
  const namingOpen = useRef(false)
  namingOpen.current = naming
  const [previewRef, setPreviewRef] = useState<FileCodeReference | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [fileRefNotice, setFileRefNotice] = useState<string | undefined>(undefined)
  const previewAnchorRect = useRef<DOMRect>(new DOMRect())
  const virtualAnchorRef = useRef<{ getBoundingClientRect: () => DOMRect }>({
    getBoundingClientRect: () => previewAnchorRect.current,
  })
  const goalAnchorRect = useRef<DOMRect>(new DOMRect())
  const goalVirtualAnchorRef = useRef<ComposerGoalPopoverAnchor>({
    getBoundingClientRect: () => goalAnchorRect.current,
  })
  const openPreviewTimer = useRef<number | undefined>(undefined)
  const closePreviewTimer = useRef<number | undefined>(undefined)
  const flashTimer = useRef<number | undefined>(undefined)
  const noticeTimer = useRef<number | undefined>(undefined)
  const fileRefsByIdRef = useRef(new Map<string, FileCodeReference>())
  const fileRefsById = new Map(fileReferences.map((ref) => [ref.id, ref]))
  fileRefsByIdRef.current = fileRefsById
  useEffect(() => {
    setNamingSession(null)
    editorHadFocus.current = false
    wasFocusedBeforeDisable.current = false
  }, [sessionKey])
  useEffect(() => {
    setPreviewOpen(false)
    setPreviewRef(null)
  }, [sessionKey])
  useEffect(() => {
    if (previewRef && !fileRefsById.has(previewRef.id)) {
      setPreviewOpen(false)
      setPreviewRef(null)
    }
  }, [fileReferences])
  useEffect(
    () => () => {
      if (openPreviewTimer.current) window.clearTimeout(openPreviewTimer.current)
      if (closePreviewTimer.current) window.clearTimeout(closePreviewTimer.current)
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    },
    [],
  )
  useEffect(() => {
    if (!sessionStarted || sessionBusy) setNamingSession(null)
  }, [sessionStarted, sessionBusy])
  const {
    editor,
    matches,
    commandCompletion,
    fileCompletion,
    showFiles,
    browserTabMatches,
    fileMatches,
    fileQuery,
    fileError,
    mcpStatus,
    filesLoading,
    completeFile,
    completeBrowserTab,
    replaceFileQuery,
    skillCompletion,
    commandQuery,
    suggestionIndex,
    completeItem,
    keyDown,
    setDraftCaret,
    updateCaret,
    setSuggestionsOpen,
  } = useCommandCompletion({
    mobile,
    composerStore,
    onPlanCommand,
    onGoalCommand,
    onCompact,
    swarmEnabled,
    onNameCommand: onRenameSession
      ? () => {
          if (sessionBusy) {
            onError?.('Pi 正在运行或切换，请等待完成后重试')
            return
          }
          setNamingSession(sessionKey ?? '')
        }
      : undefined,
    sessionStarted,
    projectPath,
    loadProjectFiles,
    browserTabs,
    draft,
    onDraft,
    hint,
    onAcceptHint,
    onDismissHint,
    onSkills,
    selectedSkills,
    agentPlugins,
    mcp,
    onPluginPosition: (id, offset) => {
      positions.current.offsets.set(id, offset)
      composerStore?.setPluginAnchors(Object.fromEntries(positions.current.offsets))
    },
    commands,
    focusVersion,
    onClearQueue,
    hasQueue,
    editing,
  })
  useEffect(() => {
    if (commandCompletion) onOpenCommands()
  }, [commandCompletion, skillCompletion, sessionKey, projectPath, onOpenCommands])

  const composing = useRef(false)
  const nativeEdit = useRef(false)
  const pluginOptions = useRef(plugins)
  pluginOptions.current = plugins
  const swarmEnabledRef = useRef(swarmEnabled)
  swarmEnabledRef.current = swarmEnabled
  const modeTokens: ComposerModeTokens | undefined = !mobile
    ? {
        plan: Boolean(planToken),
        goal: goalToken?.status === 'draft' ? goalToken : undefined,
      }
    : undefined
  const modeTokensRef = useRef(modeTokens)
  modeTokensRef.current = modeTokens

  function acceptInput() {
    const element = editor.current
    if (!element || composing.current || nativeEdit.current) return
    const text = readEditorText(element)
    movePluginPositions(positions.current.offsets, positions.current.draft, text)
    positions.current.draft = text
    const presentPlugins = editorPluginPositions(element)
    for (const [id, offset] of presentPlugins) positions.current.offsets.set(id, offset)
    if (plugins.some((plugin) => !presentPlugins.has(plugin.id))) {
      if (!disabled && agentPlugins && !agentPlugins.disabledReason)
        void agentPlugins.change(
          agentPlugins.selected
            .filter((plugin) => !plugins.some((mention) => mention.id === plugin.id && !presentPlugins.has(plugin.id)))
            .map((plugin) => plugin.id),
        )
      redrawPlugins()
    }
    const skills = [...element.querySelectorAll<HTMLElement>('[data-skill-token]')].flatMap((token) => {
      const skill = [...selectedSkills, ...commands].find(
        (entry) =>
          (entry.resourceId ?? entry.name) === token.dataset.skillToken &&
          (token.dataset.skillRevision === undefined || (entry.resourceRevision ?? '') === token.dataset.skillRevision),
      )
      return skill ? [skill] : []
    })
    if (
      !composerStore &&
      (skills.length !== selectedSkills.length || skills.some((skill, index) => skill !== selectedSkills[index]))
    )
      onSkills(skills)
    const currentFileRefs = composerStore ? composerStore.getSnapshot().fileReferences : fileReferences
    const presentFileRefs = editorFileRefPositions(element)
    const remainingFileRefs = currentFileRefs.filter((ref) => presentFileRefs.has(ref.id))
    const fileRefsChanged = remainingFileRefs.length !== currentFileRefs.length
    const nextFileRefAnchors = Object.fromEntries(presentFileRefs)
    if (fileRefsChanged && !composerStore && onRemoveFileReference) {
      for (const ref of currentFileRefs) {
        if (!presentFileRefs.has(ref.id)) onRemoveFileReference(ref.id)
      }
    }
    if (composerStore)
      composerStore.patch({
        draft: text,
        selectedSkills:
          skills.length === selectedSkills.length && skills.every((skill, index) => skill === selectedSkills[index])
            ? selectedSkills
            : skills,
        pluginAnchors: Object.fromEntries(presentPlugins),
        ...(fileRefsChanged ? { fileReferences: remainingFileRefs } : {}),
        fileReferenceAnchors: nextFileRefAnchors,
      })
    else onDraft(text)
    composerStore?.setSelection(editorSelection(element))
    const caret = editorCaret(element)
    setDraftCaret(caret)
    if (namingOpen.current && completionQuery(text, caret, { swarmEnabled })?.kind === 'command') setNamingSession(null)
    setSuggestionsOpen(true)
  }

  useLayoutEffect(() => {
    const element = editor.current
    if (!element || composing.current) return
    if (positions.current.sessionKey !== sessionKey) positions.current = { sessionKey, draft, offsets: new Map() }
    if (composerStore) positions.current.offsets = new Map(Object.entries(composerStore.getSnapshot().pluginAnchors))
    else movePluginPositions(positions.current.offsets, positions.current.draft, draft)
    const snapshotFileRefs = composerStore ? composerStore.getSnapshot().fileReferences : fileReferences
    const snapshotFileRefAnchors = composerStore
      ? composerStore.getSnapshot().fileReferenceAnchors
      : fileReferenceAnchors
    const value: ComposerDraftData = {
      draft,
      selectedSkills,
      pluginMentions: plugins.map((plugin) => plugin.id),
      pluginAnchors: Object.fromEntries(positions.current.offsets),
      fileReferences: snapshotFileRefs,
      fileReferenceAnchors: snapshotFileRefAnchors,
      attachments: [],
      queueMode: 'followUp',
    }
    positions.current.draft = draft
    const pendingFocus = composerStore?.consumePendingFocusSelection() ?? null
    if (editorMatchesDraft(element, value, swarmEnabled, modeTokens)) {
      if (pendingFocus) {
        element.focus()
        setEditorSelection(element, pendingFocus)
      }
      return
    }
    const focused = document.activeElement === element
    const caret = focused ? editorCaret(element) : 0
    const existingSelection = focused && composerStore ? composerStore.getSnapshot().selection : null
    element.replaceChildren(...editorDraftNodes(value, plugins, swarmEnabled, modeTokens))
    if (pendingFocus) {
      element.focus()
      setEditorSelection(element, pendingFocus)
    } else if (focused && !disabledRef.current) {
      if (document.activeElement !== element) element.focus({ preventScroll: true })
      if (existingSelection) setEditorSelection(element, existingSelection)
      else setEditorCaret(element, Math.min(caret, draft.length))
    }
  }, [
    draft,
    selectedSkills,
    plugins,
    fileReferences,
    fileReferenceAnchors,
    sessionKey,
    pluginRevision,
    swarmEnabled,
    mobile,
    Boolean(planToken),
    goalToken?.id,
    goalToken?.status,
    goalToken?.objective,
    goalToken?.open,
    editor,
    composerStore,
  ])

  useLayoutEffect(() => {
    if (mobile || !goalToken?.open || goalToken.status === 'draft') return
    const el = editor.current?.querySelector<HTMLElement>('[data-goal-token]')
    if (el) goalAnchorRect.current = el.getBoundingClientRect()
  }, [mobile, goalToken?.open, goalToken?.id, goalToken?.status, draft, editor])

  // 原生监听 focusin/focusout（React 合成 onBlur 在 contenteditable 切换时可能滞后或漏报）。
  useEffect(() => {
    const element = editor.current
    if (!element) return
    editorHadFocus.current = document.activeElement === element
    const handleFocusIn = () => {
      editorHadFocus.current = true
      wasFocusedBeforeDisable.current = false
    }
    const handleFocusOut = () => {
      if (!mobile && (disabledRef.current || element.getAttribute('contenteditable') === 'false')) {
        wasFocusedBeforeDisable.current = true
      } else {
        editorHadFocus.current = false
        wasFocusedBeforeDisable.current = false
      }
    }
    element.addEventListener('focusin', handleFocusIn)
    element.addEventListener('focusout', handleFocusOut)
    return () => {
      element.removeEventListener('focusin', handleFocusIn)
      element.removeEventListener('focusout', handleFocusOut)
    }
  }, [editor, sessionKey, mobile])

  // 异步切换模式（如 /plan、/goal）期间编辑器会临时变为 contenteditable="false" 强制失焦到 BODY；
  // 恢复可编辑后若用户未将焦点移到其他控件，桌面端自动归还焦点与光标。
  useLayoutEffect(() => {
    const wasDisabled = prevDisabled.current
    const isDisabled = Boolean(disabled)
    prevDisabled.current = isDisabled
    if (!wasDisabled && isDisabled) {
      if (!mobile && (editorHadFocus.current || document.activeElement === editor.current)) {
        wasFocusedBeforeDisable.current = true
      }
      return
    }
    if (!wasDisabled || isDisabled || !wasFocusedBeforeDisable.current) return
    wasFocusedBeforeDisable.current = false
    if (mobile) return
    const element = editor.current
    if (!element?.isConnected) return
    if (
      document.activeElement !== document.body &&
      document.activeElement !== null &&
      document.activeElement !== element
    )
      return
    element.focus({ preventScroll: true })
    setEditorCaret(element, draft.length)
  }, [disabled, draft, editor, mobile])

  useEffect(() => {
    if (!composerStore) return
    return composerStore.subscribeFileRefFeedback(() => {
      const { flashIds, notice } = composerStore.getFileRefFeedback()
      if (notice) {
        setFileRefNotice(notice)
        if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
        noticeTimer.current = window.setTimeout(setFileRefNotice, 1800, undefined)
      }
      if (!flashIds.length || !editor.current) return
      const elements: HTMLElement[] = []
      for (const id of flashIds) {
        const el = editor.current.querySelector<HTMLElement>(`[data-file-ref-id="${CSS.escape(id)}"]`)
        if (el) {
          el.dataset.fileRefFlash = 'true'
          elements.push(el)
        }
      }
      if (elements.length) {
        if (flashTimer.current) window.clearTimeout(flashTimer.current)
        flashTimer.current = window.setTimeout(() => {
          for (const el of elements) delete el.dataset.fileRefFlash
        }, 700)
      }
    })
  }, [composerStore, editor])

  useLayoutEffect(() => {
    if (!composerStore) return
    const bound = {
      focus: (selection?: { anchor: number; focus: number }) => {
        if (!editor.current || composing.current) return
        editor.current.focus()
        const target = selection ?? composerStore.getSnapshot().selection
        if (target) setEditorSelection(editor.current, target)
      },
      applyEdit: (next: ComposerDraftData, selection?: { anchor: number; focus: number }) => {
        const element = editor.current
        if (
          !element?.isConnected ||
          composing.current ||
          nativeEdit.current ||
          element.getAttribute('contenteditable') === 'false'
        )
          throw new Error('当前输入框不可执行编辑事务')
        if (!element.getClientRects().length) return selection ?? composerStore.getSnapshot().selection
        nativeEdit.current = true
        try {
          return applyEditorTransaction(
            element,
            composerStore.getSnapshot(),
            next,
            pluginOptions.current,
            selection,
            swarmEnabledRef.current,
            modeTokensRef.current,
          )
        } finally {
          nativeEdit.current = false
        }
      },
    }
    composerStore.editor = bound
    return () => {
      if (composerStore.editor === bound) composerStore.editor = null
    }
  }, [composerStore, editor, sessionKey])

  useEffect(() => {
    const element = editor.current
    if (!element) return
    const handleBeforeInput = (event: InputEvent) => {
      if (!mobile && !composing.current && event.inputType === 'insertParagraph') event.preventDefault()
    }
    element.addEventListener('beforeinput', handleBeforeInput)
    return () => element.removeEventListener('beforeinput', handleBeforeInput)
  }, [editor, mobile, sessionKey])

  function updateSelection() {
    if (composing.current) return
    updateCaret()
    if (editor.current) composerStore?.setSelection(editorSelection(editor.current))
  }

  function insertText(text: string) {
    const element = editor.current
    const selection = window.getSelection()
    if (!element || !selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (!element.contains(range.commonAncestorContainer)) return
    document.execCommand('insertText', false, text.replaceAll(skillMarker, ''))
    acceptInput()
  }

  function copyFileReferences(event: ClipboardEvent<HTMLDivElement>) {
    const selection = window.getSelection()
    if (!selection?.rangeCount || !editor.current?.contains(selection.getRangeAt(0).commonAncestorContainer)) return
    const contents = selection.getRangeAt(0).cloneContents()
    if (
      !contents.querySelector(
        '[data-file-token], [data-swarm-token], [data-file-ref-id], [data-plan-token], [data-goal-token]',
      )
    )
      return
    event.preventDefault()
    event.clipboardData.setData('text/plain', readClipboardText(contents, fileRefsByIdRef.current))
    if (event.type === 'cut') {
      document.execCommand('delete')
      acceptInput()
    }
  }

  function schedulePreviewOpen(target: HTMLElement, ref: FileCodeReference) {
    if (mobile) return
    if (closePreviewTimer.current) {
      window.clearTimeout(closePreviewTimer.current)
      closePreviewTimer.current = undefined
    }
    if (openPreviewTimer.current) window.clearTimeout(openPreviewTimer.current)
    previewAnchorRect.current = target.getBoundingClientRect()
    openPreviewTimer.current = window.setTimeout(() => {
      previewAnchorRect.current = target.getBoundingClientRect()
      setPreviewRef(ref)
      setPreviewOpen(true)
    }, 180)
  }

  function schedulePreviewClose() {
    if (openPreviewTimer.current) {
      window.clearTimeout(openPreviewTimer.current)
      openPreviewTimer.current = undefined
    }
    if (closePreviewTimer.current) window.clearTimeout(closePreviewTimer.current)
    closePreviewTimer.current = window.setTimeout(() => {
      setPreviewOpen(false)
    }, 140)
  }

  function handleEditorPointerOver(event: PointerEvent<HTMLDivElement>) {
    if (mobile || event.pointerType !== 'mouse') return
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-file-ref-id]') : null
    if (!target || !editor.current?.contains(target)) return
    const id = target.dataset.fileRefId
    const ref = id ? fileRefsByIdRef.current.get(id) : undefined
    if (ref) schedulePreviewOpen(target, ref)
  }

  function handleEditorPointerOut(event: PointerEvent<HTMLDivElement>) {
    if (mobile) return
    const fromPill =
      event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-file-ref-id]') : null
    if (!fromPill) return
    const nextPill =
      event.relatedTarget instanceof HTMLElement ? event.relatedTarget.closest<HTMLElement>('[data-file-ref-id]') : null
    if (nextPill === fromPill) return
    schedulePreviewClose()
  }

  function handleEditorClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target instanceof HTMLElement ? event.target : null
    if (!target || !editor.current?.contains(target)) return
    const goalEl = target.closest<HTMLElement>('[data-goal-token]')
    if (goalEl) {
      if (goalEl.dataset.goalToken !== 'draft' && goalToken?.status !== 'draft') {
        event.preventDefault()
        event.stopPropagation()
        goalAnchorRect.current = goalEl.getBoundingClientRect()
        goalToken?.onTogglePopover?.(!goalToken.open)
      }
      return
    }
    const removeEl = target.closest<HTMLElement>('[data-file-ref-remove]')
    if (removeEl) {
      event.preventDefault()
      event.stopPropagation()
      const id = removeEl.dataset.fileRefRemove
      if (id && !disabled) {
        if (previewRef?.id === id) setPreviewOpen(false)
        if (composerStore) composerStore.removeFileReference(id)
        else onRemoveFileReference?.(id)
      }
      return
    }
    const pill = target.closest<HTMLElement>('[data-file-ref-id]')
    if (!pill) return
    const id = pill.dataset.fileRefId
    const ref = id ? fileRefsByIdRef.current.get(id) : undefined
    if (ref && onOpenFileReference) {
      event.preventDefault()
      event.stopPropagation()
      setPreviewOpen(false)
      onOpenFileReference(ref)
    }
  }

  const activePreviewRef = previewRef ? (fileRefsById.get(previewRef.id) ?? previewRef) : null

  return (
    <div className="composer-editor w-full">
      {fileCompletion && (browserTabMatches.length > 0 || showFiles) && (
        <FileSuggestions
          matches={fileMatches}
          browserTabs={browserTabMatches}
          showFiles={showFiles}
          query={fileQuery ?? ''}
          loading={filesLoading}
          error={fileError}
          suggestionIndex={suggestionIndex}
          onComplete={completeFile}
          onCompleteBrowserTab={completeBrowserTab}
          onDirectory={replaceFileQuery}
        />
      )}
      {naming && onRenameSession && (
        <SessionNamePanel
          sessionName={sessionName}
          suggestion={sessionNameSuggestion}
          onRename={onRenameSession}
          onClose={() => {
            setNamingSession(null)
            editor.current?.focus()
          }}
        />
      )}
      {commandCompletion && (
        <CommandSuggestions
          matches={matches}
          mcpStatus={mcpStatus}
          skillCompletion={skillCompletion}
          commandQuery={commandQuery}
          agentPlugins={agentPlugins}
          suggestionIndex={suggestionIndex}
          onComplete={completeItem}
        />
      )}
      <div className="relative w-full">
        <div
          key={sessionKey}
          ref={editor}
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="combobox"
          aria-label="消息"
          aria-multiline="true"
          aria-autocomplete="list"
          aria-expanded={fileCompletion || commandCompletion}
          aria-controls={fileCompletion || commandCompletion ? 'composer-suggestions' : undefined}
          aria-activedescendant={
            suggestionIndex >= 0 && (browserTabMatches.length || fileMatches.length || matches.length)
              ? `composer-option-${suggestionIndex}`
              : undefined
          }
          data-placeholder={(!mobile && hint) || placeholder || '说说你的想法'}
          aria-describedby={!mobile && hint ? 'composer-next-step' : undefined}
          onInput={acceptInput}
          onCompositionStart={() => {
            composing.current = true
            setSuggestionsOpen(false)
            composerStore?.setComposing(true)
          }}
          onCompositionEnd={() => {
            composing.current = false
            composerStore?.setComposing(false)
            acceptInput()
            composerStore?.flushPendingFileReferences()
          }}
          onKeyUp={updateSelection}
          onMouseUp={updateSelection}
          onBlur={() => setSuggestionsOpen(false)}
          onClick={handleEditorClick}
          onPointerOver={handleEditorPointerOver}
          onPointerOut={handleEditorPointerOut}
          onKeyDown={(event) => {
            if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
            const caret = editor.current ? editorCaret(editor.current) : 0
            if (editor.current && (event.key === 'Backspace' || event.key === 'Delete')) {
              const atomic = adjacentAtomicToken(editor.current, event.key === 'Backspace')
              if (atomic?.kind === 'plan') {
                event.preventDefault()
                if (!disabled) planToken?.onDismissDraft?.()
                return
              }
              if (atomic?.kind === 'goal') {
                event.preventDefault()
                if (!disabled) {
                  if (atomic.element.dataset.goalToken === 'draft' || goalToken?.status === 'draft') {
                    goalToken?.onDismissDraft?.()
                  } else {
                    goalAnchorRect.current = atomic.element.getBoundingClientRect()
                    goalToken?.onTogglePopover?.(true)
                  }
                }
                return
              }
              if (atomic?.kind === 'file-ref') {
                event.preventDefault()
                const id = atomic.element.dataset.fileRefId
                if (id && !disabled) {
                  if (previewRef?.id === id) setPreviewOpen(false)
                  if (composerStore) composerStore.removeFileReference(id)
                  else onRemoveFileReference?.(id)
                }
                return
              }
              if (atomic?.kind === 'plugin') {
                event.preventDefault()
                if (!disabled && agentPlugins && !agentPlugins.disabledReason)
                  void agentPlugins.change(
                    agentPlugins.selected
                      .filter((entry) => entry.id !== atomic.element.dataset.pluginToken)
                      .map((entry) => entry.id),
                  )
                return
              }
            }
            const swarm = swarmEnabled
              ? swarmCommandTokens(draft).find((token) =>
                  event.key === 'Backspace' ? token.end === caret : event.key === 'Delete' && token.start === caret,
                )
              : undefined
            if (window.getSelection()?.isCollapsed && swarm) {
              event.preventDefault()
              onDraft(draft.slice(0, swarm.start) + draft.slice(swarm.end))
              setDraftCaret(swarm.start)
              requestAnimationFrame(() => {
                if (editor.current) setEditorCaret(editor.current, swarm.start)
              })
              return
            }
            const tokenIndex = event.key === 'Backspace' ? caret - 1 : event.key === 'Delete' ? caret : -1
            const file = composerReferences(draft).find((reference) =>
              event.key === 'Backspace' ? reference.end === caret : event.key === 'Delete' && reference.start === caret,
            )
            if (window.getSelection()?.isCollapsed && file) {
              event.preventDefault()
              onDraft(draft.slice(0, file.start) + draft.slice(file.end))
              setDraftCaret(file.start)
              requestAnimationFrame(() => {
                if (editor.current) setEditorCaret(editor.current, file.start)
              })
              return
            }
            if (window.getSelection()?.isCollapsed && tokenIndex >= 0 && draft[tokenIndex] === skillMarker) {
              event.preventDefault()
              const index = draft.slice(0, tokenIndex).split(skillMarker).length - 1
              const skills = selectedSkills.filter((_, skillIndex) => skillIndex !== index)
              const text = draft.slice(0, tokenIndex) + draft.slice(tokenIndex + 1)
              if (composerStore) composerStore.patch({ selectedSkills: skills, draft: text })
              else {
                onSkills(skills)
                onDraft(text)
              }
              setDraftCaret(tokenIndex)
              requestAnimationFrame(() => {
                if (editor.current) setEditorCaret(editor.current, tokenIndex)
              })
              return
            }
            if (event.key === 'Enter' && (event.shiftKey || mobile)) {
              event.preventDefault()
              document.execCommand('insertLineBreak')
              acceptInput()
              return
            }
            keyDown(event)
            if (!disabled && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing)
              onEscape?.()
          }}
          onPaste={(event) => {
            paste(event)
            if (event.defaultPrevented) return
            event.preventDefault()
            insertText(event.clipboardData.getData('text/plain'))
          }}
          onCopy={copyFileReferences}
          onCut={copyFileReferences}
          className={cn(
            'composer-draft w-full overflow-y-auto whitespace-pre-wrap break-words text-foreground outline-none empty:before:content-[attr(data-placeholder)]',
            mobile
              ? 'min-h-[30px] max-h-[min(180px,28dvh)] px-0 py-0 text-base leading-6 empty:before:text-muted-foreground/70'
              : 'min-h-6 max-h-[180px] px-0 py-0 text-sm leading-[1.5] tracking-normal empty:before:text-muted-foreground/55',
            !mobile && hint && 'ui-clear-end-tab',
          )}
        />
        {!mobile && hint && (
          <>
            <span id="composer-next-step" className="sr-only">
              按 Tab 填入：{hint}
            </span>
            <span
              aria-hidden
              className="pointer-events-none absolute top-1 right-1 rounded border border-border/70 px-1 text-[10px] leading-4 text-muted-foreground/70"
            >
              Tab
            </span>
          </>
        )}
      </div>
      {fileRefNotice && (
        <span role="status" className="sr-only">
          {fileRefNotice}
        </span>
      )}
      {!mobile && goalToken && goalToken.status !== 'draft' && renderGoalPopover?.(goalVirtualAnchorRef)}
      {!mobile && (
        <Popover open={previewOpen && Boolean(activePreviewRef)} onOpenChange={setPreviewOpen}>
          <PopoverAnchor virtualRef={virtualAnchorRef} />
          <PopoverContent
            side="top"
            align="start"
            collisionPadding={12}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onPointerEnter={() => {
              if (closePreviewTimer.current) {
                window.clearTimeout(closePreviewTimer.current)
                closePreviewTimer.current = undefined
              }
            }}
            onPointerLeave={schedulePreviewClose}
            className="w-80 max-w-[calc(100vw-32px)] rounded-xl p-2.5 text-[length:var(--text-chrome-sm)]"
          >
            {activePreviewRef && (
              <div className="flex flex-col gap-2">
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-foreground">
                    {formatFileReferenceFullLabel(activePreviewRef)}
                  </span>
                  {(activePreviewRef.dirty || activePreviewRef.truncated) && (
                    <span className="shrink-0 rounded bg-secondary px-1 py-0.5 text-[10px] text-muted-foreground">
                      {activePreviewRef.dirty ? '未保存' : '已截断'}
                    </span>
                  )}
                </div>
                {activePreviewRef.snippet ? (
                  <pre className="max-h-44 overflow-auto rounded-md border border-border/70 bg-secondary/40 p-2 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre">
                    {activePreviewRef.snippet}
                  </pre>
                ) : (
                  <p className="text-[11px] text-muted-foreground">无代码片段预览</p>
                )}
                <div className="flex items-center justify-end gap-1 pt-1">
                  {onOpenFileReference && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px]"
                      onClick={() => {
                        setPreviewOpen(false)
                        onOpenFileReference(activePreviewRef)
                      }}
                    >
                      <ExternalLink className="size-3" aria-hidden="true" />
                      跳到文件
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 gap-1 px-2 text-[11px]"
                    onClick={() => {
                      void navigator.clipboard.writeText(formatFileReferenceClipboardText(activePreviewRef))
                      setFileRefNotice('已复制引用位置')
                      setPreviewOpen(false)
                    }}
                  >
                    <Copy className="size-3" aria-hidden="true" />
                    复制位置
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    className="h-6 gap-1 px-2 text-[11px] text-destructive hover:text-destructive"
                    onClick={() => {
                      const id = activePreviewRef.id
                      setPreviewOpen(false)
                      if (composerStore) composerStore.removeFileReference(id)
                      else onRemoveFileReference?.(id)
                    }}
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                    移除
                  </Button>
                </div>
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/10 text-xs font-medium text-primary">
          <ImagePlus className="size-4 mr-2" />
          松开以附加图片
        </div>
      )}
    </div>
  )
}
