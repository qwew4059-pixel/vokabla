import {
  MAX_ENCOUNTERS,
  MAX_ENTRIES,
  createId,
  encounterKey,
  readEntriesWithStats,
  wordKey,
  type VocabEntry,
} from './vocab'

export const BACKUP_FORMAT = 'vokabla-backup'
export const BACKUP_VERSION = 2
const MAX_BACKUP_LENGTH = 5 * 1024 * 1024

export type BackupFile = {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  entries: VocabEntry[]
}

export type BackupParseResult = {
  entries: VocabEntry[]
  /** Entries in the file that were invalid or duplicated. */
  skipped: number
  /** Valid entries beyond the 500-word limit that were not read. */
  overflow: number
}

export type MergeSummary = {
  newWords: number
  updatedWords: number
  unchanged: number
  encountersAdded: number
  droppedEncounters: number
  notesFilled: number
  statusUpgraded: number
  overflowWords: number
}

export class BackupParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupParseError'
  }
}

export function buildBackup(entries: VocabEntry[], now = Date.now()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    entries,
  }
}

export function serializeBackup(
  entries: VocabEntry[],
  now = Date.now(),
): string {
  return JSON.stringify(buildBackup(entries, now), null, 2)
}

export function parseBackupValue(value: unknown): BackupParseResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BackupParseError('Die Datei ist keine Vokabla-Sicherung.')
  }
  const raw = value as Record<string, unknown>
  if (raw.format !== BACKUP_FORMAT) {
    throw new BackupParseError('Die Datei ist keine Vokabla-Sicherung.')
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new BackupParseError(
      'Diese Sicherung hat ein Format, das Vokabla nicht lesen kann.',
    )
  }
  if (!Array.isArray(raw.entries)) {
    throw new BackupParseError('Die Sicherung enthält keine Wortliste.')
  }

  return readEntriesWithStats(raw.entries)
}

export function parseBackup(text: string): BackupParseResult {
  if (typeof text !== 'string' || !text.trim()) {
    throw new BackupParseError('Die Datei ist leer.')
  }
  if (text.length > MAX_BACKUP_LENGTH) {
    throw new BackupParseError('Die Datei ist zu groß für eine Sicherung.')
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new BackupParseError('Die Datei ist keine gültige Sicherung.')
  }
  return parseBackupValue(value)
}

/**
 * Merges an imported list into the current one without destructive
 * overwrites: new words are added, missing encounters are appended (up to
 * three), an empty note is filled and "Sicher" wins over "Offen".
 */
export function mergeEntries(
  current: VocabEntry[],
  incoming: VocabEntry[],
): { entries: VocabEntry[]; summary: MergeSummary } {
  const working = current.slice()
  const indexByKey = new Map<string, number>()
  const usedIds = new Set<string>()
  working.forEach((entry, index) => {
    indexByKey.set(wordKey(entry.word), index)
    usedIds.add(entry.id)
  })

  const additions: VocabEntry[] = []
  const newKeys = new Set<string>()
  const summary: MergeSummary = {
    newWords: 0,
    updatedWords: 0,
    unchanged: 0,
    encountersAdded: 0,
    droppedEncounters: 0,
    notesFilled: 0,
    statusUpgraded: 0,
    overflowWords: 0,
  }

  for (const source of incoming) {
    const key = wordKey(source.word)
    const existingIndex = indexByKey.get(key)

    if (existingIndex !== undefined) {
      const existing = working[existingIndex]!
      const existingKeys = new Set(existing.encounters.map(encounterKey))
      const encounterIds = new Set(existing.encounters.map((item) => item.id))
      const freshKeys = new Set<string>()
      const fresh = []

      for (const encounter of source.encounters) {
        const encounterValue = encounterKey(encounter)
        if (existingKeys.has(encounterValue) || freshKeys.has(encounterValue)) {
          continue
        }
        freshKeys.add(encounterValue)
        if (encounterIds.has(encounter.id)) {
          const copy = { ...encounter, id: createId() }
          encounterIds.add(copy.id)
          fresh.push(copy)
        } else {
          encounterIds.add(encounter.id)
          fresh.push(encounter)
        }
      }

      let encounters = existing.encounters
      let encountersAdded = 0
      let dropped = 0
      if (fresh.length > 0) {
        const combined = [...existing.encounters, ...fresh].sort(
          (a, b) => b.savedAt - a.savedAt,
        )
        const kept = combined.slice(0, MAX_ENCOUNTERS)
        const keptKeys = new Set(kept.map(encounterKey))
        encountersAdded = fresh.filter((item) =>
          keptKeys.has(encounterKey(item)),
        ).length
        dropped = combined.length - kept.length
        encounters = kept
      }

      const note = existing.note || source.note
      const noteFilled = !existing.note && Boolean(source.note)
      const status =
        existing.status === 'learning' && source.status === 'known'
          ? 'known'
          : existing.status
      const statusUpgraded = status !== existing.status
      const changed =
        encountersAdded > 0 || noteFilled || statusUpgraded
      if (dropped > 0) summary.droppedEncounters += dropped

      if (changed) {
        working[existingIndex] = {
          ...existing,
          encounters,
          note,
          status,
        }
        summary.updatedWords += 1
        summary.encountersAdded += encountersAdded
        if (noteFilled) summary.notesFilled += 1
        if (statusUpgraded) summary.statusUpgraded += 1
      } else {
        summary.unchanged += 1
      }
      continue
    }

    if (newKeys.has(key)) continue
    if (working.length + additions.length >= MAX_ENTRIES) {
      summary.overflowWords += 1
      continue
    }

    const entry = usedIds.has(source.id)
      ? { ...source, id: createId() }
      : source
    usedIds.add(entry.id)
    newKeys.add(key)
    additions.push(entry)
    summary.newWords += 1
  }

  return { entries: [...additions, ...working], summary }
}
