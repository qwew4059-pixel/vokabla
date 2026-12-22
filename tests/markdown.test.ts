import { expect, test } from 'bun:test'
import { formatEntryMarkdown, serializeMarkdown } from '../lib/markdown'
import type { Encounter, VocabEntry } from '../lib/vocab'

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

const NOW = new Date(2026, 11, 21, 12, 0, 0).getTime()

test('serializeMarkdown creates a readable list grouped by status', () => {
  const entries = [
    entry({ note: 'Sehnsucht nach fernen Orten.', status: 'learning' }),
    entry({
      id: 'two',
      word: 'Muße',
      status: 'known',
      note: 'Nichtstun mit gutem Gewissen.',
      encounters: [
        encounter({
          id: 'e2',
          context: 'Muße braucht einen stillen Nachmittag.',
          sourceTitle: 'Morgenblatt',
          sourceUrl: 'https://morgenblatt.example/musse',
          savedAt: 2_000,
        }),
        encounter({
          id: 'e1',
          context: 'Sie nannte es Muße.',
          sourceTitle: 'Buch',
          sourceUrl: '',
          savedAt: 1_000,
        }),
      ],
    }),
  ]

  const markdown = serializeMarkdown(entries, NOW)
  expect(markdown).toBe(
    `# Vokabla – Lernliste

Stand: 21. Dezember 2026 · 2 Wörter (1 offen, 1 sicher)

## Offen

### Fernweh

**Notiz:** Sehnsucht nach fernen Orten.

> Das Fernweh zog sie in die Ferne.
>
> Quelle: [Reisemagazin](<https://www.example.com/reisen>)

## Sicher

### Muße

**Notiz:** Nichtstun mit gutem Gewissen.

> Muße braucht einen stillen Nachmittag.
>
> Quelle: [Morgenblatt](<https://morgenblatt.example/musse>)

> Sie nannte es Muße.
>
> Quelle: Buch
`,
  )
})

test('serializeMarkdown omits empty groups and handles entries without content', () => {
  const onlyOpen = serializeMarkdown([entry({ encounters: [] })], NOW)
  expect(onlyOpen).toContain('## Offen')
  expect(onlyOpen).not.toContain('## Sicher')
  expect(onlyOpen).toContain('_Noch keine Notiz oder Sätze gespeichert._')

  const empty = serializeMarkdown([], NOW)
  expect(empty).toContain('0 Wörter (0 offen, 0 sicher)')
  expect(empty).toContain('_Noch keine Wörter gespeichert._')
  expect(empty).not.toContain('## Offen')
})

test('serializeMarkdown uses the host for links without a title', () => {
  const markdown = serializeMarkdown(
    [
      entry({
        encounters: [
          encounter({
            sourceTitle: '',
            sourceUrl: 'https://www.sprachjournal.example/a(b)',
          }),
        ],
      }),
    ],
    NOW,
  )
  expect(markdown).toContain(
    'Quelle: [sprachjournal.example](<https://www.sprachjournal.example/a(b)>)',
  )
})

test('serializeMarkdown escapes Markdown and HTML characters from saved text', () => {
  const markdown = serializeMarkdown(
    [
      entry({
        word: 'C*plus',
        note: 'Bedeutung mit _Unterstrich_ und [Klammern] <b>fett</b>.',
        encounters: [
          encounter({
            context: 'Ein Satz mit C*plus und `Code` <script>alert(1)</script>.',
            sourceTitle: 'Titel [mit] *Zeichen*',
            sourceUrl: 'https://example.com/text',
          }),
        ],
      }),
    ],
    NOW,
  )
  expect(markdown).toContain('### C\\*plus')
  expect(markdown).toContain(
    '**Notiz:** Bedeutung mit \\_Unterstrich\\_ und \\[Klammern\\] \\<b\\>fett\\</b\\>.',
  )
  expect(markdown).toContain(
    '> Ein Satz mit C\\*plus und \\`Code\\` \\<script\\>alert(1)\\</script\\>.',
  )
  expect(markdown).toContain(
    'Quelle: [Titel \\[mit\\] \\*Zeichen\\*](<https://example.com/text>)',
  )
  expect(markdown).not.toContain('<script>')
  expect(markdown).not.toContain('<b>')
})

test('formatEntryMarkdown returns one entry without its status heading', () => {
  const markdown = formatEntryMarkdown(
    entry({
      status: 'known',
      note: 'Sehnsucht nach fernen Orten.',
      encounters: [
        encounter(),
        encounter({
          id: 'e0',
          context: 'Früher sagte man Fernweh dazu.',
          sourceTitle: '',
          sourceUrl: '',
          savedAt: 500,
        }),
      ],
    }),
  )
  expect(markdown).toBe(
    `**Fernweh**

**Notiz:** Sehnsucht nach fernen Orten.

> Das Fernweh zog sie in die Ferne.
>
> Quelle: [Reisemagazin](<https://www.example.com/reisen>)

> Früher sagte man Fernweh dazu.`,
  )
})
