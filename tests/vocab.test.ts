import { expect, test } from 'bun:test'
import { VocabError, type VocabErrorCode } from '../lib/errors'
import {
  MAX_CONTEXT_LENGTH,
  MAX_ENCOUNTERS,
  MAX_ENTRIES,
  MAX_NOTE_LENGTH,
  MAX_WORD_LENGTH,
  cleanContext,
  cleanSelection,
  cleanWord,
  countByStatus,
  editEntry,
  entryLastActivity,
  extractSentence,
  filterEntries,
  formatAge,
  isWordSelection,
  latestEncounter,
  limitContextAround,
  parseManualSource,
  readEntries,
  readEntriesWithStats,
  removeEncounter,
  removeEntry,
  restoreEncounter,
  restoreEntry,
  saveEntry,
  sentenceCount,
  sentenceEndAfter,
  sentenceStartBefore,
  setEntryStatus,
  sourceHost,
  splitContext,
  type Encounter,
  type VocabEntry,
} from '../lib/vocab'

function encounter(overrides: Partial<Encounter> = {}): Encounter {
  return {
    id: 'e1',
    context: 'Das Fernweh zog sie in die Ferne.',
    sourceTitle: 'Reisemagazin',
    sourceUrl: 'https://www.example.com/reisen',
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

function expectVocabError(run: () => unknown, code: VocabErrorCode): void {
  try {
    run()
    throw new Error('Expected a VocabError')
  } catch (error) {
    expect(error).toBeInstanceOf(VocabError)
    expect((error as VocabError).code).toBe(code)
  }
}

test('cleanWord keeps inner characters and strips wrapping punctuation', () => {
  expect(cleanWord('  „Fernweh“  ')).toBe('Fernweh')
  expect(cleanWord('Bonjour!')).toBe('Bonjour')
  expect(cleanWord('(E-Mail),')).toBe('E-Mail')
  expect(cleanWord('C++')).toBe('C++')
  expect(cleanWord('zwei\n  Wörter')).toBe('zwei Wörter')
  expect(cleanWord("l'éphémère")).toBe("l'éphémère")
  expect(cleanWord('  ')).toBeNull()
  expect(cleanWord('12345')).toBeNull()
  expect(cleanWord('🔥')).toBeNull()
  expect(cleanWord('a'.repeat(MAX_WORD_LENGTH + 1))).toBeNull()
  expect(cleanWord('a'.repeat(MAX_WORD_LENGTH))).toBe('a'.repeat(MAX_WORD_LENGTH))
})

test('cleanSelection validates raw selections before stripping punctuation', () => {
  expect(cleanSelection('  „Fernweh“  ')).toBe('Fernweh')
  expect(cleanSelection('Bonjour!')).toBe('Bonjour')
  expect(cleanSelection('(E-Mail),')).toBe('E-Mail')
  expect(cleanSelection('C++')).toBe('C++')
  expect(cleanSelection("l'éphémère")).toBe("l'éphémère")
  expect(cleanSelection('zwei\n  Wörter')).toBe('zwei Wörter')
  expect(cleanSelection('C++ Programm')).toBe('C++ Programm')
  expect(cleanSelection('eins zwei drei vier')).toBe('eins zwei drei vier')

  expect(cleanSelection('Ist das schön?')).toBeNull()
  expect(cleanSelection('Das ist ein Satz.')).toBeNull()
  expect(cleanSelection('Guten Morgen, Welt!')).toBeNull()
  expect(cleanSelection('zwei Wörter.')).toBeNull()
  expect(cleanSelection('eins zwei drei vier fünf')).toBeNull()
  expect(cleanSelection('„zwei Wörter“')).toBeNull()
  expect(cleanSelection('Ein ganzer Satz mit Punkt.')).toBeNull()
  expect(cleanSelection('a'.repeat(MAX_WORD_LENGTH + 1))).toBeNull()
  expect(cleanSelection(42)).toBeNull()
  expect(cleanSelection('')).toBeNull()
})

test('isWordSelection accepts words and short phrases, rejects sentences and paragraphs', () => {
  expect(isWordSelection('Fernweh')).toBe(true)
  expect(isWordSelection('zwei Wörter')).toBe(true)
  expect(isWordSelection("l'éphémère")).toBe(true)
  expect(isWordSelection('C++')).toBe(true)
  expect(isWordSelection('Ein ganzer Satz mit Punkt.')).toBe(false)
  expect(isWordSelection('Muße genanntes Wort steht hier. Klick mich')).toBe(false)
  expect(isWordSelection('eins zwei drei vier fünf')).toBe(false)
  expect(isWordSelection('Guten Morgen, Welt')).toBe(false)
  expect(isWordSelection('„zitiert“')).toBe(false)
  expect(isWordSelection('a'.repeat(MAX_WORD_LENGTH + 1))).toBe(false)
  expect(isWordSelection('')).toBe(false)
})

test('sentence boundaries keep abbreviations and the selection together', () => {
  expect(sentenceStartBefore('Erster Satz. Zweiter Satz mit ')).toBe(12)
  expect(sentenceStartBefore('Sie las z. B. ')).toBe(0)
  expect(sentenceStartBefore('Text mit Dr. ')).toBe(0)
  expect(sentenceStartBefore('Ende! Danach ')).toBe(5)
  expect(sentenceStartBefore('Er kam um 5. Dann ging er. ')).toBe(26)
  expect(sentenceStartBefore("Es war's. Danach ")).toBe(9)
  expect(sentenceEndAfter(' ist schön. Danach kommt mehr.')).toBe(11)
  expect(sentenceEndAfter(' ist z. B. schön. Danach')).toBe(17)
  expect(sentenceEndAfter(' ohne Ende')).toBe(' ohne Ende'.length)

  expect(extractSentence('Sie las z. B. ', 'Bücher', ' über Reisen. Danach')).toBe(
    'Sie las z. B. Bücher über Reisen.',
  )
  expect(extractSentence('Das ', 'Fernweh', ' ist stark.')).toBe(
    'Das Fernweh ist stark.',
  )
  expect(extractSentence('Erster Satz. ', 'Fernweh', ' bleibt.')).toBe(
    'Fernweh bleibt.',
  )
})

test('cleanContext ignores a context that is only the word and bounds long text', () => {
  expect(cleanContext('  Fernweh  ', 'Fernweh')).toBe('')
  expect(cleanContext('„Fernweh“', 'Fernweh')).toBe('')
  expect(cleanContext('Ein Satz   mit\nFernweh.', 'Fernweh')).toBe(
    'Ein Satz mit Fernweh.',
  )

  const long = `${'Vorher '.repeat(80)}Fernweh${' danach'.repeat(80)}`
  const limited = cleanContext(long, 'Fernweh')
  expect(limited.length).toBeLessThanOrEqual(MAX_CONTEXT_LENGTH)
  expect(limited).toContain('Fernweh')
  expect(limited.startsWith('… ')).toBe(true)
  expect(limited.endsWith(' …')).toBe(true)
})

test('limitContextAround focuses on the word and never splits it', () => {
  const text = `${'links '.repeat(40)}Zielwort${' rechts'.repeat(40)}`
  const limited = limitContextAround(text, 'Zielwort')
  expect(limited).toContain('Zielwort')
  expect(limited.length).toBeLessThanOrEqual(MAX_CONTEXT_LENGTH)
  expect(limitContextAround('Kurz und knapp.', 'Kurz')).toBe('Kurz und knapp.')
})

test('parseManualSource keeps plain text and turns web addresses into safe links', () => {
  expect(parseManualSource('   ')).toEqual({
    ok: true,
    sourceTitle: '',
    sourceUrl: '',
  })
  expect(parseManualSource('  Buch: Kapitel 3  ')).toEqual({
    ok: true,
    sourceTitle: 'Buch: Kapitel 3',
    sourceUrl: '',
  })
  expect(parseManualSource('Dr. Müller')).toEqual({
    ok: true,
    sourceTitle: 'Dr. Müller',
    sourceUrl: '',
  })
  expect(parseManualSource('Band 3.2')).toEqual({
    ok: true,
    sourceTitle: 'Band 3.2',
    sourceUrl: '',
  })
  expect(parseManualSource('www.example.com')).toEqual({
    ok: true,
    sourceTitle: '',
    sourceUrl: 'https://www.example.com/',
  })
  expect(parseManualSource('example.com/pfad?q=1')).toEqual({
    ok: true,
    sourceTitle: '',
    sourceUrl: 'https://example.com/pfad?q=1',
  })
  expect(parseManualSource('https://example.com/a?b=1#c')).toEqual({
    ok: true,
    sourceTitle: '',
    sourceUrl: 'https://example.com/a?b=1#c',
  })
  expect(parseManualSource('http://localhost:8787/test')).toEqual({
    ok: true,
    sourceTitle: '',
    sourceUrl: 'http://localhost:8787/test',
  })

  const maxTitle = 'x'.repeat(200)
  expect(parseManualSource(maxTitle)).toEqual({
    ok: true,
    sourceTitle: maxTitle,
    sourceUrl: '',
  })

  const unsupported = parseManualSource('ftp://example.com')
  expect(unsupported.ok).toBe(false)
  if (!unsupported.ok) expect(unsupported.message).toContain('http')

  for (const invalid of ['https://', 'https:/example.com', 'www.']) {
    const result = parseManualSource(invalid)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('Link')
  }

  const longTitle = parseManualSource('x'.repeat(201))
  expect(longTitle.ok).toBe(false)
  if (!longTitle.ok) expect(longTitle.message).toContain('200')

  const longUrl = parseManualSource(`https://example.com/${'a'.repeat(2040)}`)
  expect(longUrl.ok).toBe(false)
  if (!longUrl.ok) expect(longUrl.message).toContain('2048')
})

test('saveEntry stores a new word with its first encounter', () => {
  const result = saveEntry(
    [],
    {
      word: '  „Fernweh“ ',
      context: '  Das Fernweh zog sie in die Ferne.  ',
      sourceTitle: ' Reisemagazin ',
      sourceUrl: 'https://www.example.com/reisen',
    },
    5_000,
    'new-id',
    'enc-1',
  )

  expect(result.duplicate).toBe(false)
  expect(result.addedEncounter).toBe(true)
  expect(result.reason).toBe('new')
  expect(result.entry).toEqual({
    id: 'new-id',
    word: 'Fernweh',
    note: '',
    status: 'learning',
    createdAt: 5_000,
    encounters: [
      {
        id: 'enc-1',
        context: 'Das Fernweh zog sie in die Ferne.',
        sourceTitle: 'Reisemagazin',
        sourceUrl: 'https://www.example.com/reisen',
        savedAt: 5_000,
      },
    ],
  })
  expect(result.entries).toEqual([result.entry])
})

test('saveEntry stores a note for a new word and validates its length', () => {
  const result = saveEntry(
    [],
    { word: 'Muße', note: '  Nichtstun   mit gutem Gewissen. ' },
    1_000,
    'id',
    'e1',
  )
  expect(result.reason).toBe('new')
  expect(result.entry.note).toBe('Nichtstun mit gutem Gewissen.')
  expect(result.entry.encounters).toEqual([])
  expect(result.noteFilled).toBe(false)
  expect(result.noteKept).toBe(false)

  expectVocabError(
    () =>
      saveEntry([], {
        word: 'Muße',
        note: 'x'.repeat(MAX_NOTE_LENGTH + 1),
      }),
    'note-too-long',
  )
  expectVocabError(
    () =>
      saveEntry([], {
        word: 'Ist das schön?',
        note: 'x'.repeat(MAX_NOTE_LENGTH + 1),
      }),
    'invalid-selection',
  )
})

test('saveEntry fills only an empty note on an existing word and never overwrites one', () => {
  const emptyNote = entry({ note: '', encounters: [] })
  const filled = saveEntry(
    [emptyNote],
    {
      word: 'Fernweh',
      context: 'Neuer Satz mit Fernweh.',
      note: '  Erste Notiz. ',
    },
    5_000,
    'ignored',
    'e-new',
  )
  expect(filled.reason).toBe('encounter')
  expect(filled.noteFilled).toBe(true)
  expect(filled.noteKept).toBe(false)
  expect(filled.entry.note).toBe('Erste Notiz.')
  expect(filled.entry.encounters[0]).toMatchObject({
    id: 'e-new',
    context: 'Neuer Satz mit Fernweh.',
  })

  const existing = entry({ note: 'Bleibt so.' })
  const kept = saveEntry(
    [existing],
    { word: 'Fernweh', sourceTitle: 'Anderes Buch', note: 'Neue Notiz.' },
    5_000,
    'ignored',
    'e-zwei',
  )
  expect(kept.reason).toBe('encounter')
  expect(kept.noteFilled).toBe(false)
  expect(kept.noteKept).toBe(true)
  expect(kept.entry.note).toBe('Bleibt so.')
  expect(kept.entry.encounters[0]).toMatchObject({
    sourceTitle: 'Anderes Buch',
    context: '',
  })

  const same = saveEntry(
    [existing],
    { word: 'Fernweh', sourceTitle: 'Drittes Buch', note: 'Bleibt so.' },
    6_000,
    'ignored',
    'e-drei',
  )
  expect(same.noteKept).toBe(false)
  expect(same.entry.note).toBe('Bleibt so.')
})

test('saveEntry does not change an existing word when no encounter is added', () => {
  const existing = entry({ note: '' })
  const first = existing.encounters[0]!
  const same = saveEntry(
    [existing],
    {
      word: 'Fernweh',
      context: first.context,
      sourceTitle: first.sourceTitle,
      sourceUrl: first.sourceUrl,
      note: 'Notiz',
    },
    5_000,
  )
  expect(same.reason).toBe('already-saved')
  expect(same.noteFilled).toBe(false)
  expect(same.entries).toEqual([existing])

  const full = entry({
    note: '',
    encounters: [
      encounter({ id: 'e3', savedAt: 3_000 }),
      encounter({
        id: 'e2',
        context: 'Zweiter Satz mit Fernweh.',
        savedAt: 2_000,
      }),
      encounter({
        id: 'e1',
        context: 'Dritter Satz mit Fernweh.',
        savedAt: 1_000,
      }),
    ],
  })
  const limited = saveEntry(
    [full],
    {
      word: 'Fernweh',
      context: 'Vierter Satz mit Fernweh.',
      note: 'Notiz',
    },
    9_000,
    'ignored',
    'e4',
  )
  expect(limited.reason).toBe('encounter-limit')
  expect(limited.noteFilled).toBe(false)
  expect(limited.noteKept).toBe(false)
  expect(limited.entries).toEqual([full])
})

test('saveEntry rejects sentences, unusable selections and unsafe sources', () => {
  expectVocabError(() => saveEntry([], { word: 'Ist das schön?' }), 'invalid-selection')
  expectVocabError(() => saveEntry([], { word: 'Das ist ein Satz.' }), 'invalid-selection')
  expectVocabError(() => saveEntry([], { word: '...' }), 'invalid-selection')
  expectVocabError(
    () => saveEntry([], { word: 'x'.repeat(MAX_WORD_LENGTH + 1) }),
    'invalid-selection',
  )
  expectVocabError(
    () => saveEntry([], { word: 'eins zwei drei vier fünf' }),
    'invalid-selection',
  )

  const safeTitle = saveEntry(
    [],
    { word: 'Fernweh', sourceTitle: 'Titel', sourceUrl: 'javascript:alert(1)' },
    1,
    'id',
    'e1',
  )
  expect(safeTitle.entry.encounters).toEqual([
    {
      id: 'e1',
      context: '',
      sourceTitle: 'Titel',
      sourceUrl: '',
      savedAt: 1,
    },
  ])

  const nothing = saveEntry(
    [],
    { word: 'Fernweh', sourceUrl: 'javascript:alert(1)' },
    1,
    'id',
    'e1',
  )
  expect(nothing.entry.encounters).toEqual([])
  expect(nothing.addedEncounter).toBe(false)
})

test('saving the same word again adds a new encounter and keeps status, note and creation date', () => {
  const older = entry({
    id: 'older',
    word: 'Muße',
    encounters: [encounter({ id: 'older-e1', context: 'Muße mit Muße.' })],
  })
  const existing = entry({
    status: 'known',
    note: 'Meine Notiz',
    createdAt: 1_000,
  })
  const result = saveEntry(
    [older, existing],
    {
      word: '  fernweh ',
      context: 'Neuer Satz mit Fernweh.',
      sourceTitle: 'Andere Quelle',
      sourceUrl: 'https://other.example/text',
    },
    9_000,
    'ignored-id',
    'e2',
  )

  expect(result.duplicate).toBe(true)
  expect(result.addedEncounter).toBe(true)
  expect(result.reason).toBe('encounter')
  expect(result.entry.id).toBe('one')
  expect(result.entry.status).toBe('known')
  expect(result.entry.note).toBe('Meine Notiz')
  expect(result.entry.createdAt).toBe(1_000)
  expect(result.entry.encounters.map((item) => item.id)).toEqual(['e2', 'e1'])
  expect(result.entry.encounters[0]).toMatchObject({
    context: 'Neuer Satz mit Fernweh.',
    sourceTitle: 'Andere Quelle',
    sourceUrl: 'https://other.example/text',
    savedAt: 9_000,
  })
  expect(result.entries.map((item) => item.id)).toEqual(['one', 'older'])
})

test('an identical encounter is not stored twice and does not reorder the list', () => {
  const first = entry()
  const older = entry({ id: 'older', word: 'Muße' })
  const list = [first, older]
  const result = saveEntry(
    list,
    {
      word: 'Fernweh',
      context: 'Das Fernweh zog sie in die Ferne.',
      sourceTitle: 'Geänderter Titel',
      sourceUrl: 'https://www.example.com/reisen',
    },
    9_000,
    'ignored',
    'ignored-encounter',
  )

  expect(result.duplicate).toBe(true)
  expect(result.addedEncounter).toBe(false)
  expect(result.reason).toBe('already-saved')
  expect(result.entries).toBe(list)
  expect(result.entries.map((item) => item.id)).toEqual(['one', 'older'])
  expect(result.entry.encounters).toEqual([encounter()])
})

test('a duplicate without a sentence keeps the old sentence intact and adds a clean new encounter', () => {
  const existing = entry()
  const result = saveEntry(
    [existing],
    { word: 'Fernweh', sourceTitle: 'Neue Seite', sourceUrl: 'https://neu.example/y' },
    9_000,
    'ignored',
    'e2',
  )

  expect(result.addedEncounter).toBe(true)
  expect(result.entry.encounters[0]).toEqual({
    id: 'e2',
    context: '',
    sourceTitle: 'Neue Seite',
    sourceUrl: 'https://neu.example/y',
    savedAt: 9_000,
  })
  expect(result.entry.encounters[1]).toEqual(encounter())
})

test('a word keeps at most three encounters and reports the limit instead of overwriting', () => {
  const full = entry({
    encounters: [
      encounter({ id: 'e3', savedAt: 3_000 }),
      encounter({ id: 'e2', context: 'Zweiter Satz mit Fernweh.', savedAt: 2_000 }),
      encounter({ id: 'e1', context: 'Dritter Satz mit Fernweh.', savedAt: 1_000 }),
    ],
  })
  const result = saveEntry(
    [full],
    {
      word: 'Fernweh',
      context: 'Vierter Satz mit Fernweh.',
      sourceUrl: 'https://four.example/text',
    },
    4_000,
    'ignored',
    'e4',
  )

  expect(result.duplicate).toBe(true)
  expect(result.addedEncounter).toBe(false)
  expect(result.reason).toBe('encounter-limit')
  expect(result.entries).toEqual([full])
  expect(result.entry.encounters).toHaveLength(MAX_ENCOUNTERS)

  const duplicate = saveEntry(
    [full],
    {
      word: 'Fernweh',
      context: 'Zweiter Satz mit Fernweh.',
      sourceUrl: 'https://www.example.com/reisen',
    },
    5_000,
  )
  expect(duplicate.reason).toBe('already-saved')
  expect(duplicate.entries).toEqual([full])
})

test('the dictionary refuses a new word at the limit but still accepts encounters for existing words', () => {
  let entries: VocabEntry[] = []
  for (let index = 0; index < MAX_ENTRIES; index += 1) {
    entries = saveEntry(
      entries,
      { word: `Wort${index}`, sourceUrl: `https://example.com/${index}` },
      index + 1,
      `id-${index}`,
      `enc-${index}`,
    ).entries
  }
  expect(entries).toHaveLength(MAX_ENTRIES)
  expect(entries[0]!.word).toBe(`Wort${MAX_ENTRIES - 1}`)
  expect(entries.at(-1)!.word).toBe('Wort0')

  expectVocabError(
    () =>
      saveEntry(
        entries,
        { word: 'Zusätzlich', sourceUrl: 'https://example.com/extra' },
        99_999,
        'extra',
        'extra-enc',
      ),
    'storage-full',
  )

  const duplicate = saveEntry(
    entries,
    {
      word: 'wort0',
      context: 'Neuer Satz mit Wort0.',
      sourceUrl: 'https://example.com/neu',
    },
    99_999,
    'ignored',
    'enc-new',
  )
  expect(duplicate.addedEncounter).toBe(true)
  expect(duplicate.entry.word).toBe('Wort0')
  expect(duplicate.entries).toHaveLength(MAX_ENTRIES)
  expect(duplicate.entries[0]!.id).toBe('id-0')
})

test('readEntries migrates version 1 entries and drops malformed data', () => {
  expect(readEntries(undefined)).toEqual([])
  expect(readEntries('nope')).toEqual([])

  const entries = readEntries([
    null,
    {},
    { id: '', word: 'Leer', savedAt: 1 },
    { id: 'bad-url', word: 'Falsch', savedAt: 2, sourceUrl: 'javascript:alert(1)' },
    { id: 'bad-date', word: 'Datum', savedAt: Number.NaN },
    { id: 'no-word', word: '!!', savedAt: 1 },
    { id: 'a', word: 'Fernweh', savedAt: 10, status: 'weird', context: 42 },
    { id: 'b', word: 'fernweh', savedAt: 11, status: 'known' },
    { id: 'c', word: 'Muße', savedAt: 12, status: 'known', sourceUrl: 'https://www.example.com/x' },
  ])

  expect(entries).toEqual([
    {
      id: 'bad-url',
      word: 'Falsch',
      note: '',
      status: 'learning',
      createdAt: 2,
      encounters: [],
    },
    {
      id: 'a',
      word: 'Fernweh',
      note: '',
      status: 'learning',
      createdAt: 10,
      encounters: [],
    },
    {
      id: 'c',
      word: 'Muße',
      note: '',
      status: 'known',
      createdAt: 12,
      encounters: [
        {
          id: 'c-e1',
          context: '',
          sourceTitle: '',
          sourceUrl: 'https://www.example.com/x',
          savedAt: 12,
        },
      ],
    },
  ])
})

test('readEntries reads version 2, sorts and caps encounters and neutralises unsafe values', () => {
  const stored = {
    version: 2,
    entries: [
      {
        id: 'a',
        word: 'Fernweh',
        note: '  Meine   Notiz  ',
        status: 'known',
        createdAt: 100,
        encounters: [
          { id: 'e-old', context: 'Alt mit Fernweh.', sourceTitle: 'Alt', sourceUrl: 'https://alt.example/1', savedAt: 100 },
          { id: 'e-new', context: 'Neu mit Fernweh.', sourceTitle: 'Neu', sourceUrl: 'https://neu.example/2', savedAt: 300 },
          { id: 'e-dupe', context: 'Neu mit Fernweh.', sourceTitle: 'Dupe', sourceUrl: 'https://neu.example/2', savedAt: 200 },
          { id: 'e-mid', context: 'Mittel mit Fernweh.', sourceTitle: 'Mittel', sourceUrl: 'https://mid.example/3', savedAt: 200 },
          { id: 'e-oldest', context: 'Vierter mit Fernweh.', sourceTitle: 'Vier', sourceUrl: 'javascript:alert(1)', savedAt: 50 },
        ],
      },
      { id: 'no-time', word: 'Zeit', note: '', status: 'learning', createdAt: Number.NaN, encounters: [] },
      { id: 'a', word: 'Doppelte ID', note: '', status: 'learning', createdAt: 1, encounters: [] },
      { id: 'b', word: 'fernweh', note: '', status: 'learning', createdAt: 1, encounters: [] },
      {
        id: 'c',
        word: 'C++',
        note: 'x'.repeat(MAX_NOTE_LENGTH + 10),
        status: 'learning',
        createdAt: 200,
        encounters: [
          { id: 'unsafe', context: 'Mit C++ geht es.', sourceTitle: 'Titel', sourceUrl: 'javascript:alert(1)', savedAt: 200 },
        ],
      },
      'nope',
    ],
  }

  const entries = readEntries(stored)
  expect(entries.map((item) => item.id)).toEqual(['a', 'c'])
  expect(entries[0]!.note).toBe('Meine Notiz')
  expect(entries[0]!.encounters.map((item) => item.id)).toEqual([
    'e-new',
    'e-mid',
    'e-old',
  ])
  expect(entries[1]!.note).toHaveLength(MAX_NOTE_LENGTH)
  expect(entries[1]!.encounters[0]).toMatchObject({
    id: 'unsafe',
    sourceUrl: '',
    sourceTitle: 'Titel',
  })
})

test('readEntriesWithStats rejects sentence-like or too-long words from saved data and imports', () => {
  const base = {
    note: '',
    status: 'learning',
    createdAt: 1,
    encounters: [],
  }
  const stats = readEntriesWithStats({
    version: 2,
    entries: [
      { ...base, id: 'ok', word: '  Fernweh. ' },
      { ...base, id: 'sentence', word: 'Das ist ein ganzer Satz.' },
      { ...base, id: 'five', word: 'eins zwei drei vier fünf' },
      { ...base, id: 'comma', word: 'Guten Morgen, Welt' },
      { ...base, id: 'long', word: 'a'.repeat(MAX_WORD_LENGTH + 1) },
    ],
  })

  expect(stats.entries.map((item) => item.word)).toEqual(['Fernweh'])
  expect(stats.skipped).toBe(4)
  expect(stats.overflow).toBe(0)

  // Imported entries pass the same validation as edited words.
  const imported = readEntries(stats.entries)
  expect(
    editEntry(imported, 'ok', { word: 'Fernweh', note: '' }).entry.word,
  ).toBe('Fernweh')
})

test('sentenceCount counts only encounters that contain a sentence', () => {
  const mixed = entry({
    encounters: [
      encounter({ id: 'a', context: 'Satz mit Fernweh.' }),
      encounter({ id: 'b', context: '', sourceTitle: 'Buch', sourceUrl: '' }),
      encounter({ id: 'c', context: 'Noch ein Satz mit Fernweh.' }),
    ],
  })
  expect(sentenceCount(mixed)).toBe(2)
  expect(sentenceCount(entry({ encounters: [] }))).toBe(0)
  expect(
    sentenceCount(
      entry({
        encounters: [
          encounter({ context: '', sourceTitle: 'Nur Quelle', sourceUrl: '' }),
        ],
      }),
    ),
  ).toBe(0)
})

test('editEntry updates word, note and newest sentence without touching older encounters', () => {
  const first = entry({
    encounters: [
      encounter({ id: 'e1', context: 'Neuer Satz mit Fernweh.', savedAt: 2_000 }),
      encounter({ id: 'e0', context: 'Alter Satz mit Fernweh.', savedAt: 1_000 }),
    ],
  })
  const second = entry({ id: 'two', word: 'Muße' })

  const list = [first, second]
  const result = editEntry(list, 'one', {
    word: '  Fernweh ',
    note: '  Sehnsucht   nach Orten. ',
    context: 'Geänderter Satz mit Fernweh.',
  })

  expect(result.entry.word).toBe('Fernweh')
  expect(result.entry.note).toBe('Sehnsucht nach Orten.')
  expect(result.entry.status).toBe('learning')
  expect(result.entry.createdAt).toBe(1_000)
  expect(result.entry.encounters[0]).toMatchObject({
    id: 'e1',
    context: 'Geänderter Satz mit Fernweh.',
    sourceUrl: 'https://www.example.com/reisen',
    savedAt: 2_000,
  })
  expect(result.entry.encounters[1]).toEqual(first.encounters[1])
  expect(result.entries.map((item) => item.id)).toEqual(['one', 'two'])

  const renamed = editEntry([first, second], 'two', {
    word: 'Müßiggang',
    note: 'Nichtstun.',
  })
  expect(renamed.entry.word).toBe('Müßiggang')
  expect(renamed.entry.encounters).toEqual(second.encounters)

  const noChange = editEntry(list, 'one', {
    word: 'Fernweh',
    note: '',
    context: 'Neuer Satz mit Fernweh.',
  })
  expect(noChange.entries).toBe(list)
})

test('editEntry rejects conflicts, invalid words, long notes and missing entries', () => {
  const first = entry()
  const second = entry({ id: 'two', word: 'Muße' })

  expectVocabError(
    () => editEntry([first, second], 'one', { word: 'muße', note: '' }),
    'word-exists',
  )
  expectVocabError(
    () => editEntry([first], 'one', { word: 'Ist das schön?', note: '' }),
    'invalid-selection',
  )
  expectVocabError(
    () =>
      editEntry([first], 'one', {
        word: 'Fernweh',
        note: 'x'.repeat(MAX_NOTE_LENGTH + 1),
      }),
    'note-too-long',
  )
  expectVocabError(
    () => editEntry([first], 'missing', { word: 'Fernweh', note: '' }),
    'not-found',
  )

  const cleared = editEntry([first], 'one', {
    word: 'Fernweh',
    note: '',
    context: 'Fernweh',
  })
  expect(cleared.entry.encounters[0]).toMatchObject({
    context: '',
    sourceUrl: 'https://www.example.com/reisen',
  })
})

test('remove, restore and status changes keep the list consistent and never displace words', () => {
  const entries = [
    entry({ id: 'a', word: 'A' }),
    entry({ id: 'b', word: 'B' }),
    entry({ id: 'c', word: 'C' }),
  ]

  const removed = removeEntry(entries, 'b')
  expect(removed.index).toBe(1)
  expect(removed.removed?.word).toBe('B')
  expect(removed.entries.map((item) => item.id)).toEqual(['a', 'c'])
  expect(removeEntry(entries, 'missing').removed).toBeNull()
  expect(removeEntry(entries, 'missing').entries).toBe(entries)

  const restored = restoreEntry(removed.entries, removed.removed!, removed.index)
  expect(restored.map((item) => item.id)).toEqual(['a', 'b', 'c'])
  expect(restoreEntry(restored, removed.removed!, 0).map((item) => item.id)).toEqual([
    'a',
    'b',
    'c',
  ])
  expect(restoreEntry(restored, entry({ id: 'x', word: 'X' }), 99).at(-1)?.id).toBe('x')

  let full: VocabEntry[] = []
  for (let index = 0; index < MAX_ENTRIES; index += 1) {
    full.push(entry({ id: `id-${index}`, word: `W${index}`, encounters: [] }))
  }
  expectVocabError(
    () => restoreEntry(full, entry({ id: 'extra', word: 'Extra', encounters: [] }), 0),
    'storage-full',
  )
  const freed = removeEntry(full, 'id-1')
  const refilled = restoreEntry(freed.entries, freed.removed!, freed.index)
  expect(refilled).toHaveLength(MAX_ENTRIES)
  expect(refilled.map((item) => item.id)).toEqual(full.map((item) => item.id))

  const known = setEntryStatus(entries, 'b', 'known')
  expect(known.find((item) => item.id === 'b')?.status).toBe('known')
  expect(known.find((item) => item.id === 'a')?.status).toBe('learning')
  expect(setEntryStatus(entries, 'missing', 'known')).toBe(entries)
  expect(setEntryStatus(known, 'b', 'known')).toBe(known)
})

test('encounters can be removed and restored without touching the word itself', () => {
  const first = entry({
    encounters: [
      encounter({ id: 'e2', context: 'Zweiter Satz mit Fernweh.', savedAt: 2_000 }),
      encounter({ id: 'e1', context: 'Erster Satz mit Fernweh.', savedAt: 1_000 }),
    ],
  })
  const other = entry({ id: 'two', word: 'Muße' })

  const removed = removeEncounter([first, other], 'one', 'e2')
  expect(removed.removed?.id).toBe('e2')
  expect(removed.index).toBe(0)
  expect(removed.entry?.encounters.map((item) => item.id)).toEqual(['e1'])
  expect(removed.entries.map((item) => item.id)).toEqual(['one', 'two'])

  const restored = restoreEncounter(removed.entries, 'one', removed.removed!, removed.index)
  expect(restored[0]!.encounters.map((item) => item.id)).toEqual(['e2', 'e1'])
  expect(restoreEncounter(restored, 'one', removed.removed!, 0)).toBe(restored)

  const missingEncounter = removeEncounter([first, other], 'one', 'missing')
  expect(missingEncounter.removed).toBeNull()
  expect(missingEncounter.entries).toBe(missingEncounter.entries)

  const full = entry({
    encounters: [
      encounter({ id: 'e3', savedAt: 3_000 }),
      encounter({ id: 'e2', context: 'Zweiter Satz mit Fernweh.', savedAt: 2_000 }),
      encounter({ id: 'e1', context: 'Dritter Satz mit Fernweh.', savedAt: 1_000 }),
    ],
  })
  expectVocabError(
    () =>
      restoreEncounter(
        [full],
        'one',
        encounter({ id: 'extra', context: 'Vierter Satz mit Fernweh.' }),
        0,
      ),
    'encounter-limit',
  )
  expectVocabError(
    () =>
      restoreEncounter(
        [first],
        'missing',
        encounter({ id: 'extra' }),
        0,
      ),
    'not-found',
  )
})

test('counts and filters work for text, note, all encounters and status', () => {
  const entries = [
    entry({ id: 'a', word: 'Fernweh', status: 'learning' }),
    entry({
      id: 'b',
      word: 'Muße',
      note: 'Bedeutung: Müßiggang',
      status: 'known',
      encounters: [
        encounter({
          id: 'b1',
          context: 'Muße ist kein Müßiggang.',
          sourceTitle: 'Zeitmagazin',
          sourceUrl: 'https://zeit.example/musse',
        }),
        encounter({
          id: 'b2',
          context: 'Ein alter Beleg über Muße.',
          sourceTitle: 'Almanach',
          sourceUrl: 'https://almanach.example/alt',
        }),
      ],
    }),
    entry({ id: 'c', word: 'Weltschmerz', status: 'known', encounters: [] }),
  ]

  expect(countByStatus(entries)).toEqual({ all: 3, learning: 1, known: 2 })
  expect(filterEntries(entries, '', 'all').map((item) => item.id)).toEqual(['a', 'b', 'c'])
  expect(filterEntries(entries, '', 'learning').map((item) => item.id)).toEqual(['a'])
  expect(filterEntries(entries, '', 'known').map((item) => item.id)).toEqual(['b', 'c'])
  expect(filterEntries(entries, 'müßiggang', 'all').map((item) => item.id)).toEqual(['b'])
  expect(filterEntries(entries, 'almanach', 'all').map((item) => item.id)).toEqual(['b'])
  expect(filterEntries(entries, 'alter beleg', 'all').map((item) => item.id)).toEqual(['b'])
  expect(filterEntries(entries, 'ZEIT.EXAMPLE', 'all').map((item) => item.id)).toEqual(['b'])
  expect(filterEntries(entries, 'zeit.example', 'learning')).toEqual([])
  expect(filterEntries(entries, 'Fernweh', 'known')).toEqual([])
})

test('sourceHost returns a clean hostname only for web pages', () => {
  expect(sourceHost('https://www.example.com/a/b')).toBe('example.com')
  expect(sourceHost('http://sub.example.org/')).toBe('sub.example.org')
  expect(sourceHost('javascript:alert(1)')).toBe('')
  expect(sourceHost('not a url')).toBe('')
})

test('splitContext prefers a standalone word over a substring and escapes regex characters', () => {
  expect(splitContext('Das Fernweh zog sie fort.', 'fernweh')).toEqual({
    before: 'Das ',
    match: 'Fernweh',
    after: ' zog sie fort.',
  })
  expect(splitContext('Sie lernte C++ an einem Abend.', 'C++')).toEqual({
    before: 'Sie lernte ',
    match: 'C++',
    after: ' an einem Abend.',
  })
  expect(splitContext('Die Tonaufnahme war gut. Der Ton war klar.', 'Ton')).toEqual({
    before: 'Die Tonaufnahme war gut. Der ',
    match: 'Ton',
    after: ' war klar.',
  })
  expect(splitContext('Die Tonaufnahme war gut.', 'Ton')).toEqual({
    before: 'Die ',
    match: 'Ton',
    after: 'aufnahme war gut.',
  })
  expect(splitContext('Ohne Treffer.', 'Fernweh')).toBeNull()
})

test('latestEncounter and entryLastActivity use the newest encounter or creation date', () => {
  const withEncounters = entry({
    createdAt: 100,
    encounters: [
      encounter({ id: 'new', savedAt: 300 }),
      encounter({ id: 'old', savedAt: 200 }),
    ],
  })
  expect(latestEncounter(withEncounters)?.id).toBe('new')
  expect(entryLastActivity(withEncounters)).toBe(300)
  const empty = entry({ createdAt: 120, encounters: [] })
  expect(latestEncounter(empty)).toBeNull()
  expect(entryLastActivity(empty)).toBe(120)
})

test('formatAge uses short German labels and a date for old entries', () => {
  const now = new Date('2026-12-19T12:00:00Z').getTime()
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour

  expect(formatAge(now, now)).toBe('gerade eben')
  expect(formatAge(now - 5 * minute, now)).toBe('vor 5 Min.')
  expect(formatAge(now - 2 * hour, now)).toBe('vor 2 Std.')
  expect(formatAge(now - 30 * hour, now)).toBe('gestern')
  expect(formatAge(now - 3 * day, now)).toBe('vor 3 Tagen')
  expect(formatAge(now + 10_000, now)).toBe('gerade eben')

  const old = now - 20 * day
  expect(formatAge(old, now)).toBe(
    new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' }).format(old),
  )
})
