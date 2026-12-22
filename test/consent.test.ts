import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AI_DECLINED, DEFAULT_SETTINGS, PROVIDERS, aiAllowed, aiRecipient, type Provider, type Settings } from '../src/shared/types'

let saved: Settings
vi.mock('../src/main/store/settings.js', () => ({ getSettings: async () => saved }))
vi.mock('../src/main/agent/model.js', () => ({
  makeModel: async (s: Settings) => {
    if (!s.apiKeys?.[s.provider]) throw new Error('No Anthropic API key.')
  }
}))
import { answerAiConsent, requireAiConsent } from '../src/main/agent/consent'

const using = (provider: Provider, over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, provider, ...over })

describe('who receives the code', () => {
  it('is nobody for a model on this computer', () => {
    for (const p of ['ollama', 'splash', 'lmstudio', 'custom'] as Provider[]) expect(aiRecipient(using(p, { model: 'm' }))).toBeNull()
  })
  it('is somebody for every other provider', () => {
    for (const p of Object.keys(PROVIDERS) as Provider[]) {
      if (PROVIDERS[p].group !== 'local') expect(aiRecipient(using(p)), p).not.toBeNull()
    }
  })
  it('is somebody when a local provider points elsewhere, or at an Ollama cloud model', () => {
    expect(aiRecipient(using('custom', { baseUrls: { custom: 'https://llm.example.com/v1' } }))?.host).toBe('llm.example.com')
    expect(aiRecipient(using('custom', { baseUrls: { custom: 'http://localhost.example.com' } }))).not.toBeNull()
    expect(aiRecipient(using('ollama', { model: 'gpt-oss:120b-cloud' }))?.name).toBe('Ollama Cloud')
  })
  it('needs a new yes for another provider or another address', () => {
    const ok = using('anthropic', { aiConsent: [aiRecipient(using('anthropic'))!.id] })
    expect(aiAllowed(ok)).toBe(true)
    expect(aiAllowed({ ...ok, provider: 'openai' })).toBe(false)
    expect(aiAllowed({ ...ok, baseUrls: { anthropic: 'https://proxy.example.com' } })).toBe(false)
  })
})

describe('asking', () => {
  const window = () => ({ once: vi.fn(), removeListener: vi.fn(), isDestroyed: () => false, send: vi.fn() }) as any
  const allow = () => (saved = { ...saved, aiConsent: [aiRecipient(saved)!.id] })
  beforeEach(() => {
    answerAiConsent(false)
    saved = using('anthropic', { apiKeys: { anthropic: 'test' } })
  })

  it('asks once for calls that arrive together, and lets them through on yes', async () => {
    const w = window()
    const calls = Promise.all([requireAiConsent(w), requireAiConsent(w)])
    await vi.waitFor(() => expect(w.send).toHaveBeenCalled())
    allow()
    answerAiConsent(true)
    await calls
    await requireAiConsent(w)
    expect(w.send).toHaveBeenCalledTimes(1)
  })
  it('stops the call on no, and asks again next time', async () => {
    const w = window()
    for (const n of [1, 2]) {
      const call = expect(requireAiConsent(w)).rejects.toThrow(AI_DECLINED)
      await vi.waitFor(() => expect(w.send).toHaveBeenCalledTimes(n))
      answerAiConsent(false)
      await call
    }
  })
  it('does not take a yes that was never saved', async () => {
    const w = window()
    const call = expect(requireAiConsent(w)).rejects.toThrow(AI_DECLINED)
    await vi.waitFor(() => expect(w.send).toHaveBeenCalled())
    answerAiConsent(true)
    await call
  })
  it('mentions a missing key before asking', async () => {
    const w = window()
    saved = using('anthropic')
    await expect(requireAiConsent(w)).rejects.toThrow(/API key/)
    expect(w.send).not.toHaveBeenCalled()
  })
})
