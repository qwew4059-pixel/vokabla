import { VocabError } from '../lib/errors'
import {
  cleanContext,
  cleanSelection,
  extractSentence,
} from '../lib/vocab'
import { addEntry } from '../lib/storage'
import styles from '../lib/content-bubble.css?inline'

type Rect = Pick<
  DOMRect,
  'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'
>

type Candidate = {
  word: string
  selectionText: string
  context: string
  sourceTitle: string
  sourceUrl: string
  rect: Rect
}

type Phase = 'idle' | 'saving' | 'done' | 'error'

const BLOCK_SELECTOR = [
  'p',
  'li',
  'blockquote',
  'figcaption',
  'td',
  'th',
  'dd',
  'dt',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'article',
  '[role="article"]',
  'main',
  'section',
  'div',
].join(', ')

const EDITABLE_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="textbox"]',
].join(', ')

const INVALID_SELECTION_NOTICE =
  'Nur ein Wort oder eine kurze Wendung, höchstens 4 Wörter.'
const IGNORED_KEYUP_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Tab',
  'Escape',
])

function isEditable(node: Node | null): boolean {
  if (!node) return false
  const element =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement
  return Boolean(element?.closest(EDITABLE_SELECTOR))
}

function isSelectionInEditable(range: Range): boolean {
  return (
    isEditable(range.startContainer) ||
    isEditable(range.endContainer) ||
    isEditable(range.commonAncestorContainer)
  )
}

function closestBlock(node: Node): Element | null {
  const element =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement
  return element?.closest(BLOCK_SELECTOR) ?? element ?? null
}

function tidyText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function fallbackRect(): Rect {
  const left = Math.max(10, window.innerWidth / 2 - 1)
  return {
    left,
    right: left + 2,
    top: 14,
    bottom: 14,
    width: 2,
    height: 0,
  }
}

function selectionRect(range: Range): Rect | null {
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0,
  )
  const rect =
    rects.length > 0 ? rects[rects.length - 1]! : range.getBoundingClientRect()
  if (!rect.width && !rect.height) return null
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  }
}

function isRectOnScreen(rect: Rect): boolean {
  return (
    rect.bottom >= 0 &&
    rect.top <= window.innerHeight &&
    rect.right >= 0 &&
    rect.left <= window.innerWidth
  )
}

/** Reads the sentence around the selection from the nearest text block. */
function contextForRange(range: Range, word: string): string {
  const block = closestBlock(range.startContainer)
  if (!block) return ''
  if (closestBlock(range.endContainer) !== block) return ''

  let before = ''
  let after = ''
  try {
    const pre = document.createRange()
    pre.selectNodeContents(block)
    pre.setEnd(range.startContainer, range.startOffset)
    // Keep boundary spaces: they separate the selection from its neighbours.
    before = pre.toString().replace(/\s+/g, ' ')
  } catch {
    return ''
  }
  try {
    const post = document.createRange()
    post.selectNodeContents(block)
    post.setStart(range.endContainer, range.endOffset)
    after = post.toString().replace(/\s+/g, ' ')
  } catch {
    after = ''
  }

  const selected = range.toString().replace(/\s+/g, ' ')
  if (!selected.trim()) return ''

  const sentence = extractSentence(before, selected, after)
  return cleanContext(sentence, word)
}

type Waivable<T> = { wrappedJSObject?: T }

/** Firefox content scripts see the page through Xray wrappers. */
function pageView<T>(value: T): T {
  return (value as Waivable<T> | null)?.wrappedJSObject ?? value
}

type PageWindowLike = {
  CSSStyleSheet?: typeof CSSStyleSheet
  Array?: ArrayConstructor
}

type ShadowRootLike = ShadowRoot & { adoptedStyleSheets?: CSSStyleSheet[] }

/**
 * Firefox applies the page's style-src CSP to <style> nodes in content-script
 * shadow roots. If the style sheet was blocked, adopt a constructed sheet
 * instead, built with the page's own constructors to pass the Xray boundary.
 */
function installBubbleStyles(shadow: ShadowRoot, css: string): void {
  const style = document.createElement('style')
  style.textContent = css
  shadow.append(style)
  if (style.sheet) return

  try {
    const pageWindow = pageView(window) as unknown as PageWindowLike
    const Sheet = pageWindow.CSSStyleSheet
    if (!Sheet || !('replaceSync' in Sheet.prototype)) return

    const sheet = new Sheet()
    sheet.replaceSync(css)

    const ArrayConstructor = pageWindow.Array ?? Array
    const list = new ArrayConstructor() as unknown as CSSStyleSheet[]
    list.push(sheet as unknown as CSSStyleSheet)

    const root = pageView(shadow) as unknown as ShadowRootLike
    root.adoptedStyleSheets = list
    style.remove()
  } catch (error) {
    console.error('Vokabla: Auswahlfenster konnte nicht gestaltet werden.', error)
  }
}

function mountBubble() {
  document.getElementById('vokabla-root')?.remove()

  const host = document.createElement('div')
  host.id = 'vokabla-root'
  host.style.cssText =
    'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; display: block;'

  const shadow = host.attachShadow({ mode: 'open' })
  installBubbleStyles(shadow, styles)

  const bubble = document.createElement('div')
  bubble.className = 'vk-bubble'
  bubble.setAttribute('role', 'group')
  bubble.setAttribute('aria-label', 'Vokabla: Wort speichern')
  bubble.innerHTML = `
    <span class="vk-word"></span>
    <button class="vk-save" type="button" aria-keyshortcuts="Alt+S">
      <svg class="vk-icon vk-icon-plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>
      <svg class="vk-icon vk-icon-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>
      <svg class="vk-icon vk-icon-retry" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4"></path></svg>
      <span class="vk-save-label">Speichern</span>
    </button>
    <span class="vk-status" role="status" aria-live="polite"></span>
  `

  shadow.append(bubble)
  document.documentElement.append(host)

  const wordLabel = bubble.querySelector<HTMLElement>('.vk-word')!
  const saveButton = bubble.querySelector<HTMLButtonElement>('.vk-save')!
  const saveText = bubble.querySelector<HTMLElement>('.vk-save-label')!
  const liveStatus = bubble.querySelector<HTMLElement>('.vk-status')!

  let candidate: Candidate | null = null
  let phase: Phase = 'idle'
  let isVisible = false
  let isNotice = false
  let activeSeq = 0
  let hideTimer: number | undefined
  let noticeTimer: number | undefined
  let announceTimer: number | undefined
  let repositionFrame = 0
  let keyboardSelection = false
  let restoreFocusTarget: HTMLElement | null = null

  function clearBubbleTimers() {
    window.clearTimeout(hideTimer)
    window.clearTimeout(noticeTimer)
    hideTimer = undefined
    noticeTimer = undefined
  }

  function announce(message: string) {
    window.clearTimeout(announceTimer)
    liveStatus.textContent = ''
    announceTimer = window.setTimeout(() => {
      liveStatus.textContent = message
    }, 30)
  }

  function resetControl() {
    phase = 'idle'
    bubble.classList.remove('is-error', 'is-busy')
    saveButton.classList.remove('is-done', 'is-saving')
    saveButton.disabled = false
    saveText.textContent = 'Speichern'
    saveButton.setAttribute('aria-label', 'Speichern')
  }

  function applyPhase(state: Phase, label: string) {
    phase = state
    bubble.classList.toggle('is-error', state === 'error')
    bubble.classList.toggle('is-busy', state === 'saving')
    saveButton.classList.toggle('is-done', state === 'done')
    saveButton.classList.toggle('is-saving', state === 'saving')
    saveText.textContent = label
    saveButton.disabled = state === 'saving' || state === 'done'

    const word = candidate?.word ?? ''
    const ariaLabel =
      state === 'error'
        ? `„${word}“ erneut speichern`
        : state === 'idle'
          ? `„${word}“ speichern`
          : `„${word}“: ${label}`
    saveButton.setAttribute('aria-label', ariaLabel)

    requestAnimationFrame(() => {
      if (isVisible && candidate) placeBubble(candidate.rect)
    })
  }

  function placeBubble(rect: Rect) {
    const margin = 10
    const gap = 10
    const width = bubble.offsetWidth
    const height = bubble.offsetHeight
    let left = rect.left + rect.width / 2 - width / 2
    left = Math.min(
      Math.max(left, margin),
      Math.max(margin, window.innerWidth - width - margin),
    )
    let top = rect.bottom + gap
    if (top + height > window.innerHeight - margin) {
      const above = rect.top - height - gap
      top =
        above >= margin
          ? above
          : Math.max(margin, window.innerHeight - height - margin)
    }
    bubble.style.left = `${Math.round(left)}px`
    bubble.style.top = `${Math.round(Math.max(margin, top))}px`
  }

  function hideBubble() {
    clearBubbleTimers()
    window.clearTimeout(announceTimer)
    // Invalidate any save that is still in flight; it may finish in storage,
    // but its result must never change a newer selection's bubble.
    activeSeq += 1

    const focusInBubble = shadow.activeElement === saveButton
    if (focusInBubble) {
      saveButton.blur()
      const target = restoreFocusTarget
      restoreFocusTarget = null
      if (target && target.isConnected && target !== document.body) {
        target.focus({ preventScroll: true })
      }
    } else {
      restoreFocusTarget = null
    }

    isVisible = false
    isNotice = false
    candidate = null
    bubble.classList.remove(
      'is-visible',
      'is-notice',
      'is-error',
      'is-busy',
    )
    resetControl()
    liveStatus.textContent = ''
  }

  function showForCandidate(next: Candidate, fromKeyboard: boolean) {
    clearBubbleTimers()
    activeSeq += 1
    isNotice = false
    bubble.classList.remove('is-notice')
    candidate = next
    wordLabel.textContent = next.word
    wordLabel.title = next.word
    applyPhase('idle', 'Speichern')
    placeBubble(next.rect)
    isVisible = true
    bubble.classList.add('is-visible')
    if (fromKeyboard) {
      announce(
        `${next.word} ausgewählt. Tab springt zu Speichern, Alt+S speichert.`,
      )
    }
  }

  function showNotice(message: string, rect: Rect | null) {
    hideBubble()
    clearBubbleTimers()
    isNotice = true
    bubble.classList.add('is-notice')
    wordLabel.textContent = message
    wordLabel.title = ''
    isVisible = true
    bubble.classList.add('is-visible')
    placeBubble(rect ?? fallbackRect())
    announce(message)
    noticeTimer = window.setTimeout(hideBubble, 3000)
  }

  function currentSelectionText(): string | null {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return null
    return tidyText(selection.toString())
  }

  /** A new selection must replace a finished or failed state at once. */
  function resetFinishedStateForNewSelection() {
    if (phase === 'idle' && !isNotice) return
    if (currentSelectionText() !== candidate?.selectionText) hideBubble()
  }

  function checkSelection() {
    if (phase !== 'idle' || isNotice) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      if (isVisible) hideBubble()
      return
    }

    const range = selection.getRangeAt(0)
    if (isSelectionInEditable(range)) {
      if (isVisible) hideBubble()
      return
    }

    const raw = tidyText(selection.toString())
    const word = cleanSelection(raw)
    if (!word) {
      if (isVisible) hideBubble()
      return
    }

    const rect = selectionRect(range)
    if (!rect || !isRectOnScreen(rect)) {
      if (isVisible) hideBubble()
      return
    }

    if (
      isVisible &&
      candidate &&
      candidate.word === word &&
      candidate.selectionText === raw
    ) {
      candidate.rect = rect
      placeBubble(rect)
      return
    }

    showForCandidate(
      {
        word,
        selectionText: raw,
        context: contextForRange(range, word),
        sourceTitle: document.title,
        sourceUrl: location.href,
        rect,
      },
      keyboardSelection,
    )
  }

  function reposition() {
    if (!isVisible || !candidate) return
    cancelAnimationFrame(repositionFrame)
    repositionFrame = requestAnimationFrame(() => {
      if (!isVisible || !candidate) return
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        hideBubble()
        return
      }
      const rect = selectionRect(selection.getRangeAt(0))
      if (!rect || !isRectOnScreen(rect)) {
        hideBubble()
        return
      }
      candidate.rect = rect
      placeBubble(rect)
    })
  }

  async function saveCandidate() {
    if (!candidate || phase === 'saving' || phase === 'done') return
    const activeCandidate = candidate
    const seq = ++activeSeq

    applyPhase('saving', 'Speichern …')
    try {
      const result = await addEntry({
        word: activeCandidate.word,
        context: activeCandidate.context,
        sourceTitle: activeCandidate.sourceTitle,
        sourceUrl: activeCandidate.sourceUrl,
      })
      if (seq !== activeSeq || candidate !== activeCandidate) return

      let label = 'Gespeichert'
      if (result.reason === 'encounter') {
        label = activeCandidate.context
          ? 'Weiterer Satz gespeichert'
          : 'Weitere Quelle gespeichert'
      } else if (result.reason === 'encounter-limit') {
        label = 'Schon 3 Belege gespeichert'
      } else if (result.reason === 'already-saved') {
        label = 'Schon im Wörterbuch'
      }
      applyPhase('done', label)
      announce(`${activeCandidate.word}: ${label}`)
      hideTimer = window.setTimeout(
        hideBubble,
        result.reason === 'encounter' ? 1900 : 1500,
      )
    } catch (error) {
      if (seq !== activeSeq || candidate !== activeCandidate) return
      if (
        error instanceof VocabError &&
        (error.code === 'storage-full' ||
          error.code === 'invalid-selection')
      ) {
        showNotice(error.message, activeCandidate.rect)
        return
      }
      console.error('Vokabla: Wort konnte nicht gespeichert werden.', error)
      applyPhase('error', 'Erneut versuchen')
      announce('Speichern fehlgeschlagen. Erneut versuchen.')
    }
  }

  function fromBubble(event: Event): boolean {
    return event.composedPath().includes(host)
  }

  for (const type of [
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'click',
  ]) {
    bubble.addEventListener(type, (event) => {
      event.stopPropagation()
      if (type === 'pointerdown' || type === 'mousedown') event.preventDefault()
    })
  }
  saveButton.addEventListener('click', (event) => {
    event.stopPropagation()
    void saveCandidate()
  })

  document.addEventListener(
    'keydown',
    (event) => {
      if (isVisible && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        hideBubble()
        return
      }
      if (fromBubble(event)) {
        event.stopPropagation()
        return
      }

      const altS =
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.code === 'KeyS' || event.key.toLowerCase() === 's')
      if (altS) {
        const selection = window.getSelection()
        if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
          return
        }
        const range = selection.getRangeAt(0)
        if (isSelectionInEditable(range)) return
        const raw = tidyText(selection.toString())
        const word = cleanSelection(raw)
        if (!word) {
          event.preventDefault()
          event.stopPropagation()
          const rect = selectionRect(range)
          showNotice(
            INVALID_SELECTION_NOTICE,
            rect && isRectOnScreen(rect) ? rect : null,
          )
          return
        }

        event.preventDefault()
        event.stopPropagation()
        if (phase === 'saving') return
        // The same already-saved selection stays settled. A different
        // selection replaces it, even if the done state has not timed out.
        if (phase === 'done' && candidate?.selectionText === raw) return
        if (
          candidate &&
          candidate.selectionText === raw &&
          (phase === 'idle' || phase === 'error')
        ) {
          void saveCandidate()
          return
        }
        const rect = selectionRect(range)
        showForCandidate(
          {
            word,
            selectionText: raw,
            context: contextForRange(range, word),
            sourceTitle: document.title,
            sourceUrl: location.href,
            rect: rect ?? fallbackRect(),
          },
          keyboardSelection,
        )
        void saveCandidate()
        return
      }

      if (!isVisible || isNotice) return
      if (
        keyboardSelection &&
        event.key === 'Tab' &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        if (phase === 'saving' || phase === 'done') return
        event.preventDefault()
        event.stopPropagation()
        keyboardSelection = false
        restoreFocusTarget =
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== document.body
            ? document.activeElement
            : null
        saveButton.focus({ preventScroll: true })
      }
    },
    true,
  )

  document.addEventListener(
    'keyup',
    (event) => {
      if (fromBubble(event)) {
        event.stopPropagation()
        return
      }
      if (IGNORED_KEYUP_KEYS.has(event.key)) return
      // Releasing a shortcut like Alt+S or Ctrl+C must not clear its result.
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (isEditable(event.target as Node | null)) return
      keyboardSelection = true
      resetFinishedStateForNewSelection()
      window.setTimeout(checkSelection, 0)
    },
    true,
  )

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (fromBubble(event)) return
      keyboardSelection = false
      if (isVisible) hideBubble()
    },
    true,
  )

  document.addEventListener(
    'pointerup',
    (event) => {
      if (fromBubble(event)) return
      if (event.button !== 0) return
      window.setTimeout(checkSelection, 0)
    },
    true,
  )

  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection()
    if ((!selection || selection.isCollapsed) && isVisible) hideBubble()
  })

  window.addEventListener('scroll', reposition, true)
  window.addEventListener('resize', reposition, { passive: true })
  window.addEventListener('pagehide', () => {
    clearBubbleTimers()
    window.clearTimeout(announceTimer)
    cancelAnimationFrame(repositionFrame)
  })
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main() {
    mountBubble()
  },
})
