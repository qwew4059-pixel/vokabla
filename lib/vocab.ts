import { VocabError } from './errors'

export type EntryStatus = 'learning' | 'known'
export type EntryFilter = 'all' | 'learning' | 'known'

/** One saved meeting with a word: its sentence, source and date. */
export type Encounter = {
  id: string
  context: string
  sourceTitle: string
  sourceUrl: string
  savedAt: number
}

export type VocabEntry = {
  id: string
  word: string
  note: string
  status: EntryStatus
  createdAt: number
  /** Newest first, at most MAX_ENCOUNTERS. */
  encounters: Encounter[]
}

export type EntryDraft = {
  word: string
  context?: string
  sourceTitle?: string
  sourceUrl?: string
  /** Only used for a new word or when an existing word gets its first note. */
  note?: string
}

export type EditEntryDraft = {
  word: string
  note: string
  /** Replaces the sentence of the newest encounter. Omit to keep it. */
  context?: string
}

export type SaveReason =
  | 'new'
  | 'encounter'
  | 'already-saved'
  | 'encounter-limit'

export type SaveResult = {
  entries: VocabEntry[]
  entry: VocabEntry
  duplicate: boolean
  addedEncounter: boolean
  reason: SaveReason
  /** A new encounter filled an empty note on an existing word. */
  noteFilled: boolean
  /** A supplied note was not stored because the existing note was kept. */
  noteKept: boolean
}

export type RemoveResult = {
  entries: VocabEntry[]
  removed: VocabEntry | null
  index: number
}

export type RemoveEncounterResult = {
  entries: VocabEntry[]
  entry: VocabEntry | null
  removed: Encounter | null
  index: number
}

export const STORAGE_KEY = 'vocab'
export const STORAGE_VERSION = 2
export const MAX_ENTRIES = 500
export const MAX_ENCOUNTERS = 3
export const MAX_WORD_LENGTH = 64
export const MAX_NOTE_LENGTH = 500
export const MAX_CONTEXT_LENGTH = 280
export const MAX_TITLE_LENGTH = 200
const MAX_SELECTION_WORDS = 4
const MAX_URL_LENGTH = 2048

const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g
const SENTENCE_OPENERS = /[.!?;:…]/
const QUOTES = /[„“”«»"]/
const MULTI_WORD_FORBIDDEN = /[.!?;:…,“„“”«»"]/

const INVALID_SELECTION_MESSAGE =
  'Wähle ein Wort oder eine kurze Wendung mit höchstens 4 Wörtern und 64 Zeichen.'
const STORAGE_FULL_MESSAGE = `Das Wörterbuch ist voll (${MAX_ENTRIES} Wörter). Lösche zuerst ein Wort.`
const ENCOUNTER_LIMIT_MESSAGE = `Für dieses Wort sind schon ${MAX_ENCOUNTERS} Belege gespeichert. Entferne zuerst einen Beleg.`
const NOTE_TOO_LONG_MESSAGE = `Die Notiz darf höchstens ${MAX_NOTE_LENGTH} Zeichen lang sein.`

function tidy(value: string): string {
  return value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim()
}

export function wordKey(word: string): string {
  return word.toLocaleLowerCase('de-DE')
}

/**
 * Turns a single word into the form we store. Surrounding quotes and
 * punctuation are removed, inner characters are kept.
 */
export function cleanWord(value: string): string | null {
  if (typeof value !== 'string') return null
  const word = tidy(value)
    .replace(/^[^\p{L}\p{N}+#]+|[^\p{L}\p{N}+#]+$/gu, '')
    .trim()
  if (!word || word.length > MAX_WORD_LENGTH) return null
  if (!/\p{L}/u.test(word)) return null
  return word
}

/**
 * Checks an already cleaned word or phrase. User selections and saved data
 * go through cleanSelection first.
 */
export function isWordSelection(word: string): boolean {
  if (!word || word.length > MAX_WORD_LENGTH) return false
  if (SENTENCE_OPENERS.test(word) || QUOTES.test(word)) return false
  if (word.includes(',')) return false
  return word.split(/\s+/).length <= MAX_SELECTION_WORDS
}

/**
 * Validates a raw selection before punctuation is stripped. A single word may
 * carry surrounding punctuation ("Fernweh." or "„Fernweh“"); a phrase must not
 * contain sentence punctuation, quotes or commas.
 */
export function cleanSelection(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = tidy(value)
  if (!raw) return null

  const word = cleanWord(raw)
  if (!word || !isWordSelection(word)) return null

  const rawTokens = raw.split(/\s+/)
  if (rawTokens.length === 1) return word

  if (MULTI_WORD_FORBIDDEN.test(raw)) return null
  return word
}

const ABBREVIATIONS = new Set([
  'ca',
  'bzw',
  'usw',
  'etc',
  'vgl',
  'bspw',
  'ggf',
  'evtl',
  'inkl',
  'zzgl',
  'sog',
  'dr',
  'prof',
  'mr',
  'mrs',
  'ms',
  'st',
  'nr',
  'abs',
  'art',
  'tel',
  'mrd',
  'mio',
  'hr',
  'fr',
  'ebd',
])

function isSentenceBoundary(text: string, match: RegExpExecArray): boolean {
  const punct = match[0]
  const tokenMatch = /([\p{L}\p{N}]+)$/u.exec(text.slice(0, match.index))
  const token = tokenMatch?.[1]
  if (token) {
    const lower = token.toLocaleLowerCase('de-DE')
    if (ABBREVIATIONS.has(lower)) return false
    // A single letter is only an abbreviation when it is not a number and
    // not the tail of a contraction ("war's.").
    if (/^\p{L}$/u.test(token)) {
      const before = text[match.index - token.length - 1] ?? ''
      if (!/[’']/.test(before)) return false
    }
  }
  if (!/[!?…]/.test(punct)) {
    const next = text.slice(match.index + punct.length).match(/^\s*([\s\S])/)?.[1]
    if (next && /\p{Ll}/u.test(next)) return false
  }
  return true
}

const BOUNDARY_PATTERN = /[.!?…]+[”"«»’')\]]*(?=\s|$)/g

/** Index where the sentence containing the selection starts. */
export function sentenceStartBefore(before: string): number {
  BOUNDARY_PATTERN.lastIndex = 0
  let start = 0
  for (
    let match = BOUNDARY_PATTERN.exec(before);
    match;
    match = BOUNDARY_PATTERN.exec(before)
  ) {
    if (isSentenceBoundary(before, match)) start = match.index + match[0].length
  }
  return start
}

/** Index where the sentence containing the selection ends within `after` (exclusive). */
export function sentenceEndAfter(after: string): number {
  BOUNDARY_PATTERN.lastIndex = 0
  for (
    let match = BOUNDARY_PATTERN.exec(after);
    match;
    match = BOUNDARY_PATTERN.exec(after)
  ) {
    if (isSentenceBoundary(after, match)) return match.index + match[0].length
  }
  return after.length
}

/** Joins the surrounding text into one sentence and keeps the selection intact. */
export function extractSentence(
  before: string,
  selected: string,
  after: string,
): string {
  const start = sentenceStartBefore(before)
  const end = sentenceEndAfter(after)
  return tidy(before.slice(start) + selected + after.slice(0, end))
}

function cleanTitle(value: string): string {
  return tidy(value).slice(0, MAX_TITLE_LENGTH)
}

function cleanNote(value: unknown): string {
  const note = typeof value === 'string' ? tidy(value) : ''
  if (note.length > MAX_NOTE_LENGTH) {
    throw new VocabError('note-too-long', NOTE_TOO_LONG_MESSAGE)
  }
  return note
}

function cleanSourceUrl(value: string): string {
  if (!value || value.length > MAX_URL_LENGTH) return ''
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

const URL_WITH_AUTHORITY = /^[a-z][a-z0-9+.-]*:\/\//i
const HTTP_PREFIX = /^https?:/i
const HTTP_WITH_AUTHORITY = /^https?:\/\//i
const WWW_PREFIX = /^www\./i
const BARE_DOMAIN =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i

const INVALID_SOURCE_URL_MESSAGE =
  'Der Link ist ungültig. Gib eine vollständige Adresse mit https:// ein oder speichere die Quelle als Text.'
const UNSUPPORTED_SOURCE_URL_MESSAGE =
  'Als Quelle sind nur Web-Links mit http:// oder https:// möglich.'
const SOURCE_TITLE_TOO_LONG_MESSAGE = `Die Quelle darf höchstens ${MAX_TITLE_LENGTH} Zeichen lang sein.`
const SOURCE_URL_TOO_LONG_MESSAGE = `Der Link darf höchstens ${MAX_URL_LENGTH} Zeichen lang sein.`

export type ManualSourceResult =
  | { ok: true; sourceTitle: string; sourceUrl: string }
  | { ok: false; message: string }

/**
 * Parses the optional source field of the manual add form. Plain text stays a
 * title; web addresses become validated http(s) links instead of being dropped
 * silently. Bare domains such as "www.example.com" are completed with https.
 */
export function parseManualSource(value: string): ManualSourceResult {
  const text = tidy(value)
  if (!text) return { ok: true, sourceTitle: '', sourceUrl: '' }

  const hasAuthority = URL_WITH_AUTHORITY.test(text)
  const hasHttpAuthority = HTTP_WITH_AUTHORITY.test(text)
  const looksLikeDomain = BARE_DOMAIN.test(text)
  const looksLikeLink =
    hasAuthority ||
    HTTP_PREFIX.test(text) ||
    WWW_PREFIX.test(text) ||
    looksLikeDomain

  if (!looksLikeLink) {
    if (text.length > MAX_TITLE_LENGTH) {
      return { ok: false, message: SOURCE_TITLE_TOO_LONG_MESSAGE }
    }
    return { ok: true, sourceTitle: text, sourceUrl: '' }
  }

  if (hasAuthority && !hasHttpAuthority) {
    return { ok: false, message: UNSUPPORTED_SOURCE_URL_MESSAGE }
  }
  if (HTTP_PREFIX.test(text) && !hasHttpAuthority) {
    return { ok: false, message: INVALID_SOURCE_URL_MESSAGE }
  }

  const candidate = hasHttpAuthority ? text : `https://${text}`
  if (candidate.length > MAX_URL_LENGTH) {
    return { ok: false, message: SOURCE_URL_TOO_LONG_MESSAGE }
  }
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    return { ok: false, message: INVALID_SOURCE_URL_MESSAGE }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, message: UNSUPPORTED_SOURCE_URL_MESSAGE }
  }
  const hasValidHost =
    Boolean(url.hostname) &&
    !url.hostname.startsWith('.') &&
    !url.hostname.endsWith('.')
  if (!hasValidHost || url.href.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      message: hasValidHost
        ? SOURCE_URL_TOO_LONG_MESSAGE
        : INVALID_SOURCE_URL_MESSAGE,
    }
  }
  return { ok: true, sourceTitle: '', sourceUrl: url.href }
}

/** Keeps a long context readable by cutting it around the saved word. */
export function limitContextAround(
  text: string,
  focus: string,
  max = MAX_CONTEXT_LENGTH,
): string {
  const clean = tidy(text)
  if (clean.length <= max) return clean

  const lower = clean.toLocaleLowerCase('de-DE')
  const focusLower = focus.toLocaleLowerCase('de-DE')
  const matchIndex = lower.indexOf(focusLower)
  const target = Math.max(0, matchIndex)
  const room = max - 4

  let start = Math.max(0, target - Math.floor((room - focus.length) / 2))
  let end = Math.min(clean.length, start + room)
  if (end === clean.length) start = Math.max(0, end - room)

  if (start > 0) {
    const nextSpace = clean.indexOf(' ', start + 8)
    if (nextSpace >= 0 && nextSpace < target) start = nextSpace + 1
  }
  if (end < clean.length) {
    const lastSpace = clean.lastIndexOf(' ', end)
    if (lastSpace > target + focus.length) end = lastSpace
  }

  const prefix = start > 0 ? '… ' : ''
  const suffix = end < clean.length ? ' …' : ''
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`
}

export function cleanContext(value: string, word: string): string {
  if (typeof value !== 'string') return ''
  const limited = limitContextAround(value, word)
  const context = tidy(limited)
  if (!context) return ''
  const bare = cleanWord(context)
  if (bare && wordKey(bare) === wordKey(word)) return ''
  return context
}

function optionalString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function makeId(now: number): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Public id helper for new entries and encounters outside this module. */
export function createId(now = Date.now()): string {
  return makeId(now)
}

export function encounterKey(
  encounter: Pick<Encounter, 'context' | 'sourceUrl' | 'sourceTitle'>,
): string {
  return `${encounter.context}\u0000${encounter.sourceUrl || encounter.sourceTitle}`
}

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function parseEncounter(
  raw: unknown,
  word: string,
  fallbackId: string,
): Encounter | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (!validTimestamp(item.savedAt)) return null

  const context = cleanContext(optionalString(item.context), word)
  const sourceTitle = cleanTitle(optionalString(item.sourceTitle))
  const sourceUrl = cleanSourceUrl(optionalString(item.sourceUrl))
  if (!context && !sourceTitle && !sourceUrl) return null

  const id =
    typeof item.id === 'string' && item.id.trim() ? item.id : fallbackId
  return { id, context, sourceTitle, sourceUrl, savedAt: item.savedAt }
}

function readEncounters(
  raw: Record<string, unknown>,
  word: string,
  entryId: string,
): Encounter[] {
  const encounters: Encounter[] = []
  const seen = new Set<string>()

  if (Array.isArray(raw.encounters)) {
    raw.encounters.forEach((item, index) => {
      const encounter = parseEncounter(item, word, `${entryId}-e${index + 1}`)
      if (!encounter) return
      const key = encounterKey(encounter)
      if (seen.has(key)) return
      seen.add(key)
      encounters.push(encounter)
    })
    return encounters
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, MAX_ENCOUNTERS)
  }

  // Version 1 stored one context and one source directly on the entry.
  if (validTimestamp(raw.savedAt)) {
    const legacy = parseEncounter(
      {
        id: `${entryId}-e1`,
        context: raw.context,
        sourceTitle: raw.sourceTitle,
        sourceUrl: raw.sourceUrl,
        savedAt: raw.savedAt,
      },
      word,
      `${entryId}-e1`,
    )
    if (legacy) encounters.push(legacy)
  }
  return encounters
}

export type EntryReadStats = {
  entries: VocabEntry[]
  /** Records that were invalid or duplicated. */
  skipped: number
  /** Valid, unique records beyond the 500-word limit. */
  overflow: number
}

/**
 * Reads version 2 entries, migrates version 1 entries on the fly and reports
 * what was skipped. Invalid records and unsafe URLs are dropped or neutralised.
 */
export function readEntriesWithStats(value: unknown): EntryReadStats {
  let items: unknown[] | null = null
  if (Array.isArray(value)) items = value
  else if (value && typeof value === 'object') {
    const entries = (value as Record<string, unknown>).entries
    if (Array.isArray(entries)) items = entries
  }
  const stats: EntryReadStats = { entries: [], skipped: 0, overflow: 0 }
  if (!items) return stats

  const seenWords = new Set<string>()
  const seenIds = new Set<string>()

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      stats.skipped += 1
      continue
    }
    const raw = item as Record<string, unknown>
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!id || seenIds.has(id)) {
      stats.skipped += 1
      continue
    }
    const word =
      typeof raw.word === 'string' ? cleanSelection(raw.word) : null
    if (!word) {
      stats.skipped += 1
      continue
    }

    const createdAt = raw.createdAt ?? raw.savedAt
    if (!validTimestamp(createdAt)) {
      stats.skipped += 1
      continue
    }

    const key = wordKey(word)
    if (seenWords.has(key)) {
      stats.skipped += 1
      continue
    }
    seenIds.add(id)
    seenWords.add(key)

    if (stats.entries.length >= MAX_ENTRIES) {
      stats.overflow += 1
      continue
    }

    stats.entries.push({
      id,
      word,
      note:
        typeof raw.note === 'string'
          ? tidy(raw.note).slice(0, MAX_NOTE_LENGTH)
          : '',
      status: raw.status === 'known' ? 'known' : 'learning',
      createdAt,
      encounters: readEncounters(raw, word, id),
    })
  }

  return stats
}

export function readEntries(value: unknown): VocabEntry[] {
  return readEntriesWithStats(value).entries
}

function buildEncounter(
  draft: EntryDraft,
  word: string,
  now: number,
  id: string,
): Encounter | null {
  const context = cleanContext(draft.context ?? '', word)
  const sourceTitle = cleanTitle(draft.sourceTitle ?? '')
  const sourceUrl = cleanSourceUrl(draft.sourceUrl ?? '')
  if (!context && !sourceTitle && !sourceUrl) return null
  return { id, context, sourceTitle, sourceUrl, savedAt: now }
}

/**
 * Adds a word, or adds a new encounter to an existing word. Existing words
 * keep their status, note and creation date. Nothing is silently displaced:
 * a full dictionary rejects new words and a word keeps at most three sentences.
 */
export function saveEntry(
  entries: VocabEntry[],
  draft: EntryDraft,
  now = Date.now(),
  id = makeId(now),
  encounterId = makeId(now),
): SaveResult {
  const word = cleanSelection(draft.word)
  if (!word) throw new VocabError('invalid-selection', INVALID_SELECTION_MESSAGE)
  const note = cleanNote(draft.note)

  const key = wordKey(word)
  const existingIndex = entries.findIndex(
    (entry) => wordKey(entry.word) === key,
  )
  const incoming = buildEncounter(draft, word, now, encounterId)

  if (existingIndex >= 0) {
    const existing = entries[existingIndex]!
    if (
      !incoming ||
      existing.encounters.some(
        (encounter) => encounterKey(encounter) === encounterKey(incoming),
      )
    ) {
      return {
        entries,
        entry: existing,
        duplicate: true,
        addedEncounter: false,
        reason: 'already-saved',
        noteFilled: false,
        noteKept: false,
      }
    }
    if (existing.encounters.length >= MAX_ENCOUNTERS) {
      return {
        entries,
        entry: existing,
        duplicate: true,
        addedEncounter: false,
        reason: 'encounter-limit',
        noteFilled: false,
        noteKept: false,
      }
    }

    const noteFilled = Boolean(note) && !existing.note
    const noteKept =
      Boolean(note) && Boolean(existing.note) && existing.note !== note
    const merged: VocabEntry = {
      ...existing,
      ...(noteFilled ? { note } : {}),
      encounters: [incoming, ...existing.encounters].sort(
        (a, b) => b.savedAt - a.savedAt,
      ),
    }
    const next = entries.slice()
    next.splice(existingIndex, 1)
    next.unshift(merged)
    return {
      entries: next,
      entry: merged,
      duplicate: true,
      addedEncounter: true,
      reason: 'encounter',
      noteFilled,
      noteKept,
    }
  }

  if (entries.length >= MAX_ENTRIES) {
    throw new VocabError('storage-full', STORAGE_FULL_MESSAGE)
  }

  const entry: VocabEntry = {
    id,
    word,
    note,
    status: 'learning',
    createdAt: now,
    encounters: incoming ? [incoming] : [],
  }
  return {
    entries: [entry, ...entries],
    entry,
    duplicate: false,
    addedEncounter: Boolean(incoming),
    reason: 'new',
    noteFilled: false,
    noteKept: false,
  }
}

export function editEntry(
  entries: VocabEntry[],
  id: string,
  draft: EditEntryDraft,
): { entries: VocabEntry[]; entry: VocabEntry } {
  const index = entries.findIndex((entry) => entry.id === id)
  if (index < 0) throw new VocabError('not-found', 'Eintrag nicht gefunden.')
  const entry = entries[index]!

  const word = cleanSelection(draft.word)
  if (!word) throw new VocabError('invalid-selection', INVALID_SELECTION_MESSAGE)

  const note = cleanNote(draft.note)

  const key = wordKey(word)
  if (
    entries.some(
      (item, itemIndex) =>
        itemIndex !== index && wordKey(item.word) === key,
    )
  ) {
    throw new VocabError(
      'word-exists',
      'Dieses Wort steht schon im Wörterbuch.',
    )
  }

  let encounters = entry.encounters
  if (typeof draft.context === 'string' && encounters.length > 0) {
    const latest = encounters[0]!
    const context = cleanContext(draft.context, word)
    if (context !== latest.context) {
      const updatedLatest: Encounter = { ...latest, context }
      const hasSource =
        Boolean(updatedLatest.sourceTitle) || Boolean(updatedLatest.sourceUrl)
      encounters =
        !context && !hasSource
          ? encounters.slice(1)
          : [updatedLatest, ...encounters.slice(1)]
    }
  }

  if (
    word === entry.word &&
    note === entry.note &&
    encounters === entry.encounters
  ) {
    return { entries, entry }
  }

  const updated: VocabEntry = { ...entry, word, note, encounters }
  return {
    entries: entries.map((item, itemIndex) =>
      itemIndex === index ? updated : item,
    ),
    entry: updated,
  }
}

export function removeEntry(entries: VocabEntry[], id: string): RemoveResult {
  const index = entries.findIndex((entry) => entry.id === id)
  if (index < 0) return { entries, removed: null, index: -1 }
  return {
    entries: [...entries.slice(0, index), ...entries.slice(index + 1)],
    removed: entries[index]!,
    index,
  }
}

export function restoreEntry(
  entries: VocabEntry[],
  entry: VocabEntry,
  index: number,
): VocabEntry[] {
  const key = wordKey(entry.word)
  if (entries.some((item) => item.id === entry.id || wordKey(item.word) === key)) {
    return entries
  }
  if (entries.length >= MAX_ENTRIES) {
    throw new VocabError('storage-full', STORAGE_FULL_MESSAGE)
  }
  const at = Math.max(0, Math.min(index, entries.length))
  return [...entries.slice(0, at), entry, ...entries.slice(at)]
}

export function setEntryStatus(
  entries: VocabEntry[],
  id: string,
  status: EntryStatus,
): VocabEntry[] {
  const index = entries.findIndex((entry) => entry.id === id)
  if (index < 0 || entries[index]!.status === status) return entries
  return entries.map((entry) =>
    index >= 0 && entry.id === id ? { ...entry, status } : entry,
  )
}

export function removeEncounter(
  entries: VocabEntry[],
  entryId: string,
  encounterId: string,
): RemoveEncounterResult {
  const entryIndex = entries.findIndex((entry) => entry.id === entryId)
  if (entryIndex < 0) {
    return { entries, entry: null, removed: null, index: -1 }
  }
  const entry = entries[entryIndex]!
  const index = entry.encounters.findIndex((item) => item.id === encounterId)
  if (index < 0) {
    return { entries, entry, removed: null, index: -1 }
  }
  const removed = entry.encounters[index]!
  const updated: VocabEntry = {
    ...entry,
    encounters: [
      ...entry.encounters.slice(0, index),
      ...entry.encounters.slice(index + 1),
    ],
  }
  return {
    entries: entries.map((item, itemIndex) =>
      itemIndex === entryIndex ? updated : item,
    ),
    entry: updated,
    removed,
    index,
  }
}

export function restoreEncounter(
  entries: VocabEntry[],
  entryId: string,
  encounter: Encounter,
  index: number,
): VocabEntry[] {
  const entryIndex = entries.findIndex((entry) => entry.id === entryId)
  if (entryIndex < 0) throw new VocabError('not-found', 'Eintrag nicht gefunden.')
  const entry = entries[entryIndex]!

  const key = encounterKey(encounter)
  if (entry.encounters.some((item) => encounterKey(item) === key)) {
    return entries
  }
  if (entry.encounters.length >= MAX_ENCOUNTERS) {
    throw new VocabError('encounter-limit', ENCOUNTER_LIMIT_MESSAGE)
  }

  const at = Math.max(0, Math.min(index, entry.encounters.length))
  const updated: VocabEntry = {
    ...entry,
    encounters: [
      ...entry.encounters.slice(0, at),
      encounter,
      ...entry.encounters.slice(at),
    ],
  }
  return entries.map((item, itemIndex) =>
    itemIndex === entryIndex ? updated : item,
  )
}

/** Number of saved encounters that include a sentence. */
export function sentenceCount(entry: VocabEntry): number {
  let count = 0
  for (const encounter of entry.encounters) {
    if (encounter.context) count += 1
  }
  return count
}

export function latestEncounter(entry: VocabEntry): Encounter | null {
  return entry.encounters[0] ?? null
}

export function entryLastActivity(entry: VocabEntry): number {
  return entry.encounters[0]?.savedAt ?? entry.createdAt
}

export function countByStatus(
  entries: VocabEntry[],
): Record<EntryFilter, number> {
  const counts: Record<EntryFilter, number> = {
    all: entries.length,
    learning: 0,
    known: 0,
  }
  for (const entry of entries) counts[entry.status] += 1
  return counts
}

export function filterEntries(
  entries: VocabEntry[],
  query: string,
  filter: EntryFilter,
): VocabEntry[] {
  const needle = query.trim().toLocaleLowerCase('de-DE')
  return entries.filter((entry) => {
    if (filter !== 'all' && entry.status !== filter) return false
    if (!needle) return true
    const fields = [
      entry.word,
      entry.note,
      ...entry.encounters.flatMap((encounter) => [
        encounter.context,
        encounter.sourceTitle,
        sourceHost(encounter.sourceUrl),
      ]),
    ]
    return fields.some((value) =>
      value.toLocaleLowerCase('de-DE').includes(needle),
    )
  })
}

export function sourceHost(url: string): string {
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol)) return ''
    return parsed.hostname.replace(/^www\./i, '')
  } catch {
    return ''
  }
}

/**
 * Finds the word in its context. A standalone occurrence wins over a
 * substring inside another word ("Ton" in "Tonaufnahme").
 */
export function splitContext(
  context: string,
  word: string,
): { before: string; match: string; after: string } | null {
  if (!context || !word) return null
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  let found: RegExpExecArray | null = null
  try {
    const bounded = new RegExp(
      `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`,
      'iu',
    )
    found = bounded.exec(context)
  } catch {
    found = null
  }
  if (!found) found = new RegExp(escaped, 'iu').exec(context)
  if (!found) return null

  return {
    before: context.slice(0, found.index),
    match: found[0],
    after: context.slice(found.index + found[0].length),
  }
}

export function formatAge(savedAt: number, now = Date.now()): string {
  const diff = Math.max(0, now - savedAt)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'gestern'
  if (days < 7) return `vor ${days} Tagen`
  return new Intl.DateTimeFormat('de-DE', {
    day: 'numeric',
    month: 'short',
  }).format(savedAt)
}
