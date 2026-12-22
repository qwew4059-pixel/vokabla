import { expect, test } from 'bun:test'
import { VocabError } from '../lib/errors'
import {
  MESSAGE_SCOPE,
  isStorageMessage,
  isStorageResponse,
  shouldFallbackAfterSendError,
} from '../lib/storage-protocol'

test('only a missing receiver triggers the direct storage fallback', () => {
  expect(
    shouldFallbackAfterSendError(
      new Error('Could not establish connection. Receiving end does not exist.'),
    ),
  ).toBe(true)
  expect(shouldFallbackAfterSendError(new Error('Receiving end does not exist'))).toBe(true)
  expect(
    shouldFallbackAfterSendError(
      new Error('The message port closed before a response was received.'),
    ),
  ).toBe(false)
  expect(shouldFallbackAfterSendError(new VocabError('storage-full', 'voll'))).toBe(false)
  expect(shouldFallbackAfterSendError(new Error('Unexpected error'))).toBe(false)
})

test('storage responses are recognised only with a valid envelope', () => {
  expect(isStorageResponse({ ok: true, value: { entries: [] } })).toBe(true)
  expect(isStorageResponse({ ok: true })).toBe(false)
  expect(isStorageResponse({ ok: false, error: { code: 'storage-full', message: 'Voll.' } })).toBe(true)
  expect(isStorageResponse({ ok: false, error: { code: 'nope', message: 'Voll.' } })).toBe(false)
  expect(isStorageResponse({ ok: false })).toBe(false)
  expect(isStorageResponse(undefined)).toBe(false)
  expect(isStorageResponse('ok')).toBe(false)
})

test('storage messages require scope, type and payload', () => {
  expect(
    isStorageMessage({
      scope: MESSAGE_SCOPE,
      type: 'add',
      draft: { word: 'Fernweh' },
    }),
  ).toBe(true)
  expect(
    isStorageMessage({
      scope: MESSAGE_SCOPE,
      type: 'apply',
      op: { kind: 'remove', id: 'one' },
    }),
  ).toBe(true)
  expect(isStorageMessage({ scope: 'other', type: 'add', draft: {} })).toBe(false)
  expect(isStorageMessage({ scope: MESSAGE_SCOPE, type: 'add' })).toBe(false)
  expect(isStorageMessage({ scope: MESSAGE_SCOPE, type: 'apply', op: {} })).toBe(false)
  expect(isStorageMessage({ scope: MESSAGE_SCOPE, type: 'apply' })).toBe(false)
  expect(isStorageMessage(null)).toBe(false)
})
