import {
  countByStatus,
  sourceHost,
  type Encounter,
  type VocabEntry,
} from './vocab'

/**
 * Escapes characters that would otherwise turn saved text into Markdown
 * formatting or raw HTML. Line breaks are flattened so one value stays one line.
 */
function escapeText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]<>])/g, '\\$1')
}

function markdownSource(encounter: Encounter): string {
  const url = /^https?:\/\//i.test(encounter.sourceUrl)
    ? encounter.sourceUrl.replace(/[<>]/g, '')
    : ''
  const title = encounter.sourceTitle ? escapeText(encounter.sourceTitle) : ''

  if (url && title) return `[${title}](<${url}>)`
  if (url) {
    const host = sourceHost(url)
    return host ? `[${escapeText(host)}](<${url}>)` : `<${url}>`
  }
  return title
}

function contentLines(entry: VocabEntry): string[] {
  const lines: string[] = []
  const note = entry.note ? escapeText(entry.note) : ''
  if (note) lines.push(`**Notiz:** ${note}`, '')

  for (const encounter of entry.encounters) {
    const context = encounter.context ? escapeText(encounter.context) : ''
    const source = markdownSource(encounter)
    if (!context && !source) continue
    if (context) lines.push(`> ${context}`)
    if (source) {
      if (context) lines.push('>')
      lines.push(`> Quelle: ${source}`)
    }
    lines.push('')
  }

  if (lines.length === 0) lines.push('_Noch keine Notiz oder Sätze gespeichert._', '')
  return lines
}

function entryLines(entry: VocabEntry): string[] {
  return [`### ${escapeText(entry.word)}`, '', ...contentLines(entry)]
}

/**
 * A readable list of all words, grouped by status. Useful for notes apps,
 * printing or sharing. It is not a backup: restoring needs serializeBackup.
 */
export function serializeMarkdown(
  entries: VocabEntry[],
  now = Date.now(),
): string {
  const counts = countByStatus(entries)
  const date = new Intl.DateTimeFormat('de-DE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now)
  const wordLabel = counts.all === 1 ? 'Wort' : 'Wörter'
  const lines = [
    '# Vokabla – Lernliste',
    '',
    `Stand: ${date} · ${counts.all} ${wordLabel} (${counts.learning} offen, ${counts.known} sicher)`,
    '',
  ]

  if (entries.length === 0) {
    lines.push('_Noch keine Wörter gespeichert._', '')
    return lines.join('\n')
  }

  const groups: Array<[string, VocabEntry[]]> = [
    ['Offen', entries.filter((entry) => entry.status === 'learning')],
    ['Sicher', entries.filter((entry) => entry.status === 'known')],
  ]
  for (const [title, group] of groups) {
    if (group.length === 0) continue
    lines.push(`## ${title}`, '')
    for (const entry of group) lines.push(...entryLines(entry))
  }

  return `${lines.join('\n').trimEnd()}\n`
}

/** One entry as Markdown, ready to paste into a note or a chat. */
export function formatEntryMarkdown(entry: VocabEntry): string {
  const lines = [`**${escapeText(entry.word)}**`, '', ...contentLines(entry)]
  return lines.join('\n').trimEnd()
}
