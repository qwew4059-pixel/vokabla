import { browser } from 'wxt/browser'
import { VocabError } from '../../lib/errors'
import { formatEntryMarkdown } from '../../lib/markdown'
import { buildPracticeIds, keepPracticeEncounter } from '../../lib/practice'
import {
  addEntry,
  applyOp,
  loadEntries,
  type EditOutcome,
  type RemoveEncounterOutcome,
  type RemoveOutcome,
  type StorageOp,
  type StorageOutcome,
  type ToggleOutcome,
} from '../../lib/storage'
import {
  MAX_CONTEXT_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_WORD_LENGTH,
  STORAGE_KEY,
  cleanContext,
  countByStatus,
  entryLastActivity,
  filterEntries,
  formatAge,
  latestEncounter,
  parseManualSource,
  readEntries,
  sentenceCount,
  sourceHost,
  splitContext,
  type EditEntryDraft,
  type Encounter,
  type EntryDraft,
  type EntryFilter,
  type SaveResult,
  type VocabEntry,
} from '../../lib/vocab'
import './style.css'

const SVG_NS = 'http://www.w3.org/2000/svg'

function $<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`Vokabla: Element ${selector} fehlt.`)
  return element
}

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(SVG_NS, 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}

function kbd(label: string): HTMLElement {
  const element = document.createElement('kbd')
  element.textContent = label
  return element
}

function button(
  label: string,
  action: string,
  className: string,
  type: 'button' | 'submit' = 'button',
): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = type
  element.className = className
  element.dataset.action = action
  element.textContent = label
  return element
}

const topbar = $<HTMLElement>('#topbar')
const addOpen = $<HTMLButtonElement>('#add-open')
const practiceOpen = $<HTMLButtonElement>('#practice-open')
const practiceCount = $<HTMLElement>('#practice-count')
const backupOpen = $<HTMLButtonElement>('#backup-open')
const loadingSection = $<HTMLElement>('#loading')
const errorState = $<HTMLElement>('#error-state')
const retryLoad = $<HTMLButtonElement>('#retry-load')
const library = $<HTMLElement>('#library')
const search = $<HTMLInputElement>('#search')
const clearSearch = $<HTMLButtonElement>('#clear-search')
const resultInfo = $<HTMLElement>('#result-info')
const list = $<HTMLUListElement>('#words')
const listWrap = $<HTMLElement>('.list-wrap')
const noResults = $<HTMLElement>('#no-results')
const resetFilters = $<HTMLButtonElement>('#reset-filters')
const practiceSection = $<HTMLElement>('#practice')
const practiceProgress = $<HTMLElement>('#practice-progress')
const practiceBarFill = $<HTMLElement>('#practice-bar-fill')
const practiceExit = $<HTMLButtonElement>('#practice-exit')
const practiceBody = $<HTMLElement>('#practice-body')
const empty = $<HTMLElement>('#empty')
const emptyAdd = $<HTMLButtonElement>('#empty-add')
const emptyBackup = $<HTMLButtonElement>('#empty-backup')
const addSection = $<HTMLElement>('#add-view')
const addForm = $<HTMLFormElement>('#add-form')
const addWord = $<HTMLInputElement>('#add-word')
const addContext = $<HTMLTextAreaElement>('#add-context')
const addSource = $<HTMLInputElement>('#add-source')
const addNote = $<HTMLTextAreaElement>('#add-note')
const addNoteCount = $<HTMLElement>('#add-note-count')
const addError = $<HTMLElement>('#add-error')
const addSubmit = $<HTMLButtonElement>('#add-submit')
const addCancel = $<HTMLButtonElement>('#add-cancel')
const toast = $<HTMLElement>('#toast')
const toastText = $<HTMLElement>('#toast-text')
const toastAction = $<HTMLButtonElement>('#toast-action')
const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tab')]

const tabCounts = new Map<EntryFilter, HTMLElement>()
for (const element of document.querySelectorAll<HTMLElement>('[data-count]')) {
  tabCounts.set(element.dataset.count as EntryFilter, element)
}

type LoadState = 'loading' | 'ready' | 'error'
type View = 'library' | 'practice' | 'add'

type EditState = {
  id: string
  word: string
  note: string
  context: string
  error: string
  saving: boolean
}

type PracticeState = {
  ids: string[]
  index: number
  revealed: boolean
  known: number
  open: number
  /** Frozen for the current question so question and reveal match. */
  encounter: Encounter | null
}

let entries: VocabEntry[] = []
let query = ''
let filter: EntryFilter = 'all'
let loadState: LoadState = 'loading'
let view: View = 'library'
let expandedIds = new Set<string>()
let editing: EditState | null = null
let practice: PracticeState | null = null
let practiceBusy = false
let practiceToken = 0
let pendingWrites = 0
let writeQueued = false
let addSaving = false
let addTrigger: HTMLElement | null = null

/* ---------------------------------------------------------------- focus -- */

type FocusSnapshot =
  | { kind: 'control'; id: string }
  | {
      kind: 'card'
      cardId: string
      action: string
      encounterId?: string
      index: number
    }
  | { kind: 'field'; cardId: string; field: string; index: number }
  | null

function cardIndexOf(card: HTMLElement): number {
  return [...list.querySelectorAll<HTMLElement>('.word-card')].indexOf(card)
}

function cardActionButton(
  card: HTMLElement,
  action: string,
  encounterId?: string,
): HTMLElement | null {
  if (encounterId) {
    const specific = card.querySelector<HTMLElement>(
      `[data-action="${CSS.escape(action)}"][data-encounter-id="${CSS.escape(encounterId)}"]`,
    )
    if (specific) return specific
  }
  return card.querySelector<HTMLElement>(
    `[data-action="${CSS.escape(action)}"]`,
  )
}

function preferredCardButton(
  card: HTMLElement,
  preferred: string,
): HTMLElement | null {
  return (
    cardActionButton(card, preferred) ??
    cardActionButton(card, 'edit') ??
    cardActionButton(card, 'expand') ??
    card.querySelector<HTMLElement>('button[data-action]')
  )
}

function snapshotFocus(): FocusSnapshot {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return null
  const card = active.closest<HTMLElement>('.word-card')
  const cardId = card?.dataset.id
  if (card && cardId) {
    const index = cardIndexOf(card)
    if (active.dataset.field) {
      return { kind: 'field', cardId, field: active.dataset.field, index }
    }
    const action = active.dataset.action
    if (action) {
      return {
        kind: 'card',
        cardId,
        action,
        encounterId: active.dataset.encounterId,
        index,
      }
    }
  }
  if (active.id) return { kind: 'control', id: active.id }
  return null
}

function restoreFocus(snapshot: FocusSnapshot): void {
  if (!snapshot) return
  if (snapshot.kind === 'control') {
    const control = document.getElementById(snapshot.id)
    if (control instanceof HTMLElement && control.offsetParent !== null) {
      control.focus({ preventScroll: true })
    }
    return
  }

  const sameCard = list.querySelector<HTMLElement>(
    `.word-card[data-id="${CSS.escape(snapshot.cardId)}"]`,
  )
  if (sameCard) {
    if (snapshot.kind === 'field') {
      const field = sameCard.querySelector<HTMLElement>(
        `[data-field="${CSS.escape(snapshot.field)}"]`,
      )
      if (field) {
        field.focus({ preventScroll: true })
        return
      }
    } else {
      const sameButton = cardActionButton(
        sameCard,
        snapshot.action,
        snapshot.encounterId,
      )
      if (sameButton) {
        sameButton.focus({ preventScroll: true })
        return
      }
    }
    const fallback = preferredCardButton(sameCard, 'edit')
    if (fallback) {
      fallback.focus({ preventScroll: true })
      return
    }
  }

  const cards = [...list.querySelectorAll<HTMLElement>('.word-card')]
  if (cards.length === 0) {
    if (loadState === 'ready' && view === 'library' && !library.hidden) {
      if (noResults.offsetParent !== null) resetFilters.focus({ preventScroll: true })
      else if (search.offsetParent !== null) search.focus({ preventScroll: true })
      else empty.focus({ preventScroll: true })
    }
    return
  }

  const at = cards[Math.min(snapshot.index, cards.length - 1)]!
  const next =
    snapshot.kind === 'card'
      ? (cardActionButton(at, snapshot.action, snapshot.encounterId) ??
        preferredCardButton(at, 'edit'))
      : preferredCardButton(at, 'edit')
  next?.focus({ preventScroll: true })
}

function focusCardAction(cardId: string, action: string): void {
  const card = list.querySelector<HTMLElement>(
    `.word-card[data-id="${CSS.escape(cardId)}"]`,
  )
  if (!card) return
  const target =
    cardActionButton(card, action) ?? preferredCardButton(card, 'edit')
  target?.focus({ preventScroll: true })
}

function focusEditField(field: 'word' | 'note' | 'context'): void {
  if (!editing) return
  const card = list.querySelector<HTMLElement>(
    `.word-card[data-id="${CSS.escape(editing.id)}"]`,
  )
  const target =
    card?.querySelector<HTMLElement>(`[data-field="${field}"]`) ??
    card?.querySelector<HTMLElement>('[data-field="word"]')
  target?.focus()
}

function hasNoFocus(): boolean {
  const active = document.activeElement
  return (
    !active || active === document.body || active === document.documentElement
  )
}

/* ---------------------------------------------------------------- toast -- */

let toastTimer: number | undefined
let toastRemaining = 0
let toastDeadline = 0
let toastHovered = false
let toastFocused = false
let toastRun: (() => unknown) | null = null

function hideToast(): void {
  window.clearTimeout(toastTimer)
  toastTimer = undefined
  toastDeadline = 0
  toastRemaining = 0
  toastHovered = false
  toastFocused = false
  toast.hidden = true
  toastRun = null
  toastAction.hidden = true
}

function pauseToast(): void {
  if (toast.hidden) return
  window.clearTimeout(toastTimer)
  toastTimer = undefined
  if (toastDeadline > 0) {
    toastRemaining = Math.max(0, toastDeadline - Date.now())
    toastDeadline = 0
  }
}

function scheduleToastHide(): void {
  window.clearTimeout(toastTimer)
  toastTimer = undefined
  if (toast.hidden || toastHovered || toastFocused) return
  if (toastRemaining <= 0) {
    hideToast()
    return
  }
  toastDeadline = Date.now() + toastRemaining
  toastTimer = window.setTimeout(hideToast, toastRemaining)
}

function showToast(
  message: string,
  action?: { label: string; run: () => unknown },
): void {
  const focusWasInToast = toast.contains(document.activeElement)
  window.clearTimeout(toastTimer)
  toastTimer = undefined
  toastText.textContent = message
  toastRun = action ? action.run : null
  toastAction.hidden = !action
  if (action) toastAction.textContent = action.label
  toast.hidden = false
  toast.style.animation = 'none'
  void toast.offsetWidth
  toast.style.animation = ''
  toastHovered = toast.matches(':hover')
  toastFocused = toast.contains(document.activeElement)
  if (focusWasInToast) {
    if (action) toastAction.focus({ preventScroll: true })
    else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }
  toastRemaining = action ? 10_000 : 3_200
  toastDeadline = 0
  scheduleToastHide()
}

function runToastAction(): void {
  const run = toastRun
  hideToast()
  if (run) void run()
}

/* ------------------------------------------------------------ storage io -- */

function storageErrorMessage(error: unknown, fallback: string): string {
  return error instanceof VocabError ? error.message : fallback
}

async function runWrite<T>(write: () => Promise<T>): Promise<T> {
  pendingWrites += 1
  try {
    return await write()
  } finally {
    pendingWrites -= 1
    if (pendingWrites === 0 && writeQueued) {
      writeQueued = false
      window.setTimeout(() => void syncFromStorage(), 0)
    }
  }
}

async function executeOp<T>(op: StorageOp): Promise<StorageOutcome<T>> {
  const outcome = await runWrite(() => applyOp<T>(op))
  entries = outcome.entries
  return outcome
}

async function executeAdd(draft: EntryDraft): Promise<SaveResult> {
  const result = await runWrite(() => addEntry(draft))
  entries = result.entries
  return result
}

async function runOp<T>(
  op: StorageOp,
  failureMessage: string,
  options: { rerender?: boolean } = {},
): Promise<StorageOutcome<T> | null> {
  try {
    const outcome = await executeOp<T>(op)
    if (options.rerender !== false) renderAll()
    return outcome
  } catch (error) {
    console.error('Vokabla: Speichern fehlgeschlagen.', error)
    showToast(storageErrorMessage(error, failureMessage))
    void syncFromStorage()
    return null
  }
}

async function syncFromStorage(
  options: { showLoading?: boolean } = {},
): Promise<void> {
  if (options.showLoading) {
    loadState = 'loading'
    renderAll()
  }
  try {
    entries = await loadEntries()
    loadState = 'ready'
    renderAll()
  } catch (error) {
    console.error('Vokabla: Wörterbuch konnte nicht geladen werden.', error)
    loadState = 'error'
    renderAll()
  }
}

/* -------------------------------------------------------------- builders -- */

function appendHighlighted(
  target: HTMLElement,
  context: string,
  word: string,
): void {
  const parts = splitContext(context, word)
  if (!parts) {
    target.textContent = context
    return
  }
  const mark = document.createElement('mark')
  mark.textContent = parts.match
  target.append(
    document.createTextNode(parts.before),
    mark,
    document.createTextNode(parts.after),
  )
}

function appendSourceInfo(
  container: HTMLElement,
  encounter: Encounter,
  preferTitle: boolean,
): void {
  const host = sourceHost(encounter.sourceUrl)
  const title = encounter.sourceTitle
  const primary =
    (preferTitle ? title || host : host || title) || ''

  if (encounter.sourceUrl) {
    const link = document.createElement('a')
    link.className = 'source-link'
    link.href = encounter.sourceUrl
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.title = title || host || 'Quelle öffnen'
    const text = document.createElement('span')
    text.className = 'source-text'
    text.textContent = primary || 'Quelle öffnen'
    link.append(text, icon('external'))
    container.append(link)
    if (preferTitle && host && title && title !== host) {
      const hostLabel = document.createElement('span')
      hostLabel.className = 'source-host'
      hostLabel.textContent = `· ${host}`
      container.append(hostLabel)
    }
    return
  }

  const fallback = document.createElement('span')
  fallback.className = 'detail-nosource'
  fallback.textContent =
    primary || (preferTitle ? 'Keine Quelle gespeichert.' : 'Ohne Quelle')
  container.append(fallback)
}

function createField(
  id: string,
  labelText: string,
  control: HTMLElement,
): HTMLDivElement {
  const field = document.createElement('div')
  field.className = 'field'
  const label = document.createElement('label')
  label.htmlFor = id
  label.textContent = labelText
  field.append(label, control)
  return field
}

function buildEditForm(
  entry: VocabEntry,
  index: number,
): HTMLFormElement {
  const form = document.createElement('form')
  form.className = 'edit-form'
  form.noValidate = true
  const base = `edit-${index}`
  const draft: EditState = editing ?? {
    id: entry.id,
    word: entry.word,
    note: entry.note,
    context: latestEncounter(entry)?.context ?? '',
    error: '',
    saving: false,
  }
  const errorId = `${base}-error`

  const wordInput = document.createElement('input')
  wordInput.type = 'text'
  wordInput.id = `${base}-word`
  wordInput.dataset.field = 'word'
  wordInput.value = draft.word
  wordInput.maxLength = MAX_WORD_LENGTH
  wordInput.autocomplete = 'off'
  wordInput.spellcheck = false
  if (draft.error) wordInput.setAttribute('aria-describedby', errorId)
  form.append(createField(wordInput.id, 'Wort oder kurze Wendung', wordInput))

  let contextInput: HTMLTextAreaElement | null = null
  if (entry.encounters.length > 0) {
    contextInput = document.createElement('textarea')
    contextInput.id = `${base}-context`
    contextInput.dataset.field = 'context'
    contextInput.rows = 3
    contextInput.maxLength = MAX_CONTEXT_LENGTH
    contextInput.value = draft.context
    contextInput.placeholder = 'Der Satz, in dem das Wort vorkommt'
    if (draft.error) contextInput.setAttribute('aria-describedby', errorId)
    form.append(createField(contextInput.id, 'Neuester Satz', contextInput))
  }

  const noteInput = document.createElement('textarea')
  noteInput.id = `${base}-note`
  noteInput.dataset.field = 'note'
  noteInput.rows = 3
  noteInput.maxLength = MAX_NOTE_LENGTH
  noteInput.value = draft.note
  noteInput.placeholder = 'Was bedeutet das Wort für dich?'
  if (draft.error) noteInput.setAttribute('aria-describedby', errorId)
  const noteField = createField(noteInput.id, 'Notiz', noteInput)
  const fieldFoot = document.createElement('div')
  fieldFoot.className = 'field-foot'
  const optional = document.createElement('span')
  optional.textContent = 'optional'
  const counter = document.createElement('span')
  counter.className = 'note-count'
  counter.dataset.noteCount = ''
  counter.textContent = `${draft.note.length}/${MAX_NOTE_LENGTH}`
  fieldFoot.append(optional, counter)
  noteField.append(fieldFoot)
  form.append(noteField)

  const error = document.createElement('p')
  error.className = 'form-error'
  error.id = errorId
  error.setAttribute('role', 'alert')
  error.hidden = !draft.error
  error.textContent = draft.error
  form.append(error)

  const actions = document.createElement('div')
  actions.className = 'form-actions'
  const save = button('Speichern', 'edit-save', 'button-primary', 'submit')
  save.disabled = draft.saving
  const cancel = button('Abbrechen', 'edit-cancel', 'button-quiet')
  cancel.disabled = draft.saving
  actions.append(save, cancel)
  form.append(actions)
  return form
}

function fillDetail(
  detail: HTMLElement,
  entry: VocabEntry,
  wordId: string,
): void {
  const latest = latestEncounter(entry)

  const sourceBlock = document.createElement('div')
  sourceBlock.className = 'detail-block'
  const sourceLabel = document.createElement('p')
  sourceLabel.className = 'detail-label'
  sourceLabel.textContent = 'Quelle'
  const sourceLine = document.createElement('p')
  sourceLine.className = 'detail-source'
  if (latest) {
    appendSourceInfo(sourceLine, latest, true)
    sourceBlock.append(sourceLabel, sourceLine)
  } else {
    const none = document.createElement('p')
    none.className = 'detail-nosource'
    none.textContent = 'Keine Quelle gespeichert.'
    sourceBlock.append(sourceLabel, none)
  }
  detail.append(sourceBlock)

  const noteBlock = document.createElement('div')
  noteBlock.className = 'detail-block'
  const noteLabel = document.createElement('p')
  noteLabel.className = 'detail-label'
  noteLabel.textContent = 'Notiz'
  if (entry.note) {
    const noteText = document.createElement('p')
    noteText.className = 'note-text'
    noteText.textContent = entry.note
    noteBlock.append(noteLabel, noteText)
  } else {
    const addNote = button('Notiz hinzufügen', 'note-add', 'note-add')
    addNote.setAttribute('aria-describedby', wordId)
    noteBlock.append(noteLabel, addNote)
  }
  detail.append(noteBlock)

  const older = entry.encounters.slice(1)
  if (older.length > 0) {
    const block = document.createElement('div')
    block.className = 'detail-block'
    const label = document.createElement('p')
    label.className = 'detail-label'
    label.textContent = `Weitere Belege (${older.length})`
    const items = document.createElement('ul')
    items.className = 'encounters'
    for (const encounter of older) {
      const item = document.createElement('li')
      item.className = 'encounter-item'

      const context = document.createElement('p')
      context.className = 'encounter-context'
      if (encounter.context) {
        appendHighlighted(context, encounter.context, entry.word)
      } else {
        context.classList.add('is-empty')
        context.textContent = 'Ohne Satz gespeichert.'
      }

      const foot = document.createElement('div')
      foot.className = 'encounter-foot'
      const meta = document.createElement('p')
      meta.className = 'encounter-meta'
      appendSourceInfo(meta, encounter, false)
      const dot = document.createElement('span')
      dot.className = 'meta-dot'
      dot.setAttribute('aria-hidden', 'true')
      dot.textContent = '·'
      const time = document.createElement('span')
      time.className = 'meta-time'
      time.dataset.savedAt = String(encounter.savedAt)
      time.textContent = formatAge(encounter.savedAt)
      meta.append(dot, time)

      const remove = button(
        'Entfernen',
        'remove-encounter',
        'text-action subtle',
      )
      remove.dataset.encounterId = encounter.id
      remove.setAttribute('aria-describedby', wordId)
      remove.title = 'Beleg entfernen'
      foot.append(meta, remove)
      item.append(context, foot)
      items.append(item)
    }
    block.append(label, items)
    detail.append(block)
  }

  const actions = document.createElement('div')
  actions.className = 'detail-actions'
  const copy = button('Kopieren', 'copy', 'text-button')
  copy.setAttribute('aria-describedby', wordId)
  copy.title = 'Wort, Sätze, Notiz und Quelle als Text kopieren'
  const edit = button('Bearbeiten', 'edit', 'text-button')
  edit.setAttribute('aria-describedby', wordId)
  actions.append(copy, edit)
  detail.append(actions)
}

function buildCard(entry: VocabEntry, index: number): HTMLLIElement {
  const expanded = expandedIds.has(entry.id)
  const isKnown = entry.status === 'known'
  const latest = latestEncounter(entry)
  const item = document.createElement('li')
  item.className = 'word-card'
  if (isKnown) item.classList.add('is-known')
  if (expanded) item.classList.add('is-expanded')
  item.dataset.id = entry.id

  const wordId = `word-title-${index}`
  const detailId = `entry-detail-${index}`

  const head = document.createElement('button')
  head.type = 'button'
  head.className = 'word-head'
  head.dataset.action = 'expand'
  head.setAttribute('aria-expanded', String(expanded))
  head.setAttribute('aria-controls', detailId)
  const title = document.createElement('span')
  title.className = 'word-title'
  title.id = wordId
  title.textContent = entry.word
  const chevron = icon('chevron')
  chevron.classList.add('word-chevron')
  head.append(title, chevron)

  const context = document.createElement('p')
  context.className = 'context'
  if (latest?.context) {
    appendHighlighted(context, latest.context, entry.word)
  } else {
    context.classList.add('is-empty')
    context.textContent = 'Ohne Satz gespeichert.'
  }

  const foot = document.createElement('div')
  foot.className = 'entry-foot'
  const meta = document.createElement('p')
  meta.className = 'meta'
  const host = latest ? sourceHost(latest.sourceUrl) : ''
  const metaSource = latest ? host || latest.sourceTitle : ''
  if (metaSource) {
    const source = document.createElement('span')
    source.className = 'meta-source'
    source.textContent = metaSource
    if (latest?.sourceTitle) source.title = latest.sourceTitle
    const dot = document.createElement('span')
    dot.className = 'meta-dot'
    dot.setAttribute('aria-hidden', 'true')
    dot.textContent = '·'
    meta.append(source, dot)
  }
  const savedAt = entryLastActivity(entry)
  const time = document.createElement('span')
  time.className = 'meta-time'
  time.dataset.savedAt = String(savedAt)
  time.textContent = formatAge(savedAt)
  meta.append(time)
  if (entry.encounters.length > 1) {
    const sentences = sentenceCount(entry)
    const sourceOnly = entry.encounters.length - sentences
    const parts: string[] = []
    if (sentences > 0) {
      parts.push(`${sentences} ${sentences === 1 ? 'Satz' : 'Sätze'}`)
    }
    if (sourceOnly > 0) {
      parts.push(`${sourceOnly} ${sourceOnly === 1 ? 'Quelle' : 'Quellen'}`)
    }
    if (parts.length > 0) {
      const dot = document.createElement('span')
      dot.className = 'meta-dot'
      dot.setAttribute('aria-hidden', 'true')
      dot.textContent = '·'
      const count = document.createElement('span')
      count.className = 'meta-count'
      count.textContent = parts.join(' · ')
      meta.append(dot, count)
    }
  }

  const actions = document.createElement('div')
  actions.className = 'row-actions'

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'text-action toggle'
  toggle.dataset.action = 'toggle'
  toggle.setAttribute('aria-pressed', String(isKnown))
  toggle.setAttribute('aria-describedby', wordId)
  toggle.title = isKnown
    ? 'Wieder als offen markieren'
    : 'Als sicher markieren'
  const mark = document.createElement('span')
  mark.className = 'check-mark'
  mark.setAttribute('aria-hidden', 'true')
  mark.append(icon('check'))
  toggle.append(mark, document.createTextNode('Sicher'))

  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'text-action delete'
  remove.dataset.action = 'delete'
  remove.setAttribute('aria-describedby', wordId)
  remove.title = 'Löschen'
  remove.textContent = 'Löschen'

  actions.append(toggle, remove)
  foot.append(meta, actions)
  item.append(head, context, foot)

  if (expanded) {
    const detail = document.createElement('div')
    detail.className = 'entry-detail'
    detail.id = detailId
    if (editing?.id === entry.id) {
      detail.append(buildEditForm(entry, index))
    } else {
      fillDetail(detail, entry, wordId)
    }
    item.append(detail)
  }

  return item
}

/* -------------------------------------------------------------- rendering */

function renderLibrary(resetScroll: boolean): void {
  const focus = snapshotFocus()
  const previousScroll = list.scrollTop

  const matching = filterEntries(entries, query, 'all')
  const counts = countByStatus(matching)
  for (const tab of tabs) {
    const tabFilter = tab.dataset.filter as EntryFilter
    const active = tabFilter === filter
    tab.classList.toggle('is-active', active)
    tab.setAttribute('aria-pressed', String(active))
    const counter = tabCounts.get(tabFilter)
    if (counter) counter.textContent = String(counts[tabFilter])
  }

  const filtered =
    filter === 'all'
      ? matching
      : matching.filter((entry) => entry.status === filter)
  const hasResults = filtered.length > 0
  const hasQuery = query.trim().length > 0

  clearSearch.hidden = query.length === 0
  listWrap.hidden = !hasResults
  noResults.hidden = hasResults
  resultInfo.hidden = !hasQuery || !hasResults
  resultInfo.textContent =
    hasQuery && hasResults ? `${filtered.length} Treffer` : ''

  list.replaceChildren(...filtered.map((entry, index) => buildCard(entry, index)))
  list.scrollTop = resetScroll ? 0 : previousScroll
  restoreFocus(focus)

  if (hasNoFocus() && !resetScroll) search.focus({ preventScroll: true })
}

function renderAll(options: { resetScroll?: boolean } = {}): void {
  loadingSection.hidden = loadState !== 'loading'
  errorState.hidden = loadState !== 'error'

  if (loadState !== 'ready') {
    topbar.hidden = false
    addOpen.hidden = true
    practiceOpen.hidden = true
    backupOpen.hidden = true
    library.hidden = true
    empty.hidden = true
    practiceSection.hidden = true
    addSection.hidden = true
    return
  }

  const counts = countByStatus(entries)
  topbar.hidden = view === 'practice' || view === 'add'
  addOpen.hidden = false
  practiceOpen.hidden = counts.learning === 0
  practiceCount.textContent = String(counts.learning)
  backupOpen.hidden = false

  if (view === 'practice') {
    const focusSelector = practiceFocusSelector()
    library.hidden = true
    empty.hidden = true
    practiceSection.hidden = false
    addSection.hidden = true
    renderPractice()
    restorePracticeFocus(focusSelector)
    return
  }

  if (view === 'add') {
    library.hidden = true
    empty.hidden = true
    practiceSection.hidden = true
    addSection.hidden = false
    return
  }

  addSection.hidden = true
  practiceSection.hidden = true
  practiceBody.replaceChildren()

  if (entries.length === 0) {
    const focus = snapshotFocus()
    filter = 'all'
    query = ''
    search.value = ''
    clearSearch.hidden = true
    editing = null
    expandedIds.clear()
    resultInfo.hidden = true
    noResults.hidden = true
    listWrap.hidden = false
    list.replaceChildren()
    library.hidden = true
    empty.hidden = false
    restoreFocus(focus)
    if (hasNoFocus()) empty.focus({ preventScroll: true })
    return
  }

  empty.hidden = true
  library.hidden = false
  renderLibrary(Boolean(options.resetScroll))
}

/* -------------------------------------------------------------- actions -- */

function toggleExpand(id: string): void {
  if (expandedIds.has(id)) {
    expandedIds.delete(id)
    if (editing?.id === id) editing = null
  } else {
    expandedIds.add(id)
  }
  renderAll()
}

function startEdit(entry: VocabEntry, field: 'word' | 'note'): void {
  expandedIds.add(entry.id)
  editing = {
    id: entry.id,
    word: entry.word,
    note: entry.note,
    context: latestEncounter(entry)?.context ?? '',
    error: '',
    saving: false,
  }
  renderAll()
  window.requestAnimationFrame(() => focusEditField(field))
}

async function saveEdit(id: string): Promise<void> {
  const activeEditing = editing
  if (!activeEditing || activeEditing.id !== id || activeEditing.saving) return
  const entry = entries.find((item) => item.id === id)
  if (!entry) {
    editing = null
    renderAll()
    return
  }
  const draft: EditEntryDraft = {
    word: activeEditing.word,
    note: activeEditing.note,
  }
  if (entry.encounters.length > 0) draft.context = activeEditing.context

  activeEditing.error = ''
  activeEditing.saving = true
  try {
    await executeOp<EditOutcome>({ kind: 'edit-entry', id, draft })
    if (editing === activeEditing) editing = null
    renderAll()
    showToast('Änderungen gespeichert.')
  } catch (error) {
    activeEditing.saving = false
    const message = storageErrorMessage(
      error,
      'Änderungen konnten nicht gespeichert werden.',
    )
    if (editing === activeEditing) {
      activeEditing.error = message
      renderAll()
      list
        .querySelector<HTMLElement>('.edit-form .form-error')
        ?.scrollIntoView({ block: 'nearest' })
    } else {
      showToast(message)
      renderAll()
    }
    if (!(error instanceof VocabError)) {
      console.error('Vokabla: Änderungen konnten nicht gespeichert werden.', error)
      void syncFromStorage()
    }
  }
}

async function toggleStatus(id: string): Promise<void> {
  const outcome = await runOp<ToggleOutcome>(
    { kind: 'toggle-status', id },
    'Status konnte nicht gespeichert werden.',
  )
  const change = outcome?.result
  if (!change) return
  showToast(
    change.nextStatus === 'known'
      ? `„${change.word}“ als sicher markiert.`
      : `„${change.word}“ ist wieder offen.`,
    {
      label: 'Rückgängig',
      run: async () => {
        const undo = await runOp(
          { kind: 'set-status', id, status: change.previousStatus },
          'Rückgängig machen hat nicht geklappt.',
        )
        if (undo) focusCardAction(id, 'toggle')
      },
    },
  )
}

async function deleteWord(id: string): Promise<void> {
  const outcome = await runOp<RemoveOutcome>(
    { kind: 'remove', id },
    'Wort konnte nicht gelöscht werden.',
  )
  const removed = outcome?.result
  if (!removed) return
  showToast(`„${removed.entry.word}“ gelöscht.`, {
    label: 'Rückgängig',
    run: async () => {
      const undo = await runOp(
        {
          kind: 'restore',
          entry: removed.entry,
          index: removed.index,
        },
        'Wiederherstellen hat nicht geklappt.',
      )
      if (undo) focusCardAction(removed.entry.id, 'toggle')
    },
  })
}

async function removeEncounterAction(
  entryId: string,
  encounterId: string,
): Promise<void> {
  const outcome = await runOp<RemoveEncounterOutcome>(
    { kind: 'remove-encounter', entryId, encounterId },
    'Beleg konnte nicht entfernt werden.',
  )
  const removed = outcome?.result
  if (!removed) return
  const kind = removed.removed.context ? 'Satz' : 'Quelle'
  showToast(`${kind} aus „${removed.word}“ entfernt.`, {
    label: 'Rückgängig',
    run: async () => {
      const undo = await runOp(
        {
          kind: 'restore-encounter',
          entryId,
          encounter: removed.removed,
          index: removed.index,
        },
        'Wiederherstellen hat nicht geklappt.',
      )
      if (undo) focusCardAction(entryId, 'edit')
    },
  })
}

async function openBackupPage(): Promise<void> {
  try {
    await browser.tabs.create({ url: browser.runtime.getURL('/backup.html') })
  } catch (error) {
    console.error('Vokabla: Sicherungsseite konnte nicht geöffnet werden.', error)
    showToast('Sicherungsseite konnte nicht geöffnet werden.')
  }
}

async function copyEntry(id: string): Promise<void> {
  const entry = entries.find((item) => item.id === id)
  if (!entry) return
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error('Zwischenablage nicht verfügbar.')
    }
    await navigator.clipboard.writeText(formatEntryMarkdown(entry))
    showToast(`„${entry.word}“ kopiert.`)
  } catch (error) {
    console.error('Vokabla: Eintrag konnte nicht kopiert werden.', error)
    showToast('Kopieren hat nicht geklappt. Versuche es erneut.')
  }
}

/* ------------------------------------------------------------- add word -- */

const ADD_FAILURE = 'Wort konnte nicht gespeichert werden. Versuche es erneut.'

function syncAddControls(): void {
  addSubmit.disabled = addSaving
  addCancel.disabled = addSaving
}

function clearAddError(): void {
  addError.hidden = true
  addError.textContent = ''
}

function showAddError(message: string): void {
  addError.textContent = message
  addError.hidden = false
  addError.scrollIntoView({ block: 'nearest' })
}

function resetAddForm(): void {
  addForm.reset()
  addNoteCount.textContent = `0/${MAX_NOTE_LENGTH}`
  clearAddError()
  addSaving = false
  syncAddControls()
}

function openAdd(trigger: HTMLElement | null): void {
  if (loadState !== 'ready' || view === 'add') return
  addTrigger = trigger
  view = 'add'
  resetAddForm()
  renderAll()
  window.requestAnimationFrame(() => addWord.focus())
}

function exitAdd(): void {
  if (addSaving) return
  view = 'library'
  resetAddForm()
  renderAll()
  window.requestAnimationFrame(() => {
    const target =
      addTrigger && addTrigger.offsetParent !== null
        ? addTrigger
        : addOpen.offsetParent !== null
          ? addOpen
          : entries.length === 0
            ? emptyAdd
            : search
    target.focus({ preventScroll: true })
  })
}

function addedMessage(result: SaveResult, hasContext: boolean): string {
  const quoted = `„${result.entry.word}“`
  if (result.reason === 'new') return `${quoted} hinzugefügt.`
  const what = hasContext ? 'Weiterer Satz' : 'Weitere Quelle'
  if (result.noteFilled) {
    return `${what} und Notiz für ${quoted} gespeichert.`
  }
  let message = `${what} für ${quoted} gespeichert.`
  if (result.noteKept) message += ' Die vorhandene Notiz blieb erhalten.'
  return message
}

async function saveAdd(): Promise<void> {
  if (addSaving) return
  clearAddError()
  const wordValue = addWord.value
  const contextValue = addContext.value
  const noteValue = addNote.value
  const source = parseManualSource(addSource.value)
  if (!source.ok) {
    showAddError(source.message)
    addSource.focus()
    return
  }
  const draft: EntryDraft = {
    word: wordValue,
    context: contextValue,
    note: noteValue,
  }
  if (source.sourceUrl) draft.sourceUrl = source.sourceUrl
  else if (source.sourceTitle) draft.sourceTitle = source.sourceTitle

  addSaving = true
  syncAddControls()
  let focusAfterWrite: HTMLElement | null = null
  try {
    const result = await executeAdd(draft)
    if (
      result.reason === 'already-saved' ||
      result.reason === 'encounter-limit'
    ) {
      let message =
        result.reason === 'already-saved'
          ? `„${result.entry.word}“ steht schon im Wörterbuch.`
          : `Für „${result.entry.word}“ sind schon 3 Belege gespeichert. Entferne zuerst einen Beleg im Eintrag.`
      const typedNote = noteValue.trim()
      if (
        result.reason === 'already-saved' &&
        typedNote &&
        typedNote !== result.entry.note
      ) {
        message += ' Deine Notiz wurde nicht übernommen – bearbeite den Eintrag.'
      }
      showAddError(message)
      addWord.focus()
      return
    }

    const message = addedMessage(
      result,
      Boolean(cleanContext(contextValue, result.entry.word)),
    )
    const id = result.entry.id
    view = 'library'
    filter = 'all'
    query = ''
    search.value = ''
    expandedIds.add(id)
    resetAddForm()
    renderAll({ resetScroll: true })
    showToast(message)
    window.requestAnimationFrame(() => focusCardAction(id, 'expand'))
  } catch (error) {
    showAddError(storageErrorMessage(error, ADD_FAILURE))
    if (error instanceof VocabError) {
      if (error.code === 'invalid-selection') focusAfterWrite = addWord
      else if (error.code === 'note-too-long') focusAfterWrite = addNote
      else focusAfterWrite = addSubmit
    } else {
      console.error('Vokabla: Wort konnte nicht gespeichert werden.', error)
      focusAfterWrite = addSubmit
      void syncFromStorage()
    }
  } finally {
    addSaving = false
    syncAddControls()
  }
  // Controls are re-enabled in finally before they can receive focus.
  focusAfterWrite?.focus()
}

/* -------------------------------------------------------------- practice -- */

function currentPracticeEntry(): VocabEntry | null {
  if (!practice) return null
  while (practice.index < practice.ids.length) {
    const id = practice.ids[practice.index]!
    const entry = entries.find((item) => item.id === id)
    if (entry && entry.status === 'learning') {
      practice.encounter = keepPracticeEncounter(entry, practice.encounter)
      return entry
    }
    practice.index += 1
    practice.revealed = false
    practice.encounter = null
  }
  return null
}

function appendPracticeSource(
  container: HTMLElement,
  encounter: Encounter | null,
): void {
  if (!encounter) return
  const host = sourceHost(encounter.sourceUrl)
  const label = host || encounter.sourceTitle
  if (!label) return
  const source = document.createElement('p')
  source.className = 'practice-source'
  source.textContent = `Quelle: ${label}`
  if (encounter.sourceTitle) source.title = encounter.sourceTitle
  container.append(source)
}

function buildPracticeNote(note: string): HTMLElement {
  const block = document.createElement('div')
  block.className = 'practice-note'
  const label = document.createElement('p')
  label.className = 'practice-note-label'
  label.textContent = 'Deine Notiz'
  const text = document.createElement('p')
  text.className = 'practice-note-text'
  text.textContent = note
  block.append(label, text)
  return block
}

function buildPracticeEnd(): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'practice-end'
  const actions = document.createElement('div')
  actions.className = 'practice-actions'

  const open = document.createElement('button')
  open.type = 'button'
  open.className = 'button-secondary'
  open.dataset.practiceAction = 'open'
  open.textContent = 'Noch offen'

  const known = document.createElement('button')
  known.type = 'button'
  known.className = 'button-primary'
  known.dataset.practiceAction = 'known'
  known.textContent = 'Sicher'

  actions.append(open, known)
  const keys = document.createElement('p')
  keys.className = 'practice-keys'
  keys.append('Tasten: ', kbd('1'), ' noch offen · ', kbd('2'), ' sicher')
  wrap.append(actions, keys)
  return wrap
}

function practiceCta(label: string): HTMLButtonElement {
  const cta = document.createElement('button')
  cta.type = 'button'
  cta.className = 'button-primary practice-cta'
  cta.dataset.practiceAction = 'reveal'
  cta.textContent = label
  return cta
}

function renderPracticeSummary(): void {
  if (!practice) return
  practiceProgress.textContent = 'Fertig'
  practiceBarFill.style.width = '100%'

  const summary = document.createElement('div')
  summary.className = 'practice-summary'

  const title = document.createElement('h2')
  title.id = 'practice-summary-title'
  title.className = 'practice-summary-title'
  title.tabIndex = -1
  title.textContent = 'Durchgesehen.'

  const viewed = practice.known + practice.open
  const text = document.createElement('p')
  text.className = 'practice-summary-text'
  text.textContent =
    viewed === 0
      ? 'Diese Sitzung ist beendet.'
      : viewed === 1
        ? 'Du hast 1 Wort angesehen.'
        : `Du hast ${viewed} Wörter angesehen.`
  summary.append(title, text)

  if (viewed > 0) {
    const stats = document.createElement('ul')
    stats.className = 'practice-stats'
    for (const [value, label] of [
      [practice.known, 'sicher'],
      [practice.open, 'noch offen'],
    ] as const) {
      const item = document.createElement('li')
      item.className = 'practice-stat'
      const number = document.createElement('strong')
      number.textContent = String(value)
      const name = document.createElement('span')
      name.textContent = label
      item.append(number, name)
      stats.append(item)
    }
    summary.append(stats)
  }

  const actions = document.createElement('div')
  actions.className = 'practice-summary-actions'
  if (countByStatus(entries).learning > 0) {
    const more = document.createElement('button')
    more.type = 'button'
    more.className = 'button-quiet'
    more.dataset.practiceAction = 'restart'
    more.textContent = 'Weiter üben'
    actions.append(more)
  }
  const back = document.createElement('button')
  back.type = 'button'
  back.className = 'button-primary'
  back.dataset.practiceAction = 'exit'
  back.textContent = 'Zurück zum Wörterbuch'
  actions.append(back)
  summary.append(actions)

  practiceBody.replaceChildren(summary)
}

function renderPractice(): void {
  if (!practice) {
    practiceBody.replaceChildren()
    return
  }

  const entry = currentPracticeEntry()
  if (!entry) {
    practiceBody.replaceChildren()
    renderPracticeSummary()
    return
  }

  practiceBody.replaceChildren()
  const total = practice.ids.length
  practiceProgress.textContent = `${Math.min(practice.index + 1, total)} von ${total}`
  practiceBarFill.style.width = `${Math.round((practice.index / total) * 100)}%`

  const encounter = practice.encounter
  const context = encounter?.context ?? ''
  const parts = context ? splitContext(context, entry.word) : null
  const canCloze = Boolean(parts)
  const revealed = practice.revealed

  const card = document.createElement('article')
  card.className = 'practice-card'

  const label = document.createElement('p')
  label.className = 'practice-label'

  if (!revealed) {
    if (canCloze && parts) {
      label.textContent = 'Welches Wort fehlt?'
      const sentence = document.createElement('p')
      sentence.className = 'practice-sentence'
      const gap = document.createElement('span')
      gap.className = 'cloze'
      gap.setAttribute('aria-hidden', 'true')
      sentence.append(
        document.createTextNode(parts.before),
        gap,
        document.createTextNode(parts.after),
      )
      card.append(label, sentence)
      appendPracticeSource(card, encounter)
      card.append(practiceCta('Wort zeigen'))
    } else {
      label.textContent = 'Erinnere dich'
      const word = document.createElement('p')
      word.className = 'practice-word'
      word.textContent = entry.word
      const prompt = document.createElement('p')
      prompt.className = 'practice-prompt'
      prompt.textContent = entry.note
        ? 'Was bedeutet dieses Wort für dich?'
        : 'Kennst du dieses Wort?'
      card.append(label, word, prompt)
      appendPracticeSource(card, encounter)
      card.append(practiceCta(entry.note ? 'Notiz zeigen' : 'Weiter'))
    }
  } else {
    if (canCloze && parts) {
      label.textContent = 'Gesucht war'
      const sentence = document.createElement('p')
      sentence.className = 'practice-sentence'
      const answer = document.createElement('mark')
      answer.textContent = parts.match
      sentence.append(
        document.createTextNode(parts.before),
        answer,
        document.createTextNode(parts.after),
      )
      card.append(label, sentence)
      appendPracticeSource(card, encounter)
      const reveal = document.createElement('div')
      reveal.id = 'practice-reveal'
      reveal.className = 'practice-reveal'
      reveal.tabIndex = -1
      const answerForReader = document.createElement('span')
      answerForReader.className = 'sr-only'
      answerForReader.textContent = `Das gesuchte Wort ist ${parts.match}.`
      reveal.append(answerForReader)
      if (entry.note) {
        reveal.append(buildPracticeNote(entry.note))
        reveal.classList.add('has-note')
      }
      card.append(reveal)
    } else {
      label.textContent = 'Das Wort'
      const word = document.createElement('p')
      word.className = 'practice-word'
      word.textContent = entry.word
      card.append(label, word)
      appendPracticeSource(card, encounter)
      const reveal = document.createElement('div')
      reveal.id = 'practice-reveal'
      reveal.className = 'practice-reveal'
      reveal.tabIndex = -1
      if (entry.note) {
        reveal.append(buildPracticeNote(entry.note))
        reveal.classList.add('has-note')
      } else {
        const none = document.createElement('p')
        none.className = 'practice-no-note'
        none.textContent = 'Keine Notiz gespeichert.'
        reveal.append(none)
      }
      card.append(reveal)
    }
    card.append(buildPracticeEnd())
  }

  practiceBody.append(card)
}

function focusPracticePrompt(): void {
  const target =
    practiceBody.querySelector<HTMLElement>('[data-practice-action="reveal"]') ??
    practiceBody.querySelector<HTMLElement>('.practice-summary-title')
  target?.focus({ preventScroll: true })
}

function focusPracticeReveal(): void {
  const target =
    practiceBody.querySelector<HTMLElement>('#practice-reveal') ??
    practiceBody.querySelector<HTMLElement>('[data-practice-action="open"]')
  target?.focus({ preventScroll: true })
}

/**
 * A storage sync can re-render the practice card while the user is reading it.
 * Remember where focus was so it survives the new DOM.
 */
function practiceFocusSelector(): string | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !practiceSection.contains(active)) {
    return null
  }
  if (active.id) return `#${CSS.escape(active.id)}`
  const action = active.dataset.practiceAction
  return action ? `[data-practice-action="${CSS.escape(action)}"]` : null
}

function restorePracticeFocus(selector: string | null): void {
  if (!selector) return
  const target = practiceSection.querySelector<HTMLElement>(selector)
  if (target) {
    target.focus({ preventScroll: true })
    return
  }
  focusPracticePrompt()
}

function openPractice(): void {
  if (practiceBusy) return
  const ids = buildPracticeIds(entries)
  if (ids.length === 0) return
  practiceToken += 1
  practice = { ids, index: 0, revealed: false, known: 0, open: 0, encounter: null }
  view = 'practice'
  renderAll()
  focusPracticePrompt()
}

function revealPractice(): void {
  if (!practice || practice.revealed) return
  practice.revealed = true
  renderPractice()
  focusPracticeReveal()
}

async function ratePractice(status: 'open' | 'known'): Promise<void> {
  const session = practice
  if (!session || !session.revealed || practiceBusy) return
  const id = session.ids[session.index]
  if (!id) return
  const token = practiceToken

  if (status === 'known') {
    practiceBusy = true
    try {
      await executeOp({ kind: 'set-status', id, status: 'known' })
    } catch (error) {
      console.error('Vokabla: Status konnte nicht gespeichert werden.', error)
      showToast(
        storageErrorMessage(error, 'Status konnte nicht gespeichert werden.'),
      )
      void syncFromStorage()
      return
    } finally {
      practiceBusy = false
    }
  }

  // The user may have left or restarted the session while saving.
  if (token !== practiceToken || practice !== session) return
  if (status === 'known') session.known += 1
  else session.open += 1
  session.index += 1
  session.revealed = false
  session.encounter = null
  renderPractice()
  focusPracticePrompt()
}

function exitPractice(): void {
  practiceToken += 1
  practice = null
  practiceBusy = false
  view = 'library'
  renderAll()
  window.requestAnimationFrame(() => {
    if (!practiceOpen.hidden) practiceOpen.focus({ preventScroll: true })
    else if (!library.hidden) search.focus({ preventScroll: true })
    else empty.focus({ preventScroll: true })
  })
}

/* ---------------------------------------------------------------- events -- */

list.addEventListener('click', (event) => {
  const target = event.target as Element | null
  const trigger = target?.closest<HTMLButtonElement>('button[data-action]')
  if (!trigger || !list.contains(trigger)) return
  const card = trigger.closest<HTMLElement>('.word-card')
  const id = card?.dataset.id
  if (!id) return
  const action = trigger.dataset.action

  if (action === 'expand') toggleExpand(id)
  else if (action === 'copy') void copyEntry(id)
  else if (action === 'toggle') void toggleStatus(id)
  else if (action === 'delete') void deleteWord(id)
  else if (action === 'edit') {
    const entry = entries.find((item) => item.id === id)
    if (entry) startEdit(entry, 'word')
  } else if (action === 'note-add') {
    const entry = entries.find((item) => item.id === id)
    if (entry) startEdit(entry, 'note')
  } else if (action === 'edit-cancel') {
    editing = null
    renderAll()
  } else if (action === 'remove-encounter') {
    const encounterId = trigger.dataset.encounterId
    if (encounterId) void removeEncounterAction(id, encounterId)
  }
})

list.addEventListener('input', (event) => {
  const target = event.target
  if (!editing || !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
    return
  }
  const field = target.dataset.field
  if (field === 'word') editing.word = target.value
  else if (field === 'note') {
    editing.note = target.value
    const counter = target
      .closest('.field')
      ?.querySelector<HTMLElement>('[data-note-count]')
    if (counter) counter.textContent = `${target.value.length}/${MAX_NOTE_LENGTH}`
  } else if (field === 'context') editing.context = target.value
  else return

  if (editing.error) {
    editing.error = ''
    const card = target.closest<HTMLElement>('.word-card')
    const error = card?.querySelector<HTMLElement>('.form-error')
    if (error) {
      error.hidden = true
      error.textContent = ''
    }
  }
})

list.addEventListener('submit', (event) => {
  const form = event.target
  if (!(form instanceof HTMLFormElement)) return
  event.preventDefault()
  const id = form.closest<HTMLElement>('.word-card')?.dataset.id
  if (id) void saveEdit(id)
})

search.addEventListener('input', () => {
  query = search.value
  renderAll({ resetScroll: true })
})

function clearSearchAndFocus(): void {
  query = ''
  search.value = ''
  renderAll({ resetScroll: true })
  search.focus()
}

clearSearch.addEventListener('click', clearSearchAndFocus)

resetFilters.addEventListener('click', () => {
  filter = 'all'
  query = ''
  search.value = ''
  renderAll({ resetScroll: true })
  search.focus()
})

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    filter = tab.dataset.filter as EntryFilter
    renderAll({ resetScroll: true })
  })
}

practiceOpen.addEventListener('click', openPractice)
practiceExit.addEventListener('click', exitPractice)
backupOpen.addEventListener('click', () => void openBackupPage())
emptyBackup.addEventListener('click', () => void openBackupPage())
addOpen.addEventListener('click', () => openAdd(addOpen))
emptyAdd.addEventListener('click', () => openAdd(emptyAdd))
addCancel.addEventListener('click', exitAdd)
addForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void saveAdd()
})
addForm.addEventListener('input', (event) => {
  if (event.target === addNote) {
    addNoteCount.textContent = `${addNote.value.length}/${MAX_NOTE_LENGTH}`
  }
  if (!addError.hidden) clearAddError()
})
retryLoad.addEventListener('click', () => void syncFromStorage({ showLoading: true }))

practiceBody.addEventListener('click', (event) => {
  const target = event.target as Element | null
  const trigger = target?.closest<HTMLButtonElement>(
    'button[data-practice-action]',
  )
  if (!trigger) return
  const action = trigger.dataset.practiceAction
  if (action === 'reveal') revealPractice()
  else if (action === 'open') void ratePractice('open')
  else if (action === 'known') void ratePractice('known')
  else if (action === 'exit') exitPractice()
  else if (action === 'restart') openPractice()
})

toastAction.addEventListener('click', runToastAction)
toast.addEventListener('mouseenter', () => {
  toastHovered = true
  pauseToast()
})
toast.addEventListener('mouseleave', () => {
  toastHovered = false
  scheduleToastHide()
})
toast.addEventListener('focusin', () => {
  toastFocused = true
  pauseToast()
})
toast.addEventListener('focusout', (event) => {
  const next = (event as FocusEvent).relatedTarget as Node | null
  if (next && toast.contains(next)) return
  toastFocused = false
  scheduleToastHide()
})

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

document.addEventListener('keydown', (event) => {
  if (view === 'add') {
    if (event.key === 'Escape') {
      event.preventDefault()
      exitAdd()
    }
    return
  }

  if (view === 'practice' && loadState === 'ready') {
    if (event.key === 'Escape') {
      event.preventDefault()
      exitPractice()
      return
    }
    if (
      practice?.revealed &&
      !isTypingTarget(event.target) &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      if (event.key === '1') {
        event.preventDefault()
        void ratePractice('open')
      } else if (event.key === '2') {
        event.preventDefault()
        void ratePractice('known')
      }
    }
    return
  }

  if (
    !isTypingTarget(event.target) &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === 'z'
  ) {
    if (!toast.hidden && toastRun) {
      event.preventDefault()
      runToastAction()
      return
    }
  }

  if (event.key === 'Escape' && document.activeElement === search) {
    if (query) {
      event.preventDefault()
      clearSearchAndFocus()
    } else {
      search.blur()
    }
    return
  }

  if (event.key === 'Escape' && editing) {
    event.preventDefault()
    const id = editing.id
    editing = null
    renderAll()
    focusCardAction(id, 'edit')
    return
  }

  if (
    event.key === '/' &&
    loadState === 'ready' &&
    view === 'library' &&
    !library.hidden &&
    !isTypingTarget(event.target) &&
    document.activeElement !== search
  ) {
    event.preventDefault()
    search.focus()
    return
  }
})

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !(STORAGE_KEY in changes)) return
  if (pendingWrites > 0) {
    writeQueued = true
    return
  }
  entries = readEntries(changes[STORAGE_KEY]?.newValue)
  renderAll()
})

// Keep relative times ("vor 2 Min.") fresh while the popup stays open.
window.setInterval(() => {
  for (const element of document.querySelectorAll<HTMLElement>(
    '.meta-time[data-saved-at]',
  )) {
    const savedAt = Number(element.dataset.savedAt)
    if (Number.isFinite(savedAt)) element.textContent = formatAge(savedAt)
  }
}, 60_000)

void syncFromStorage()
