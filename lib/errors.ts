export const VOCAB_ERROR_CODES = [
  'invalid-selection',
  'storage-full',
  'encounter-limit',
  'word-exists',
  'note-too-long',
  'not-found',
  'unknown',
] as const

export type VocabErrorCode = (typeof VOCAB_ERROR_CODES)[number]

const KNOWN_VOCAB_ERROR_CODES: ReadonlySet<string> = new Set(VOCAB_ERROR_CODES)

export function isVocabErrorCode(value: unknown): value is VocabErrorCode {
  return typeof value === 'string' && KNOWN_VOCAB_ERROR_CODES.has(value)
}

/** An expected failure with a stable code for messages and UI states. */
export class VocabError extends Error {
  readonly code: VocabErrorCode

  constructor(code: VocabErrorCode, message: string) {
    super(message)
    this.name = 'VocabError'
    this.code = code
  }
}
