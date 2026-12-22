import { expect, test } from 'bun:test'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupParseError,
  buildBackup,
  mergeEntries,
  parseBackup,
  parseBackupValue,
  serializeBackup,
  type MergeSummary,
} from '../lib/backup'
import {
  MAX_ENCOUNTERS,
  MAX_ENTRIES,
  type Encounter,
  type VocabEntry,
} from '../lib/vocab'

function encounter(overrides: Partial<Encounter> = {}): Encounter {
  return {
    id: 'e1',
    context: 'Das Fernweh zog sie in die Ferne.',
    sourceTitle: 'Reisemagazin',
    sourceUrl: 'https://example.com/reisen',
    savedAt: 1_000,
    ...overrides,
  }
}

function entry(overrides: Partial<VocabEntry> = {}): VocabEntry {
  return {
    id: 'one',
    word: 'Fernweh',
    note: '',
    status: 'learning',
    createdAt: 1_000,
    encounters: [encounter()],
    ...overrides,
  }
}

function emptySummary(overrides: Partial<MergeSummary> = {}): MergeSummary {
  return {
    newWords: 0,
    updatedWords: 0,
    unchanged: 0,
    encountersAdded: 0,
    droppedEncounters: 0,
    notesFilled: 0,
    statusUpgraded: 0,
    overflowWords: 0,
    ...overrides,
  }
}

test('a backup round-trips all fields and has a dated envelope', () => {
  const entries = [
    entry({
      status: 'known',
      note: 'Sehnsucht nach Orten.',
      createdAt: 500,
      encounters: [
        encounter({
          id: 'e2',
          context: 'Neuer Satz mit Fernweh.',
          savedAt: 2_000,
        }),
        encounter({ savedAt: 1_000 }),
      ],
    }),
    entry({ id: 'two', word: 'Muße', encounters: [] }),
  ]
  const now = new Date('2026-12-21T10:00:00Z').getTime()
  const backup = buildBackup(entries, now)
  expect(backup).toEqual({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T10:00:00.000Z',
    entries,
  })

  const parsed = parseBackup(serializeBackup(entries, now))
  expect(parsed.entries).toEqual(entries)
  expect(parsed.skipped).toBe(0)
})

test('parseBackup rejects missing, invalid and foreign files with clear errors', () => {
  expect(() => parseBackup('')).toThrow(BackupParseError)
  expect(() => parseBackup('{')).toThrow('keine gültige Sicherung')
  expect(() =>
    parseBackup(JSON.stringify({ format: 'other', version: 2, entries: [] })),
  ).toThrow('keine Vokabla-Sicherung')
  expect(() =>
    parseBackup(
      JSON.stringify({ format: BACKUP_FORMAT, version: 1, entries: [] }),
    ),
  ).toThrow('Format')
  expect(() =>
    parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 2 })),
  ).toThrow('keine Wortliste')
  expect(() => parseBackupValue([])).toThrow(BackupParseError)
})

test('parseBackup skips invalid or duplicate entries and reports how many', () => {
  const valid = entry()
  const result = parseBackup(
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: 2,
      exportedAt: '2026-12-21T10:00:00.000Z',
      entries: [valid, { nonsense: true }, { ...valid, id: 'other' }],
    }),
  )
  expect(result.entries).toEqual([valid])
  expect(result.skipped).toBe(2)
  expect(result.overflow).toBe(0)
})

test('parseBackup skips sentences and long phrases like other invalid words', () => {
  const valid = entry()
  const result = parseBackup(
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: 2,
      exportedAt: '2026-12-21T10:00:00.000Z',
      entries: [
        valid,
        entry({ id: 'sentence', word: 'Das ist ein ganzer Satz.' }),
        entry({ id: 'five', word: 'eins zwei drei vier fünf' }),
      ],
    }),
  )
  expect(result.entries).toEqual([valid])
  expect(result.skipped).toBe(2)
})

test('parseBackup reports valid entries beyond 500 separately from invalid ones', () => {
  const entries = Array.from({ length: MAX_ENTRIES + 2 }, (_, index) =>
    entry({ id: `id-${index}`, word: `W${index}`, encounters: [] }),
  )
  const result = parseBackupValue({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-21T10:00:00.000Z',
    entries: [...entries, { nonsense: true }],
  })
  expect(result.entries).toHaveLength(MAX_ENTRIES)
  expect(result.skipped).toBe(1)
  expect(result.overflow).toBe(2)
})

test('merging into an empty dictionary keeps file order and all data', () => {
  const incoming = [
    entry({ id: 'a', word: 'Fernweh', createdAt: 20 }),
    entry({ id: 'b', word: 'Muße', createdAt: 10 }),
  ]
  const result = mergeEntries([], incoming)
  expect(result.entries).toEqual(incoming)
  expect(result.summary).toEqual(emptySummary({ newWords: 2 }))
})

test('merging adds new words, extends encounters, fills notes and lets "Sicher" win', () => {
  const existing = entry({
    id: 'one',
    status: 'learning',
    note: '',
    createdAt: 100,
    encounters: [encounter({ id: 'old', savedAt: 100 })],
  })
  const other = entry({ id: 'two', word: 'Muße', encounters: [] })
  const incoming = [
    entry({
      id: 'backup-one',
      status: 'known',
      note: 'Sehnsucht nach Orten.',
      encounters: [
        encounter({ id: 'new', context: 'Neuer Satz mit Fernweh.', savedAt: 300 }),
        encounter({ id: 'old', savedAt: 100 }),
        encounter({ id: 'mid', context: 'Mittlerer Satz mit Fernweh.', savedAt: 200 }),
      ],
    }),
    entry({ id: 'fresh-1', word: 'Neues Wort' }),
    entry({ id: 'fresh-2', word: 'Noch eins' }),
  ]

  const first = mergeEntries([existing, other], incoming)
  expect(first.entries.map((item) => item.word)).toEqual([
    'Neues Wort',
    'Noch eins',
    'Fernweh',
    'Muße',
  ])
  const merged = first.entries[2]!
  expect(merged.id).toBe('one')
  expect(merged.status).toBe('known')
  expect(merged.note).toBe('Sehnsucht nach Orten.')
  expect(merged.createdAt).toBe(100)
  expect(merged.encounters.map((item) => item.id)).toEqual(['new', 'mid', 'old'])
  expect(first.summary).toEqual(
    emptySummary({
      newWords: 2,
      updatedWords: 1,
      encountersAdded: 2,
      notesFilled: 1,
      statusUpgraded: 1,
    }),
  )

  const second = mergeEntries(first.entries, incoming)
  expect(second.entries).toEqual(first.entries)
  expect(second.summary).toEqual(emptySummary({ unchanged: 3 }))
})

test('merging never overwrites an existing note', () => {
  const existing = entry({ note: 'Meine Notiz' })
  const incoming = entry({ note: 'Andere Notiz' })
  const result = mergeEntries([existing], [incoming])
  expect(result.entries[0]!.note).toBe('Meine Notiz')
  expect(result.summary).toEqual(emptySummary({ unchanged: 1 }))
})

test('merging keeps at most three encounters and reports older ones that do not fit', () => {
  const existing = entry({
    encounters: [
      encounter({ id: 'e300', savedAt: 300 }),
      encounter({ id: 'e200', savedAt: 200 }),
      encounter({ id: 'e100', savedAt: 100 }),
    ],
  })
  const incoming = entry({
    encounters: [
      encounter({ id: 'new-500', context: 'Fünfhundert.', savedAt: 500 }),
      encounter({ id: 'new-400', context: 'Vierhundert.', savedAt: 400 }),
    ],
  })
  const result = mergeEntries([existing], [incoming])
  expect(result.entries[0]!.encounters.map((item) => item.id)).toEqual([
    'new-500',
    'new-400',
    'e300',
  ])
  expect(result.entries[0]!.encounters).toHaveLength(MAX_ENCOUNTERS)
  expect(result.summary).toEqual(
    emptySummary({
      updatedWords: 1,
      encountersAdded: 2,
      droppedEncounters: 2,
    }),
  )
})

test('merging only counts an entry as updated when something was actually stored', () => {
  const existing = entry({
    encounters: [
      encounter({ id: 'e300', savedAt: 300 }),
      encounter({ id: 'e200', savedAt: 200 }),
      encounter({ id: 'e100', savedAt: 100 }),
    ],
  })
  const incoming = entry({
    encounters: [
      encounter({ id: 'old-50', context: 'Ganz alt.', savedAt: 50 }),
      encounter({ id: 'old-10', context: 'Noch älter.', savedAt: 10 }),
    ],
  })
  const result = mergeEntries([existing], [incoming])
  expect(result.entries).toEqual([existing])
  expect(result.summary).toEqual(
    emptySummary({ unchanged: 1, droppedEncounters: 2 }),
  )
})

test('merging respects the 500-word limit without dropping existing words', () => {
  const current: VocabEntry[] = []
  for (let index = 0; index < MAX_ENTRIES - 1; index += 1) {
    current.push(
      entry({
        id: `id-${index}`,
        word: `W${index}`,
        encounters: [],
      }),
    )
  }
  const incoming = [
    entry({ id: 'n1', word: 'Neu 1', encounters: [] }),
    entry({ id: 'n2', word: 'Neu 2', encounters: [] }),
    entry({ id: 'n3', word: 'Neu 3', encounters: [] }),
  ]
  const result = mergeEntries(current, incoming)
  expect(result.entries).toHaveLength(MAX_ENTRIES)
  expect(result.entries[0]!.word).toBe('Neu 1')
  expect(result.entries[1]!.word).toBe('W0')
  expect(result.entries.some((item) => item.word === 'Neu 2')).toBe(false)
  expect(result.entries.at(-1)!.word).toBe('W498')
  expect(result.summary).toEqual(
    emptySummary({ newWords: 1, overflowWords: 2 }),
  )
})

test('merging gives a colliding entry id a fresh id', () => {
  const existing = entry({ id: 'same-id', word: 'Fernweh', encounters: [] })
  const incoming = entry({ id: 'same-id', word: 'Muße', encounters: [] })
  const result = mergeEntries([existing], [incoming])
  expect(result.entries).toHaveLength(2)
  expect(result.entries[0]!.word).toBe('Muße')
  expect(result.entries[0]!.id).not.toBe('same-id')
  expect(result.entries[1]!.id).toBe('same-id')
})
