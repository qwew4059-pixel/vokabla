import { browser } from 'wxt/browser'
import { STORAGE_KEY, readEntries } from '../lib/vocab'
import {
  enableWriterMode,
  handleStorageMessage,
  isStorageMessage,
} from '../lib/storage'

type BadgeApi = {
  setBadgeText(details: { text: string }): Promise<void> | void
  setBadgeBackgroundColor(details: { color: string }): Promise<void> | void
  setBadgeTextColor?(details: { color: string }): Promise<void> | void
}

function badgeApi(): BadgeApi | undefined {
  const api = browser as unknown as {
    action?: BadgeApi
    browserAction?: BadgeApi
  }
  // Chrome MV3 uses `action`, Firefox MV2 uses `browserAction`.
  return api.action ?? api.browserAction
}

export default defineBackground(() => {
  enableWriterMode()

  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isStorageMessage(message)) return undefined
    return handleStorageMessage(message)
  })

  async function updateBadge() {
    const api = badgeApi()
    if (!api) return
    try {
      const stored = await browser.storage.local.get(STORAGE_KEY)
      const count = readEntries(stored[STORAGE_KEY]).length
      await api.setBadgeBackgroundColor({ color: '#7f9a6f' })
      if (api.setBadgeTextColor) {
        try {
          await api.setBadgeTextColor({ color: '#ffffff' })
        } catch {
          // Optional API: keep the default text color.
        }
      }
      await api.setBadgeText({
        text: count === 0 ? '' : count > 99 ? '99+' : String(count),
      })
    } catch (error) {
      console.error('Vokabla: Badge konnte nicht aktualisiert werden.', error)
    }
  }

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && STORAGE_KEY in changes) void updateBadge()
  })
  void updateBadge()
})
