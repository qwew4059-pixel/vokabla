import { browser } from 'wxt/browser'
import {
  BackupParseError,
  mergeEntries,
  parseBackup,
  serializeBackup,
  type BackupParseResult,
  type MergeSummary,
} from '../../lib/backup'
import { VocabError } from '../../lib/errors'
import { serializeMarkdown } from '../../lib/markdown'
import {
  applyOp,
  loadEntries,
  type ImportOutcome,
} from '../../lib/storage'
import {
  MAX_ENTRIES,
  STORAGE_KEY,
  countByStatus,
  readEntries,
  sentenceCount,
  type VocabEntry,
} from '../../lib/vocab'
import './style.css'

const MAX_FILE_BYTES = 5 * 1024 * 1024

function $<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Vokabla: Element #${id} fehlt.`)
  return element as T
}

const loading = $<HTMLDivElement>('loading')
const loadError = $<HTMLElement>('load-error')
const loadErrorTitle = $<HTMLHeadingElement>('load-error-title')
const loadErrorText = $<HTMLParagraphElement>('load-error-text')
const retryButton = $<HTMLButtonElement>('retry-button')
const content = $<HTMLDivElement>('content')

const statWords = $<HTMLSpanElement>('stat-words')
const statLearning = $<HTMLSpanElement>('stat-learning')
const statKnown = $<HTMLSpanElement>('stat-known')
const statNotes = $<HTMLSpanElement>('stat-notes')
const statSentences = $<HTMLSpanElement>('stat-sentences')
const inventoryEmpty = $<HTMLParagraphElement>('inventory-empty')

const exportButton = $<HTMLButtonElement>('export-button')
const exportMarkdownButton = $<HTMLButtonElement>('export-markdown-button')
const exportHint = $<HTMLParagraphElement>('export-hint')
const exportStatus = $<HTMLParagraphElement>('export-status')

const dropzone = $<HTMLDivElement>('dropzone')
const chooseFileButton = $<HTMLButtonElement>('choose-file')
const fileInput = $<HTMLInputElement>('file-input')
const importError = $<HTMLParagraphElement>('import-error')
const preview = $<HTMLElement>('preview')
const previewTitle = $<HTMLHeadingElement>('preview-title')
const previewFile = $<HTMLParagraphElement>('preview-file')
const previewSummary = $<HTMLUListElement>('preview-summary')
const previewExtra = $<HTMLUListElement>('preview-extra')
const previewWarnings = $<HTMLUListElement>('preview-warnings')
const previewNote = $<HTMLParagraphElement>('preview-note')
const mergeButton = $<HTMLButtonElement>('merge-button')
const cancelImportButton = $<HTMLButtonElement>('cancel-import')
const importResult = $<HTMLParagraphElement>('import-result')

type PreviewState = {
  fileName: string
  parsed: BackupParseResult
  summary: MergeSummary
}

let entries: VocabEntry[] = []
let previewState: PreviewState | null = null
let busy = false
let fileToken = 0

function showView(view: 'loading' | 'error' | 'content') {
  loading.hidden = view !== 'loading'
  loadError.hidden = view !== 'error'
  content.hidden = view !== 'content'
}

function localDateStamp(now = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function plural(
  count: number,
  singular: string,
  pluralForm: string,
): string {
  return count === 1 ? singular : pluralForm
}

function syncControls() {
  const isEmpty = entries.length === 0
  exportButton.disabled = busy || isEmpty
  exportMarkdownButton.disabled = busy || isEmpty
  chooseFileButton.disabled = busy
  if (previewState) {
    mergeButton.disabled = busy
    cancelImportButton.disabled = busy
  }
}

function updateInventory() {
  const counts = countByStatus(entries)
  const notes = entries.reduce(
    (total, entry) => total + (entry.note ? 1 : 0),
    0,
  )
  const sentences = entries.reduce(
    (total, entry) => total + sentenceCount(entry),
    0,
  )

  statWords.textContent = String(counts.all)
  statLearning.textContent = String(counts.learning)
  statKnown.textContent = String(counts.known)
  statNotes.textContent = String(notes)
  statSentences.textContent = String(sentences)

  const isEmpty = counts.all === 0
  inventoryEmpty.hidden = !isEmpty
  exportHint.textContent = isEmpty
    ? 'Noch keine Wörter zum Sichern.'
    : 'Beide Dateien bleiben auf deinem Gerät.'
  syncControls()
}

function clearExportStatus() {
  exportStatus.hidden = true
  exportStatus.textContent = ''
  exportStatus.classList.remove('is-error')
}

function setExportStatus(message: string, isError = false) {
  exportStatus.textContent = message
  exportStatus.classList.toggle('is-error', isError)
  exportStatus.hidden = false
}

function clearImportError() {
  importError.hidden = true
  importError.textContent = ''
}

function showImportError(message: string) {
  importResult.hidden = true
  importResult.textContent = ''
  importError.textContent = message
  importError.hidden = false
  window.requestAnimationFrame(() => {
    importError.focus()
  })
}

function clearImportResult() {
  importResult.hidden = true
  importResult.textContent = ''
}

function clearImportMessages() {
  clearImportError()
  clearImportResult()
}

function hidePreview() {
  preview.hidden = true
  previewTitle.textContent = ''
  previewFile.textContent = ''
  previewSummary.replaceChildren()
  previewExtra.replaceChildren()
  previewWarnings.replaceChildren()
  previewNote.hidden = true
  previewNote.textContent = ''
  mergeButton.hidden = false
  mergeButton.textContent = 'Zusammenführen'
  cancelImportButton.textContent = 'Abbrechen'
}

function clearPreview(focusChoose: boolean) {
  fileToken += 1
  previewState = null
  hidePreview()
  fileInput.value = ''
  if (focusChoose) chooseFileButton.focus({ preventScroll: true })
}

function summaryItem(value: number, label: string): HTMLLIElement {
  const item = document.createElement('li')
  item.className = 'summary-item'
  const number = document.createElement('span')
  number.className = 'summary-value'
  number.textContent = String(value)
  const text = document.createElement('span')
  text.className = 'summary-label'
  text.textContent = label
  item.append(number, text)
  return item
}

function listItem(text: string, className: string): HTMLLIElement {
  const item = document.createElement('li')
  item.className = className
  item.textContent = text
  return item
}

function previewWarningsText(
  parsed: BackupParseResult,
  summary: MergeSummary,
): string[] {
  const warnings: string[] = []
  if (parsed.skipped > 0) {
    warnings.push(
      `${parsed.skipped} ${plural(parsed.skipped, 'Eintrag war', 'Einträge waren')} ungültig oder doppelt und ${plural(parsed.skipped, 'wird', 'werden')} übersprungen.`,
    )
  }
  if (parsed.overflow > 0) {
    warnings.push(
      `${parsed.overflow} ${plural(parsed.overflow, 'weiteres gültiges Wort wurde', 'weitere gültige Wörter wurden')} nicht berücksichtigt, weil ein Wörterbuch höchstens ${MAX_ENTRIES} Wörter enthält.`,
    )
  }
  if (summary.overflowWords > 0) {
    warnings.push(
      `${summary.overflowWords} ${plural(summary.overflowWords, 'neues Wort passt', 'neue Wörter passen')} nicht mehr, weil dein Wörterbuch die Grenze von ${MAX_ENTRIES} Wörtern erreicht. Lösche zuerst Wörter und lies die Sicherung dann erneut ein.`,
    )
  }
  if (summary.droppedEncounters > 0) {
    warnings.push(
      `${summary.droppedEncounters} ${plural(summary.droppedEncounters, 'älterer Beleg passt', 'ältere Belege passen')} nicht mehr; pro Wort bleiben die drei neuesten Belege erhalten.`,
    )
  }
  return warnings
}

function extraSummaryText(summary: MergeSummary): string[] {
  const extras: string[] = []
  if (summary.encountersAdded > 0) {
    extras.push(
      `${summary.encountersAdded} ${plural(summary.encountersAdded, 'Beleg', 'Belege')} ergänzt`,
    )
  }
  if (summary.notesFilled > 0) {
    extras.push(
      `${summary.notesFilled} ${plural(summary.notesFilled, 'Notiz', 'Notizen')} ergänzt`,
    )
  }
  if (summary.statusUpgraded > 0) {
    extras.push(
      `${summary.statusUpgraded} ${plural(summary.statusUpgraded, 'Wort als sicher', 'Wörter als sicher')} übernommen`,
    )
  }
  return extras
}

function renderPreview(focusTitle = true) {
  if (!previewState) return
  const { parsed, summary, fileName } = previewState
  const hasWords = parsed.entries.length > 0
  const hasChanges = summary.newWords > 0 || summary.updatedWords > 0

  if (!hasWords) {
    previewTitle.textContent = 'Keine Wörter in dieser Sicherung.'
  } else if (!hasChanges) {
    previewTitle.textContent = 'Alles schon vorhanden.'
  } else {
    previewTitle.textContent = 'Sicherung bereit zum Zusammenführen.'
  }
  previewFile.textContent = `Datei: ${fileName}`

  previewSummary.replaceChildren()
  if (hasWords) {
    previewSummary.append(
      summaryItem(
        summary.newWords,
        summary.newWords === 1 ? 'neues Wort' : 'neue Wörter',
      ),
      summaryItem(summary.updatedWords, 'ergänzt'),
      summaryItem(summary.unchanged, 'unverändert'),
    )
    previewSummary.hidden = false
  } else {
    previewSummary.hidden = true
  }

  const extras = hasWords ? extraSummaryText(summary) : []
  previewExtra.replaceChildren(
    ...extras.map((text) => listItem(text, 'summary-extra-item')),
  )
  previewExtra.hidden = extras.length === 0

  const warnings = previewWarningsText(parsed, summary)
  previewWarnings.replaceChildren(
    ...warnings.map((text) => listItem(text, 'warning-item')),
  )
  previewWarnings.hidden = warnings.length === 0

  previewNote.hidden = !(hasWords && !hasChanges)
  previewNote.textContent =
    hasWords && !hasChanges
      ? 'Dein Wörterbuch ist schon auf dem neuesten Stand. Es gibt nichts hinzuzufügen.'
      : ''

  const canMerge = hasWords && hasChanges
  mergeButton.hidden = !canMerge
  mergeButton.disabled = busy
  cancelImportButton.textContent = canMerge ? 'Abbrechen' : 'Schließen'
  cancelImportButton.disabled = busy

  preview.hidden = false
  if (!focusTitle) return
  window.requestAnimationFrame(() => {
    previewTitle.focus()
  })
}

async function handleFile(file: File | null | undefined) {
  if (!file || busy) return
  clearImportMessages()
  const token = (fileToken += 1)

  if (file.size > MAX_FILE_BYTES) {
    clearPreview(false)
    fileInput.value = ''
    showImportError('Die Datei ist zu groß für eine Vokabla-Sicherung.')
    return
  }

  let text: string
  try {
    text = await file.text()
  } catch {
    if (token !== fileToken) return
    fileInput.value = ''
    clearPreview(false)
    showImportError(
      'Die Datei konnte nicht gelesen werden. Prüfe die Datei und versuche es erneut.',
    )
    return
  }
  if (token !== fileToken) return
  fileInput.value = ''

  try {
    const parsed = parseBackup(text)
    const { summary } = mergeEntries(entries, parsed.entries)
    previewState = {
      fileName: file.name || 'Sicherung',
      parsed,
      summary,
    }
    renderPreview()
  } catch (error) {
    previewState = null
    hidePreview()
    showImportError(
      error instanceof BackupParseError
        ? error.message
        : 'Die Datei konnte nicht gelesen werden. Prüfe, ob es eine Vokabla-Sicherung ist.',
    )
  }
}

function resultMessage(summary: MergeSummary, parsed: BackupParseResult): string {
  const parts: string[] = []
  if (summary.newWords > 0) {
    parts.push(
      `${summary.newWords} ${plural(summary.newWords, 'neues Wort', 'neue Wörter')}`,
    )
  }
  if (summary.updatedWords > 0) parts.push(`${summary.updatedWords} ergänzt`)
  if (summary.unchanged > 0) parts.push(`${summary.unchanged} unverändert`)

  const extras = extraSummaryText(summary)
  let message =
    summary.newWords === 0 && summary.updatedWords === 0
      ? `Keine Änderungen. ${summary.unchanged} ${plural(summary.unchanged, 'Eintrag war', 'Einträge waren')} schon vorhanden.`
      : `Sicherung übernommen: ${parts.join(', ')}.`
  if (summary.newWords > 0 || summary.updatedWords > 0) {
    if (extras.length > 0) message += ` ${extras.join(', ')}.`
  }
  const warnings = previewWarningsText(parsed, summary)
  if (warnings.length > 0) message += ` ${warnings.join(' ')}`
  return message
}

function showImportResult(message: string) {
  clearImportError()
  importResult.textContent = message
  importResult.hidden = false
  window.requestAnimationFrame(() => {
    importResult.focus()
  })
}

async function confirmImport() {
  if (!previewState || busy) return
  const current = previewState
  const hasChanges = current.summary.newWords > 0 || current.summary.updatedWords > 0
  if (current.parsed.entries.length === 0 || !hasChanges) return

  busy = true
  syncControls()
  clearImportMessages()

  try {
    const outcome = await applyOp<ImportOutcome>({
      kind: 'import-merge',
      incoming: current.parsed.entries,
    })
    const summary = outcome.result.summary
    entries = outcome.entries
    try {
      entries = await loadEntries()
    } catch {
      // The write succeeded; keep the authoritative entries from the response.
    }
    updateInventory()
    clearPreview(false)
    showImportResult(resultMessage(summary, current.parsed))
  } catch (error) {
    console.error('Vokabla: Sicherung konnte nicht übernommen werden.', error)
    showImportError(
      error instanceof VocabError
        ? error.message
        : 'Die Sicherung konnte nicht übernommen werden. Versuche es erneut.',
    )
  } finally {
    busy = false
    syncControls()
  }
}

function downloadText(content: string, type: string, filename: string): void {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportDictionary(format: 'backup' | 'markdown'): Promise<void> {
  if (busy || entries.length === 0) return
  clearExportStatus()
  busy = true
  syncControls()
  try {
    // Read the live dictionary right before exporting so the file can never
    // lag behind changes made in another tab.
    const fresh = await loadEntries()
    entries = fresh
    updateInventory()
    if (fresh.length === 0) {
      setExportStatus('Noch keine Wörter zum Sichern.')
      return
    }
    const stamp = localDateStamp()
    if (format === 'backup') {
      downloadText(
        serializeBackup(fresh),
        'application/json',
        `vokabla-sicherung-${stamp}.json`,
      )
      setExportStatus('Sicherung heruntergeladen.')
    } else {
      downloadText(
        serializeMarkdown(fresh),
        'text/markdown;charset=utf-8',
        `vokabla-lernliste-${stamp}.md`,
      )
      setExportStatus('Lernliste heruntergeladen.')
    }
  } catch (error) {
    console.error('Vokabla: Datei konnte nicht erstellt werden.', error)
    setExportStatus(
      format === 'backup'
        ? 'Die Sicherung konnte nicht erstellt werden. Versuche es erneut.'
        : 'Die Lernliste konnte nicht erstellt werden. Versuche es erneut.',
      true,
    )
  } finally {
    busy = false
    syncControls()
  }
}

async function reload() {
  showView('loading')
  clearExportStatus()
  clearImportMessages()
  fileToken += 1
  previewState = null
  hidePreview()
  fileInput.value = ''
  dropzone.classList.remove('is-dragging')

  try {
    entries = await loadEntries()
    updateInventory()
    showView('content')
  } catch (error) {
    console.error('Vokabla: Wörterbuch konnte nicht geladen werden.', error)
    loadErrorText.textContent =
      'Vokabla konnte den lokalen Speicher nicht lesen. Versuche es noch einmal.'
    showView('error')
    window.requestAnimationFrame(() => {
      loadErrorTitle.focus()
    })
  }
}

retryButton.addEventListener('click', () => {
  void reload()
})

exportButton.addEventListener('click', () => {
  void exportDictionary('backup')
})

exportMarkdownButton.addEventListener('click', () => {
  void exportDictionary('markdown')
})

chooseFileButton.addEventListener('click', () => {
  if (!busy) fileInput.click()
})

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  void handleFile(file)
})

mergeButton.addEventListener('click', () => {
  void confirmImport()
})

cancelImportButton.addEventListener('click', () => {
  if (busy) return
  clearPreview(true)
})

let dragDepth = 0

dropzone.addEventListener('dragenter', (event) => {
  event.preventDefault()
  if (busy) return
  dragDepth += 1
  dropzone.classList.add('is-dragging')
})

dropzone.addEventListener('dragover', (event) => {
  event.preventDefault()
  if (busy) return
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dropzone.classList.add('is-dragging')
})

dropzone.addEventListener('dragleave', (event) => {
  event.preventDefault()
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dropzone.classList.remove('is-dragging')
})

dropzone.addEventListener('drop', (event) => {
  event.preventDefault()
  dragDepth = 0
  dropzone.classList.remove('is-dragging')
  if (busy) return
  const file = event.dataTransfer?.files?.[0]
  if (file) void handleFile(file)
})

document.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' &&
    previewState &&
    !preview.hidden &&
    !busy
  ) {
    event.preventDefault()
    clearPreview(true)
  }
})

// Keep the inventory, export and open preview in step with other tabs.
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !(STORAGE_KEY in changes)) return
  entries = readEntries(changes[STORAGE_KEY]?.newValue)
  updateInventory()
  if (!previewState) return
  const { summary } = mergeEntries(entries, previewState.parsed.entries)
  previewState = { ...previewState, summary }
  renderPreview(false)
})

void reload()
