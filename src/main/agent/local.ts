import { cpus, totalmem } from 'node:os'
import { providerBaseUrl, type Settings } from '@shared/types'
import type { LocalStatus, PullProgress } from '@shared/local-models'
import { listModels } from './catalog.js'

/** The installed Ollama models a lesson can be written with: they run here and can call tools. */
async function ollamaModels(base: string): Promise<{ running: boolean; models: string[] }> {
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) return { running: false, models: [] }
    const { models = [] } = (await res.json()) as { models?: { name: string; capabilities?: string[] }[] }
    return {
      running: true,
      models: models
        // Older versions of Ollama do not say what a model can do.
        .filter((m) => !/[:-]cloud$/i.test(m.name) && (!m.capabilities || m.capabilities.includes('tools')))
        .map((m) => m.name)
    }
  } catch {
    return { running: false, models: [] }
  }
}

/** What this computer is, and which local engines answer on it. */
export async function localStatus(settings: Settings): Promise<LocalStatus> {
  const [splash, ollama] = await Promise.all([
    listModels({ ...settings, provider: 'splash' }),
    ollamaModels(providerBaseUrl(settings, 'ollama'))
  ])
  return {
    platform: process.platform,
    arch: process.arch,
    chip: cpus()[0]?.model ?? '',
    osVersion: process.getSystemVersion?.() ?? '',
    memory: Math.round(totalmem() / 2 ** 30),
    splash: { running: splash.ok && splash.models.length > 0, models: splash.models },
    ollama
  }
}

let pulling: AbortController | null = null

export function cancelPull(): void {
  pulling?.abort()
}

/** Has Ollama download a model. Resolves false if it was cancelled; Ollama continues a broken-off download later. */
export async function pullModel(settings: Settings, model: string, onProgress: (p: PullProgress) => void): Promise<boolean> {
  pulling?.abort()
  const mine = (pulling = new AbortController())
  // A model comes in several files. Count them together, or the bar would start over with each one.
  const files = new Map<string, { total: number; completed: number }>()
  let finished = false

  const line = (text: string): void => {
    if (!text.trim()) return
    const msg = JSON.parse(text) as { status?: string; error?: string; digest?: string; total?: number; completed?: number }
    if (msg.error) throw new Error(msg.error)
    if (msg.status === 'success') finished = true
    if (msg.digest && msg.total) files.set(msg.digest, { total: msg.total, completed: msg.completed ?? 0 })
    let total = 0
    let completed = 0
    for (const f of files.values()) {
      total += f.total
      completed += f.completed
    }
    onProgress({ model, part: total ? completed / total : null })
  }

  try {
    const res = await fetch(`${providerBaseUrl(settings, 'ollama')}/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: mine.signal
    })
    if (!res.ok || !res.body) {
      const { error } = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(error ?? `HTTP ${res.status}`)
    }
    const decoder = new TextDecoder()
    let rest = ''
    for await (const chunk of res.body) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop() ?? ''
      lines.forEach(line)
    }
    line(rest)
    if (!finished) throw new Error('The download stopped early.')
    return true
  } catch (e) {
    if (mine.signal.aborted) return false
    throw e
  } finally {
    if (pulling === mine) pulling = null
  }
}
