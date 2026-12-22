import { browser } from 'wxt/browser'
import { mergeEntries } from './backup'
import { VocabError } from './errors'
import {
  MESSAGE_SCOPE,
  isStorageResponse,
  shouldFallbackAfterSendError,
  type EditOutcome,
  type ImportOutcome,
  type StorageErrorPayload,
  type StorageMessage,
  type StorageOp,
  type StorageOutcome,
  type StorageRequest,
  type StorageResponse,
  type ToggleOutcome,
} from './storage-protocol'
import {
  MAX_ENTRIES,
  STORAGE_KEY,
  STORAGE_VERSION,
  editEntry,
  readEntries,
  removeEncounter,
  removeEntry,
  restoreEncounter,
  restoreEntry,
  saveEntry,
  setEntryStatus,
  type EntryDraft,
  type EntryStatus,
  type SaveResult,
  type VocabEntry,
} from './vocab'

export type {
  EditOutcome,
  ImportOutcome,
  RemoveEncounterOutcome,
  RemoveOutcome,
  StorageErrorPayload,
  StorageMessage,
  StorageOp,
  StorageOutcome,
  StorageRequest,
  StorageResponse,
  ToggleOutcome,
} from './storage-protocol'

export { isStorageResponse, isStorageMessage } from './storage-protocol'

let writerMode = false

/** Called once by the background page, which is the single storage writer. */
export function enableWriterMode() {
  writerMode = true
}

type LockManagerLike = {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>
}

function lockManager(): LockManagerLike | null {
  const protocol = globalThis.location?.protocol ?? ''
  if (!protocol.endsWith('-extension:')) return null
  const locks = (
    globalThis.navigator as
      | (Navigator & { locks?: LockManagerLike })
      | undefined
  )?.locks
  return locks && typeof locks.request === 'function' ? locks : null
}

async function withLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = lockManager()
  if (!locks) return run()
  return locks.request('vokabla-storage', run)
}

async function readRaw(): Promise<VocabEntry[]> {
  const stored = await browser.storage.local.get(STORAGE_KEY)
  return readEntries(stored[STORAGE_KEY])
}

async function writeRaw(entries: VocabEntry[]): Promise<void> {
  await browser.storage.local.set({
    [STORAGE_KEY]: { version: STORAGE_VERSION, entries },
  })
}

function addEntryDirect(draft: EntryDraft): Promise<SaveResult> {
  return withLock(async () => {
    const result = saveEntry(await readRaw(), draft)
    await writeRaw(result.entries)
    return result
  })
}

function applyOpDirect(op: StorageOp): Promise<StorageOutcome<unknown>> {
  return withLock(async () => {
    const current = await readRaw()
    let next: VocabEntry[] = current
    let result: unknown = null

    if (op.kind === 'set-status') {
      next = setEntryStatus(current, op.id, op.status)
    } else if (op.kind === 'toggle-status') {
      const entry = current.find((item) => item.id === op.id)
      if (entry) {
        const nextStatus: EntryStatus =
          entry.status === 'known' ? 'learning' : 'known'
        next = setEntryStatus(current, op.id, nextStatus)
        result = {
          word: entry.word,
          previousStatus: entry.status,
          nextStatus,
        } satisfies ToggleOutcome
      }
    } else if (op.kind === 'remove') {
      const removed = removeEntry(current, op.id)
      next = removed.entries
      result = removed.removed
        ? { entry: removed.removed, index: removed.index }
        : null
    } else if (op.kind === 'restore') {
      next = restoreEntry(current, op.entry, op.index)
    } else if (op.kind === 'edit-entry') {
      const edited = editEntry(current, op.id, op.draft)
      next = edited.entries
      result = { entry: edited.entry } satisfies EditOutcome
    } else if (op.kind === 'remove-encounter') {
      const removed = removeEncounter(current, op.entryId, op.encounterId)
      next = removed.entries
      result = removed.removed
        ? {
            word: removed.entry?.word ?? '',
            removed: removed.removed,
            index: removed.index,
          }
        : null
    } else if (op.kind === 'restore-encounter') {
      next = restoreEncounter(current, op.entryId, op.encounter, op.index)
    } else if (op.kind === 'import-merge') {
      const merged = mergeEntries(current, op.incoming)
      next = merged.entries
      result = { summary: merged.summary } satisfies ImportOutcome
    }

    if (next !== current) await writeRaw(next)
    return { entries: next, result }
  })
}

async function sendToWriter<T>(
  payload: StorageRequest,
  fallback: () => Promise<T>,
): Promise<T> {
  if (writerMode) return fallback()

  let response: unknown
  try {
    response = await browser.runtime.sendMessage({
      scope: MESSAGE_SCOPE,
      ...payload,
    })
  } catch (error) {
    if (shouldFallbackAfterSendError(error)) return fallback()
    throw error
  }

  // No listener answered: the background page is not reachable.
  if (response === undefined) return fallback()
  if (!isStorageResponse(response)) {
    throw new Error('Vokabla: Unerwartete Antwort vom Hintergrund.')
  }
  if (!response.ok) {
    throw new VocabError(response.error.code, response.error.message)
  }
  return response.value as T
}

export async function loadEntries(): Promise<VocabEntry[]> {
  return readRaw()
}

export async function addEntry(draft: EntryDraft): Promise<SaveResult> {
  return sendToWriter({ type: 'add', draft }, () => addEntryDirect(draft))
}

export async function applyOp<T = unknown>(
  op: StorageOp,
): Promise<StorageOutcome<T>> {
  return sendToWriter<StorageOutcome<T>>(
    { type: 'apply', op },
    () => applyOpDirect(op) as Promise<StorageOutcome<T>>,
  )
}

function toErrorPayload(error: unknown): StorageErrorPayload {
  if (error instanceof VocabError) {
    return { code: error.code, message: error.message }
  }
  console.error('Vokabla: Speichervorgang fehlgeschlagen.', error)
  return {
    code: 'unknown',
    message: 'Der Speichervorgang ist fehlgeschlagen.',
  }
}

async function handleStorageRequest(message: StorageMessage): Promise<unknown> {
  if (!writerMode) throw new Error('Storage writer is not active.')
  if (message.type === 'add') return addEntryDirect(message.draft)
  return applyOpDirect(message.op)
}

/** Answers one background message with a plain, serialisable envelope. */
export async function handleStorageMessage(
  message: StorageMessage,
): Promise<StorageResponse> {
  try {
    return { ok: true, value: await handleStorageRequest(message) }
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) }
  }
}

export { MAX_ENTRIES }
