// What the guided setup for a model on the reader's own computer offers.
// Checked 2026-12-23. Splash: install/suggested-models.tsv in github.com/incoai/splash.
// Ollama: the tags and sizes on ollama.com/library, all of them models that can call tools.

export type LocalEngine = 'splash' | 'ollama'

export interface LocalModel {
  /** What the engine calls it. */
  id: string
  name: string
  /** The smallest computer it is meant for, in GB of memory. */
  memory: number
  /** The download, in GB. */
  size: number
  en: string
  de: string
}

/** Best first. A name can appear once per memory size, the largest one first. */
const SPLASH: LocalModel[] = [
  { id: 'unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M', name: 'Qwen4 35B', memory: 24, size: 37, en: 'Newest', de: 'Das neueste' },
  { id: 'unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q4_K_M', name: 'Qwen3.6 35B', memory: 36, size: 24, en: 'Fast all-rounder', de: 'Schneller Allrounder' },
  { id: 'unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q2_K_XL', name: 'Qwen3.6 35B', memory: 16, size: 14, en: 'Fast all-rounder', de: 'Schneller Allrounder' },
  { id: 'unsloth/Qwen3.8-27B-GGUF:UD-Q4_K_M', name: 'Qwen3.8 27B', memory: 36, size: 21, en: 'Thorough, but slower', de: 'Gründlich, aber langsamer' },
  { id: 'unsloth/Qwen3.8-27B-GGUF:UD-IQ3_XXS', name: 'Qwen3.8 27B', memory: 24, size: 16, en: 'Thorough, but slower', de: 'Gründlich, aber langsamer' },
  { id: 'meta-models/Muse-Glimmer-1.5-30B-GGUF:INT4-Q4_K', name: 'Muse Glimmer 1.5 30B', memory: 36, size: 23, en: "Meta's model for coding", de: 'Metas Modell fürs Programmieren' },
  { id: 'unsloth/Inkling-2-Mini-GGUF:UD-Q4_K_M', name: 'Inkling 2 Mini', memory: 36, size: 18, en: 'Smaller download', de: 'Kleinerer Download' },
  { id: 'unsloth/Inkling-2-Mini-GGUF:UD-IQ3_XXS', name: 'Inkling 2 Mini', memory: 24, size: 13, en: 'Smaller download', de: 'Kleinerer Download' },
  { id: 'unsloth/Inkling-2-Mini-GGUF:UD-Q2_K_XL', name: 'Inkling 2 Mini', memory: 16, size: 11, en: 'Smaller download', de: 'Kleinerer Download' }
]

const OLLAMA: LocalModel[] = [
  { id: 'qwen4:35b-a3b', name: 'Qwen4 35B', memory: 64, size: 37, en: 'Newest', de: 'Das neueste' },
  { id: 'qwen3.6:35b-a3b', name: 'Qwen3.6 35B', memory: 36, size: 23, en: 'Fast all-rounder', de: 'Schneller Allrounder' },
  { id: 'qwen3.8:27b', name: 'Qwen3.8 27B', memory: 32, size: 18, en: 'Thorough, but slower', de: 'Gründlich, aber langsamer' },
  { id: 'muse-glimmer-1.5:30b-q4_K', name: 'Muse Glimmer 1.5 30B', memory: 32, size: 19, en: "Meta's model for coding", de: 'Metas Modell fürs Programmieren' },
  { id: 'qwen3.5:9b', name: 'Qwen3.5 9B', memory: 16, size: 6.6, en: 'Small and quick to download', de: 'Klein und schnell geladen' },
  { id: 'qwen3.5:4b', name: 'Qwen3.5 4B', memory: 8, size: 3.3, en: 'For computers with little memory', de: 'Für Computer mit wenig Speicher' }
]

/** The models this computer can hold, best first: per name the largest variant that fits. */
export function modelsFor(engine: LocalEngine, memory: number): LocalModel[] {
  const all = engine === 'splash' ? SPLASH : OLLAMA
  const names = new Set<string>()
  return all.filter((m) => m.memory <= memory && !names.has(m.name) && !!names.add(m.name)).slice(0, 4)
}

export interface Machine {
  platform: string
  arch: string
  /** e.g. "Apple M3 Pro" */
  chip: string
  /** e.g. "26.4.1" */
  osVersion: string
  /** GB */
  memory: number
}

/** Why Splash cannot run here, or null when it can: an M3 or newer, macOS 26.4 and 16 GB. */
export function splashBlocker({ platform, arch, chip, osVersion, memory }: Machine): 'mac' | 'chip' | 'macos' | 'memory' | null {
  if (platform !== 'darwin') return 'mac'
  const generation = Number(/^Apple M(\d+)/.exec(chip)?.[1] ?? 0)
  if (arch !== 'arm64' || generation < 3) return 'chip'
  const [major = 0, minor = 0] = osVersion.split('.').map(Number)
  if (major < 26 || (major === 26 && minor < 4)) return 'macos'
  return memory < 16 ? 'memory' : null
}

/** Room for the instructions of a lesson and the code it is about. Ollama cuts off whatever does not fit. */
export const ollamaContextFor = (memory: number): number => (memory >= 16 ? 32768 : 16384)

export interface LocalStatus extends Machine {
  splash: { running: boolean; models: string[] }
  ollama: { running: boolean; models: string[] }
}

export interface PullProgress {
  model: string
  /** 0..1, or null while there is nothing to count. */
  part: number | null
}
