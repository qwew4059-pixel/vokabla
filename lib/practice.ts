import type { Encounter, VocabEntry } from './vocab'

export const PRACTICE_SIZE = 10

export function shuffle<T>(
  items: readonly T[],
  random: () => number = Math.random,
): T[] {
  const result = items.slice()
  for (let index = result.length - 1; index > 0; index -= 1) {
    const roll = Math.min(1, Math.max(0, random()))
    const swapIndex = Math.min(index, Math.floor(roll * (index + 1)))
    const current = result[index]!
    result[index] = result[swapIndex]!
    result[swapIndex] = current
  }
  return result
}

/** Picks at most `limit` open words; known words never enter a session. */
export function buildPracticeIds(
  entries: VocabEntry[],
  random: () => number = Math.random,
  limit = PRACTICE_SIZE,
): string[] {
  if (limit <= 0) return []
  const open = entries
    .filter((entry) => entry.status === 'learning')
    .map((entry) => entry.id)
  return shuffle(open, random).slice(0, limit)
}

/**
 * Prefers an encounter with a sentence for a cloze test. Falls back to any
 * encounter when all saved encounters have no sentence.
 */
export function pickPracticeEncounter(
  entry: VocabEntry,
  random: () => number = Math.random,
): Encounter | null {
  const withContext = entry.encounters.filter((item) => Boolean(item.context))
  const pool = withContext.length > 0 ? withContext : entry.encounters
  if (pool.length === 0) return null
  const roll = Math.min(1, Math.max(0, random()))
  const index = Math.min(pool.length - 1, Math.floor(roll * pool.length))
  return pool[index] ?? null
}

/**
 * Keeps the encounter that was already shown for a practice question, so the
 * question and its reveal always use the same sentence. Only when the saved
 * encounter is gone does a new one get picked.
 */
export function keepPracticeEncounter(
  entry: VocabEntry,
  chosen: Encounter | null,
  random: () => number = Math.random,
): Encounter | null {
  if (chosen && entry.encounters.some((item) => item.id === chosen.id)) {
    return chosen
  }
  return pickPracticeEncounter(entry, random)
}
