import { vi } from 'vitest'

// The lesson builder shares modules with components, which pull in the stores.
// Neither Electron nor a browser exists here.
vi.mock('@sentry/electron/renderer', () => ({ captureException: vi.fn(), captureMessage: vi.fn(), init: vi.fn() }))

const data = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => void data.set(k, v),
  removeItem: (k: string) => void data.delete(k),
  clear: () => data.clear()
})

// Node 20, which CI uses, has no navigator.
vi.stubGlobal('navigator', { language: 'en-US' })
