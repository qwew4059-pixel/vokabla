import { defineConfig } from 'wxt'

// Firefox is the first target. With the default target rules WXT builds
// Firefox as Manifest V2 and Chromium as Manifest V3 from the same sources.
export default defineConfig({
  browser: 'firefox',
  manifest: {
    name: 'Vokabla',
    description:
      'Speichere unbekannte Wörter beim Lesen – mit Satz und Quelle.',
    permissions: ['storage'],
    browser_specific_settings: {
      gecko: {
        id: 'vokabla@vokabla.app',
        strict_min_version: '140.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  },
})
