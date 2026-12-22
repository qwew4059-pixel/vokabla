import type { MergeSummary } from './backup'
import { isVocabErrorCode, type VocabErrorCode } from './errors'
import type {
  EditEntryDraft,
  Encounter,
  EntryDraft,
  EntryStatus,
  VocabEntry,
} from './vocab'

export type StorageOp =
  | { kind: 'set-status'; id: string; status: EntryStatus }
  | { kind: 'toggle-status'; id: string }
  | { kind: 'remove'; id: string }
  | { kind: 'restore'; entry: VocabEntry; index: number }
  | { kind: 'edit-entry'; id: string; draft: EditEntryDraft }
  | { kind: 'remove-encounter'; entryId: string; encounterId: string }
  | {
      kind: 'restore-encounter'
      entryId: string
      encounter: Encounter
      index: number
    }
  | { kind: 'import-merge'; incoming: VocabEntry[] }

export type StorageRequest =
  | { type: 'add'; draft: EntryDraft }
  | { type: 'apply'; op: StorageOp }

export type StorageOutcome<T = unknown> = {
  entries: VocabEntry[]
  result: T
}

export type ToggleOutcome = {
  word: string
  previousStatus: EntryStatus
  nextStatus: EntryStatus
} | null

export type RemoveOutcome = {
  entry: VocabEntry
  index: number
} | null

export type RemoveEncounterOutcome = {
  word: string
  removed: Encounter
  index: number
} | null

export type ImportOutcome = {
  summary: MergeSummary
}

export type EditOutcome = {
  entry: VocabEntry
}

export type StorageErrorPayload = {
  code: VocabErrorCode
  message: string
}

export type StorageResponse<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; error: StorageErrorPayload }

export type StorageMessage = StorageRequest & { scope: typeof MESSAGE_SCOPE }

export const MESSAGE_SCOPE = 'vokabla-storage'

/**
 * A transport error only means "background is not reachable" when the
 * receiver is missing. Other errors (for example a lost reply after a
 * successful write) must not trigger a second, non-idempotent fallback.
 */
export function shouldFallbackAfterSendError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /Receiving end does not exist|Could not establish connection/i.test(
    message,
  )
}

export function isStorageResponse(value: unknown): value is StorageResponse {
  if (!value || typeof value !== 'object') return false
  const response = value as Record<string, unknown>
  if (response.ok === true) return 'value' in response
  if (response.ok !== false) return false
  const error = response.error
  if (!error || typeof error !== 'object') return false
  const payload = error as Record<string, unknown>
  return (
    isVocabErrorCode(payload.code) && typeof payload.message === 'string'
  )
}

export function isStorageMessage(value: unknown): value is StorageMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Record<string, unknown>
  if (message.scope !== MESSAGE_SCOPE) return false
  if (message.type === 'add') {
    return Boolean(message.draft && typeof message.draft === 'object')
  }
  if (message.type === 'apply') {
    const op = message.op
    return Boolean(
      op &&
        typeof op === 'object' &&
        typeof (op as Record<string, unknown>).kind === 'string',
    )
  }
  return false
}
