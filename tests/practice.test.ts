import { expect, test } from 'bun:test'
import {
  PRACTICE_SIZE,
  buildPracticeIds,
  keepPracticeEncounter,
  pickPracticeEncounter,
  shuffle,
} from '../lib/practice'
import type { Encounter, VocabEntry } from '../lib/vocab'

function entry(id: string, status: VocabEntry['status'], encounters: Encounter[] = []): VocabEntry {
  return {
    id,
    word: `Wort ${id}`,
    note: '',
    status,
    createdAt: 1,
    encounters,
  }
}

function encounter(id: string, context: string): Encounter {
  return {
    id,
    context,
    sourceTitle: 'Titel',
    sourceUrl: `https://example.com/${id}`,
    savedAt: 1,
  }
}

test('buildPracticeIds selects only open words and never mutates the input', () => {
  const entries = [
    entry('a', 'learning'),
    entry('b', 'known'),
    entry('c', 'learning'),
    entry('d', 'learning'),
  ]
  const ids = buildPracticeIds(entries, () => 0.99)
  expect(ids).toEqual(['a', 'c', 'd'])
  expect(entries.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd'])
})

test('buildPracticeIds caps a session at ten words and keeps a stable order for a stable random source', () => {
  const entries = Array.from({ length: 14 }, (_, index) =>
    entry(String(index), 'learning'),
  )
  const ids = buildPracticeIds(entries, () => 0.999)
  expect(ids).toHaveLength(PRACTICE_SIZE)
  expect(ids).toEqual(entries.slice(0, 10).map((item) => item.id))
  expect(buildPracticeIds(entries, () => 0.5, 0)).toEqual([])
})

test('shuffle returns a new array with the same items', () => {
  const input = [1, 2, 3, 4]
  const shuffled = shuffle(input, () => 0)
  expect(input).toEqual([1, 2, 3, 4])
  expect(shuffled).not.toBe(input)
  expect(shuffled.slice().sort()).toEqual(input.slice().sort())
})

test('pickPracticeEncounter prefers sentences and falls back to source-only encounters', () => {
  const withContexts = entry('a', 'learning', [
    encounter('empty', ''),
    encounter('first', 'Erster Satz.'),
    encounter('second', 'Zweiter Satz.'),
  ])
  expect(pickPracticeEncounter(withContexts, () => 0)?.id).toBe('first')
  expect(pickPracticeEncounter(withContexts, () => 0.99)?.id).toBe('second')

  const withoutContext = entry('b', 'learning', [encounter('empty', '')])
  expect(pickPracticeEncounter(withoutContext, () => 0.5)?.id).toBe('empty')
  expect(pickPracticeEncounter(entry('c', 'learning'), () => 0.5)).toBeNull()
})

test('keepPracticeEncounter freezes the chosen sentence across a reveal', () => {
  const withContexts = entry('a', 'learning', [
    encounter('first', 'Erster Satz.'),
    encounter('second', 'Zweiter Satz.'),
  ])
  const chosen = withContexts.encounters[1]!
  // Even with a random source that would now pick the other sentence,
  // the question keeps its original encounter for the reveal.
  expect(keepPracticeEncounter(withContexts, chosen, () => 0)?.id).toBe('second')
  // If the saved encounter disappeared, a new one may be picked.
  expect(keepPracticeEncounter(withContexts, encounter('gone', 'Weg.'), () => 0)?.id).toBe('first')
  expect(keepPracticeEncounter(withContexts, null, () => 0.99)?.id).toBe('second')
  expect(keepPracticeEncounter(entry('b', 'learning'), null)).toBeNull()
})
