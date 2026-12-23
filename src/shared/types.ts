import type { LocalStatus, PullProgress } from './local-models'
// Shared types — the contract between the main process (git + agent) and the renderer (UI).

// ---------------------------------------------------------------------------
// Diff model
// ---------------------------------------------------------------------------

export type DiffLineType = 'add' | 'del' | 'context'

export interface DiffLine {
  type: DiffLineType
  content: string
  /** 1-based line number in the old file (null for added lines). */
  oldLine: number | null
  /** 1-based line number in the new file (null for deleted lines). */
  newLine: number | null
}

export interface DiffHunk {
  header: string
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: DiffLine[]
}

export type FileChangeKind = 'added' | 'deleted' | 'modified' | 'renamed'

export interface DiffFile {
  /** Path in the feature branch (or old path if deleted). */
  path: string
  oldPath: string | null
  kind: FileChangeKind
  language: string
  additions: number
  deletions: number
  binary: boolean
  hunks: DiffHunk[]
}

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

/**
 * One selectable ref in the branch picker. Local branches and remote-tracking
 * branches are both listed (a local `feature` and `origin/feature` are separate
 * entries) so the reader can diff either side explicitly instead of guessing
 * which one git will resolve.
 */
export interface BranchInfo {
  /** The ref as passed to git: `main` or `origin/feature-x`. */
  name: string
  /** Display name with any remote prefix stripped: `feature-x`. */
  short: string
  kind: 'local' | 'remote'
  /** Remote name for remote-tracking refs (`origin`), null for local ones. */
  remote: string | null
  /** True for the branch currently checked out in the working tree. */
  current: boolean
  sha: string
  /** Subject line of the tip commit. */
  subject: string
  /** Tip commit time, unix ms — used for recency sorting and "2d ago". */
  committedAt: number
  /**
   * For a local branch, the remote-tracking ref it's compared against: its
   * configured upstream, or `origin/<name>` when one exists. Null when the
   * branch only exists locally (nothing to be ahead of).
   */
  upstream: string | null
  /** Commits this local branch has that its upstream doesn't. */
  ahead: number
  /** Commits the upstream has that this local branch doesn't. */
  behind: number
  /** For a remote ref: whether a local branch of the same name exists. */
  hasLocal?: boolean
}

/** Result of enumerating a repo's branches, plus how fresh the remote data is. */
export interface BranchList {
  branches: BranchInfo[]
  /** Checked-out branch name, or '' in a detached HEAD. */
  current: string
  defaultBase: string
  /** Whether this listing was preceded by a successful `git fetch`. */
  fetched: boolean
  /** Why the fetch failed (offline, no remote, auth), if it did. */
  fetchError: string | null
  /** Unix ms the listing was produced. */
  fetchedAt: number
}

/**
 * How a journey was started: 'pr' walks a branch-vs-branch diff; 'topic' walks
 * the codebase at one commit, guided by a question ("how does auth work?").
 * Topic journeys reuse the DiffSummary shape with an empty file list so the
 * whole pipeline (IPC, caching, worktrees, sections) works unchanged.
 */
export type JourneyMode = 'pr' | 'topic'

export interface DiffSummary {
  repoPath: string
  base: string
  feature: string
  /** Defaults to 'pr' when absent (older cached sessions). */
  mode?: JourneyMode
  /** The question/topic driving a topic journey. */
  topic?: string
  // Resolved commit SHAs of the two endpoints, captured when the diff was
  // computed. Used to key the walkthrough cache so a moved/different branch
  // regenerates instead of serving a stale or cross-loaded walkthrough.
  baseSha: string
  featureSha: string
  mergeBase: string | null
  files: DiffFile[]
  totalAdditions: number
  totalDeletions: number
  /** origin could not be asked when this was computed; there may be newer commits. */
  localOnly?: boolean
}

// ---------------------------------------------------------------------------
// Settings — the provider registry
// ---------------------------------------------------------------------------

export type Provider =
  // Model providers, straight to the source
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'xai'
  | 'deepseek'
  | 'mistral'
  // Gateways — one key, many models
  | 'opencodego'
  | 'opencodezen'
  | 'openrouter'
  | 'github'
  | 'groq'
  | 'cerebras'
  | 'together'
  | 'fireworks'
  // Local & bring-your-own endpoint
  | 'ollama'
  | 'splash'
  | 'lmstudio'
  | 'custom'
  // Enterprise clouds
  | 'bedrock'
  | 'bedrock-proxy'
  | 'vertex'
  | 'azure'

/**
 * The wire protocol a provider speaks. This — not the provider id — decides
 * which LangChain chat model gets built, which is why most new providers are a
 * single registry entry and no new code: they all speak `openai` at a
 * different base URL.
 */
export type ProviderWire =
  /** POST {baseUrl}/chat/completions */
  | 'openai'
  /** POST {baseUrl}/responses */
  | 'responses'
  /** POST {baseUrl}/messages */
  | 'anthropic'
  /** Gemini generateContent */
  | 'google'
  | 'ollama'
  | 'azure'
  | 'bedrock'
  | 'bedrock-proxy'
  | 'vertex'

/**
 * A gateway that fronts several labs serves each model on the protocol that
 * lab speaks, so the wire can't be a property of the provider alone. 'auto'
 * asks the gateway's own catalog which one to use; anything else pins it.
 */
export type WireChoice = ProviderWire | 'auto'

/** Which heading a provider sits under in the Settings picker. */
export type ProviderGroup = 'lab' | 'gateway' | 'local' | 'cloud'

export const PROVIDER_GROUPS: { id: ProviderGroup; label: string }[] = [
  { id: 'lab', label: 'Model providers' },
  { id: 'gateway', label: 'Gateways — one key, many models' },
  { id: 'local', label: 'Local & custom endpoints' },
  { id: 'cloud', label: 'Enterprise clouds' }
]

export interface ProviderSpec {
  label: string
  wire: ProviderWire
  group: ProviderGroup
  /** One line on what this provider is, shown under the picker. */
  blurb: string
  /** Default API base URL. Every provider with an editable endpoint has one. */
  baseUrl?: string
  /** Env vars consulted, in order, when no key is saved in Settings. */
  envKeys?: string[]
  /** Where to get a key — shown in the key field's hint. */
  keyUrl?: string
  /**
   * Local servers that work without a key. One that can be told to ask for a
   * key lists its `envKeys` as well, and Settings offers the field as optional.
   */
  keyless?: boolean
  /** Serves exactly the models it lists: asking for any other is a mistake. */
  fixedModels?: boolean
  /** Suggested model ids. A hint for the picker, never a closed set. */
  models: string[]
  /**
   * This gateway routes each model on its lab's own protocol, so the wire is
   * resolved per model from `{baseUrl}/v1/models` rather than fixed here.
   */
  multiWire?: boolean
  /** Extra request headers this provider asks clients to send. */
  headers?: Record<string, string>
}

/**
 * Everything Glassbox knows about a provider. Adding an OpenAI-compatible
 * service means adding one entry here — the model factory and the Settings
 * screen are both driven off this table.
 */
export const PROVIDERS: Record<Provider, ProviderSpec> = {
  anthropic: {
    label: 'Anthropic',
    wire: 'anthropic',
    group: 'lab',
    blurb: 'Claude, direct from Anthropic. The best results for this kind of code reading.',
    baseUrl: 'https://api.anthropic.com',
    envKeys: ['ANTHROPIC_API_KEY'],
    keyUrl: 'console.anthropic.com/settings/keys',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1', 'claude-opus-4-8']
  },
  openai: {
    label: 'OpenAI',
    wire: 'responses',
    group: 'lab',
    blurb: 'GPT models on the Responses API.',
    baseUrl: 'https://api.openai.com/v1',
    envKeys: ['OPENAI_API_KEY'],
    keyUrl: 'platform.openai.com/api-keys',
    models: ['gpt-6.1-terra', 'gpt-6.1-terra-pro', 'gpt-6.1-sol', 'gpt-6-luna', 'gpt-6-astra']
  },
  google: {
    label: 'Google Gemini',
    wire: 'google',
    group: 'lab',
    blurb: 'Gemini through AI Studio — a generous free tier to try Glassbox on.',
    baseUrl: 'https://generativelanguage.googleapis.com',
    envKeys: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'],
    keyUrl: 'aistudio.google.com/apikey',
    models: ['gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.7-flash']
  },
  xai: {
    label: 'xAI',
    wire: 'openai',
    group: 'lab',
    blurb: 'Grok, with a large context window.',
    baseUrl: 'https://api.x.ai/v1',
    envKeys: ['XAI_API_KEY'],
    keyUrl: 'console.x.ai',
    models: ['grok-4.7', 'grok-4.6']
  },
  deepseek: {
    label: 'DeepSeek',
    wire: 'openai',
    group: 'lab',
    blurb: 'Strong coding models at a low price per token.',
    baseUrl: 'https://api.deepseek.com/v1',
    envKeys: ['DEEPSEEK_API_KEY'],
    keyUrl: 'platform.deepseek.com/api_keys',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  mistral: {
    label: 'Mistral',
    wire: 'openai',
    group: 'lab',
    blurb: 'Mistral and Codestral, hosted in the EU.',
    baseUrl: 'https://api.mistral.ai/v1',
    envKeys: ['MISTRAL_API_KEY'],
    keyUrl: 'console.mistral.ai/api-keys',
    models: ['mistral-large-latest', 'mistral-medium-latest', 'codestral-latest']
  },

  opencodego: {
    label: 'OpenCode Go',
    wire: 'openai',
    group: 'gateway',
    multiWire: true,
    blurb: 'A flat monthly subscription covering ~28 coding models. Built for agents like this one.',
    baseUrl: 'https://opencode.ai/inference/go',
    envKeys: ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY'],
    keyUrl: 'opencode.ai/auth',
    models: [
      'kimi-k3.1-pro',
      'gpt-6-luna',
      'claude-haiku-5-5',
      'grok-4.7',
      'gemini-4-argon',
      'glm-5.3',
      'deepseek-v4-pro',
      'qwen3.8-max',
      'minimax-m3',
      'kimi-k3',
      'mimo-v2.6-pro',
      'hy4-preview',
      'longcat-2.0',
      'beam-free'
    ]
  },
  opencodezen: {
    label: 'OpenCode Zen',
    wire: 'openai',
    group: 'gateway',
    multiWire: true,
    blurb: 'OpenCode pay-as-you-go: the full catalog, billed per request, including Opus and GPT.',
    baseUrl: 'https://opencode.ai/inference',
    envKeys: ['OPENCODE_ZEN_API_KEY', 'OPENCODE_API_KEY'],
    keyUrl: 'opencode.ai/auth',
    models: [
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
      'gpt-6.1-sol',
      'gpt-6-luna',
      'gemini-4-argon',
      'grok-4.7',
      'kimi-k3',
      'glm-5.3',
      'minimax-m3',
      'qwen3.8-max',
      'beam-free'
    ]
  },
  openrouter: {
    label: 'OpenRouter',
    wire: 'openai',
    group: 'gateway',
    blurb: 'Several hundred models behind one key, with per-model pricing.',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKeys: ['OPENROUTER_API_KEY'],
    keyUrl: 'openrouter.ai/keys',
    models: [
      'anthropic/claude-opus-5.5',
      'anthropic/claude-sonnet-5.5',
      'openai/gpt-6.1-terra',
      'google/gemini-4-argon',
      'x-ai/grok-4.7',
      'deepseek/deepseek-v4.1-flash',
      'moonshotai/kimi-k3.1-pro',
      'z-ai/glm-5.3'
    ],
    headers: { 'HTTP-Referer': 'https://github.com/mikexkllr/glassbox-ai', 'X-Title': 'Glassbox' }
  },
  github: {
    label: 'GitHub Models',
    wire: 'openai',
    group: 'gateway',
    blurb: 'Free, rate-limited inference for anyone with a GitHub token.',
    baseUrl: 'https://models.github.ai/inference',
    envKeys: ['GITHUB_MODELS_TOKEN', 'GITHUB_TOKEN'],
    keyUrl: 'github.com/settings/personal-access-tokens',
    models: ['openai/gpt-5', 'openai/gpt-5-mini', 'xai/grok-3']
  },
  groq: {
    label: 'Groq',
    wire: 'openai',
    group: 'gateway',
    blurb: 'Open-weight models served fast enough that prefetching whole chapters is cheap.',
    baseUrl: 'https://api.groq.com/openai/v1',
    envKeys: ['GROQ_API_KEY'],
    keyUrl: 'console.groq.com/keys',
    models: ['moonshotai/kimi-k2-instruct', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b']
  },
  cerebras: {
    label: 'Cerebras',
    wire: 'openai',
    group: 'gateway',
    blurb: 'The same open-weight models, faster still.',
    baseUrl: 'https://api.cerebras.ai/v1',
    envKeys: ['CEREBRAS_API_KEY'],
    keyUrl: 'cloud.cerebras.ai',
    models: ['qwen-3-coder-480b', 'llama-3.3-70b']
  },
  together: {
    label: 'Together',
    wire: 'openai',
    group: 'gateway',
    blurb: 'A broad open-weight catalog.',
    baseUrl: 'https://api.together.xyz/v1',
    envKeys: ['TOGETHER_API_KEY'],
    keyUrl: 'api.together.ai/settings/api-keys',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-Coder-480B-A35B-Instruct']
  },
  fireworks: {
    label: 'Fireworks',
    wire: 'openai',
    group: 'gateway',
    blurb: 'Open-weight models with function calling.',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    envKeys: ['FIREWORKS_API_KEY'],
    keyUrl: 'fireworks.ai/account/api-keys',
    models: ['accounts/fireworks/models/kimi-k2-instruct', 'accounts/fireworks/models/qwen3-coder-480b-a35b-instruct']
  },

  ollama: {
    label: 'Ollama',
    wire: 'ollama',
    group: 'local',
    blurb: 'Models on your own machine. Nothing leaves it, and every chapter is free.',
    baseUrl: 'http://localhost:11434',
    keyless: true,
    models: ['qwen3.5:9b', 'qwen3.5:4b', 'qwen3.8:27b', 'qwen3.6:35b-a3b', 'muse-glimmer-1.5:30b-q4_K', 'qwen4:35b-a3b']
  },
  splash: {
    label: 'Splash',
    wire: 'openai',
    group: 'local',
    blurb: 'Splash on your own Mac. It serves the model you started it with: hit Load models, or leave the model empty.',
    baseUrl: 'http://127.0.0.1:8000/v1',
    envKeys: ['SPLASH_API_KEY'],
    keyless: true,
    fixedModels: true,
    models: []
  },
  lmstudio: {
    label: 'LM Studio',
    wire: 'openai',
    group: 'local',
    blurb: "LM Studio's local server. Load a model there, then hit Load models.",
    baseUrl: 'http://localhost:1234/v1',
    keyless: true,
    models: []
  },
  custom: {
    label: 'OpenAI-compatible',
    wire: 'openai',
    group: 'local',
    blurb: 'Any endpoint that speaks /chat/completions — vLLM, llama.cpp, LiteLLM, a corporate gateway.',
    baseUrl: 'http://localhost:8000/v1',
    envKeys: ['OPENAI_COMPATIBLE_API_KEY'],
    models: []
  },

  bedrock: {
    label: 'Bedrock',
    wire: 'bedrock',
    group: 'cloud',
    blurb: 'AWS Bedrock with SigV4 credentials.',
    keyless: true,
    models: [
      'anthropic.claude-sonnet-4-5-20250929-v1:0',
      'anthropic.claude-3-5-sonnet-20241022-v2:0',
      'anthropic.claude-3-5-haiku-20241022-v1:0'
    ]
  },
  'bedrock-proxy': {
    label: 'Bedrock (proxy)',
    wire: 'bedrock-proxy',
    group: 'cloud',
    blurb: 'A gateway that speaks the Bedrock Converse API but authenticates with a bearer token.',
    envKeys: ['AWS_BEARER_TOKEN_BEDROCK'],
    models: [
      'anthropic.claude-sonnet-4-5-20250929-v1:0',
      'anthropic.claude-opus-4-1-20250805-v1:0',
      'anthropic.claude-3-5-sonnet-20241022-v2:0',
      'anthropic.claude-3-5-haiku-20241022-v1:0'
    ]
  },
  vertex: {
    label: 'Vertex AI',
    wire: 'vertex',
    group: 'cloud',
    blurb: 'Google Cloud, authenticated by your gcloud application-default credentials.',
    keyless: true,
    models: ['claude-opus-4-8', 'gemini-2.0-flash', 'gemini-1.5-pro']
  },
  azure: {
    label: 'Azure OpenAI',
    wire: 'azure',
    group: 'cloud',
    blurb: 'An Azure OpenAI deployment. The model is your deployment name.',
    envKeys: ['AZURE_OPENAI_API_KEY'],
    models: []
  }
}

export const PROVIDER_LABELS = Object.fromEntries(
  (Object.keys(PROVIDERS) as Provider[]).map((p) => [p, PROVIDERS[p].label])
) as Record<Provider, string>

export const PROVIDER_MODELS = Object.fromEntries(
  (Object.keys(PROVIDERS) as Provider[]).map((p) => [p, PROVIDERS[p].models])
) as Record<Provider, string[]>

export interface Settings {
  provider: Provider
  model: string

  /** API key per provider, so switching providers doesn't lose the last key. */
  apiKeys?: Partial<Record<Provider, string>>
  /**
   * Base URL per provider, overriding {@link ProviderSpec.baseUrl}. For the
   * OpenCode gateways this is the inference root — the per-protocol path
   * (`/openai/v1`, `/anthropic/v1`, …) is appended per model.
   */
  baseUrls?: Partial<Record<Provider, string>>
  /** Pin a multi-protocol gateway to one wire instead of asking its catalog. */
  wires?: Partial<Record<Provider, WireChoice>>

  // --- Legacy flat fields. Folded into the maps above when settings load, and
  // --- still written so an older build reading the same config keeps working.
  /** @deprecated use `apiKeys.anthropic` */
  anthropicApiKey?: string
  /** @deprecated use `apiKeys.opencodezen` */
  opencodeZenApiKey?: string
  /** @deprecated use `baseUrls.opencodezen` */
  opencodeZenBaseUrl?: string
  /** @deprecated use `baseUrls.ollama` */
  ollamaBaseUrl?: string
  /** @deprecated use `baseUrls['bedrock-proxy']` */
  bedrockProxyEndpoint?: string
  /** @deprecated use `apiKeys['bedrock-proxy']` */
  bedrockProxyApiKey?: string

  // Ollama sampling controls — genuinely Ollama-only, so not in the registry.
  ollamaNumCtx?: number
  ollamaTemperature?: number
  ollamaTopP?: number
  ollamaTopK?: number
  ollamaRepeatPenalty?: number
  ollamaNumPredict?: number
  ollamaKeepAlive?: string
  // Bedrock
  bedrockRegion?: string
  awsAccessKeyId?: string
  awsSecretAccessKey?: string
  // Vertex
  vertexProject?: string
  vertexLocation?: string
  // Azure OpenAI
  azureEndpoint?: string
  azureApiVersion?: string
  /**
   * Language the lessons and the learning UI are written in. 'auto' follows the
   * OS locale. The agent is told to write every explanation in this language.
   */
  language?: LessonLanguage
  // Investigation budget per section.
  maxFilesPerSection: number
  // Generate the next section in the background while reading the current one.
  prefetchNext: boolean
  // Whether the user consented to anonymous crash reporting via Sentry.
  // undefined = not yet asked, true = opted in, false = declined.
  telemetry?: boolean
  /** Ids of the AI providers the reader allowed to receive code, see {@link aiRecipient}. */
  aiConsent?: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  apiKeys: {},
  baseUrls: {},
  wires: {},
  // A lesson takes about 11,000 tokens before the model has read much code.
  ollamaNumCtx: 16384,
  ollamaTemperature: 0,
  ollamaTopP: 0.9,
  ollamaTopK: 40,
  ollamaRepeatPenalty: 1.1,
  ollamaNumPredict: -1,
  ollamaKeepAlive: '5m',
  bedrockRegion: 'us-east-1',
  vertexLocation: 'us-central1',
  azureApiVersion: '2024-10-21',
  maxFilesPerSection: 20,
  prefetchNext: false,
  language: 'auto'
}

/** The languages lessons can be written in. 'auto' = follow the OS locale. */
export type LessonLanguage = 'auto' | 'en' | 'de'

export const LESSON_LANGUAGES: { id: LessonLanguage; label: string; hint: string }[] = [
  { id: 'auto', label: 'Follow my system', hint: 'Use the language your OS is set to' },
  { id: 'en', label: 'English', hint: 'Lessons and explanations in English' },
  { id: 'de', label: 'Deutsch', hint: 'Lektionen und Erklaerungen auf Deutsch' }
]

/** Turn the setting (plus an OS/browser locale) into a concrete language. */
export function resolveLanguage(language: LessonLanguage | undefined, locale: string): 'en' | 'de' {
  if (language === 'de' || language === 'en') return language
  return /^de\b/i.test(locale) ? 'de' : 'en'
}

/** The source code, linked in the app. */
export const REPO_URL = 'https://github.com/mikexkllr/glassbox-ai'

/** What the agent writes its explanations in, spelled out for the prompt. */
export const LANGUAGE_NAME: Record<'en' | 'de', string> = { en: 'English', de: 'German (Deutsch)' }

/** The provider's endpoint: the user's override, else the registry default. */
export function providerBaseUrl(settings: Settings, provider: Provider = settings.provider): string {
  const url = settings.baseUrls?.[provider] || PROVIDERS[provider].baseUrl || ''
  return url.replace(/\/+$/, '')
}

/** Who gets the reader's code with these settings, or null while it stays on this computer. */
export function aiRecipient(settings: Settings): { id: string; name: string; host: string; gateway: boolean } | null {
  const { provider } = settings
  const spec = PROVIDERS[provider]
  // Azure keeps its address in a field of its own; Bedrock and Vertex have none.
  const url = provider === 'azure' ? settings.azureEndpoint ?? '' : providerBaseUrl(settings)
  let host = ''
  try {
    host = new URL(url).host
  } catch {
    // no address, or a half-typed one: the provider's name has to do
  }
  if (/^(localhost|127(\.\d+){3}|\[::1\])(:\d+)?$/i.test(host)) {
    // Ollama runs its ":cloud" models on its own servers, behind the local address.
    if (provider !== 'ollama' || !/[:-]cloud$/i.test(settings.model)) return null
    return { id: 'ollama@cloud', name: 'Ollama Cloud', host: 'ollama.com', gateway: false }
  }
  return { id: `${provider}@${host}`, name: spec.label, host, gateway: spec.group === 'gateway' }
}

/** Whether code may be sent with these settings: it stays here, or the reader said yes to this provider. */
export function aiAllowed(settings: Settings): boolean {
  const who = aiRecipient(settings)
  return !who || !!settings.aiConsent?.includes(who.id)
}

/** The error of a call the reader did not allow. The renderer translates it. */
export const AI_DECLINED = 'Nothing was sent: permission to share code with the AI provider is missing.'

/** The key saved in Settings. Environment fallbacks live in the main process. */
export function providerApiKey(settings: Settings, provider: Provider = settings.provider): string {
  return settings.apiKeys?.[provider] ?? ''
}

/** How this provider's model should be reached, if the user pinned it. */
export function providerWire(settings: Settings, provider: Provider = settings.provider): WireChoice {
  const spec = PROVIDERS[provider]
  return settings.wires?.[provider] || (spec.multiWire ? 'auto' : spec.wire)
}

// ---------------------------------------------------------------------------
// Walkthrough — the agent's structured output
// ---------------------------------------------------------------------------

/** A reference into the diff/repo a piece of explanation is anchored to. */
export interface CodeAnchor {
  file: string
  startLine: number
  endLine: number
}

/** One word from a section's small glossary, explained without jargon. */
export interface PlainTerm {
  /** The term as the code or the explanation uses it, e.g. "IPC". */
  term: string
  /** What it means, in one everyday sentence. */
  plain: string
}

/**
 * The plain-language groundwork a reader gets BEFORE any code: the idea in one
 * or two jargon-free sentences, an everyday comparison, and the handful of
 * words they need to follow along. This is what makes a lesson approachable to
 * someone who has never seen this codebase.
 */
export interface Primer {
  idea: string
  /** An everyday comparison for the idea. Optional. */
  analogy?: string
  terms: PlainTerm[]
}

/**
 * A stripped-down illustration of one code block: a few lines that show the
 * shape of the idea without the real code's noise. Shown before the real block,
 * and always labelled as simplified so nobody mistakes it for the repo's code.
 */
export interface MiniExample {
  /** One line: what this simplified snippet shows. */
  caption: string
  /** 3-8 lines of simplified code. */
  code: string
}

export interface ChunkStory {
  /** What the chunk does. */
  what: string
  /** How it fits into the overall change. */
  fits: string
  /** What calls it / what it calls (call-site context). */
  calledBy: string
  /** A subtle point, edge case, or watch-out worth knowing. Optional. */
  gotcha?: string
}

/**
 * One stop of the line-by-line reading: a few consecutive lines and what they
 * say, in plain words. This is what teaches someone to READ code rather than to
 * read about it.
 */
export interface ReadStep {
  startLine: number
  endLine: number
  /** The lines, read out loud in everyday language. */
  plain: string
  /** The notation itself explained ("=> makes a small function") — shown to people new to code. */
  syntax?: string
}

/** One thing to try in a {@link WhatIf}: an input, the lines that run for it, and what comes out. */
export interface WhatIfCase {
  input: string
  /** 1-based line numbers (new file numbering) that execute for this input. */
  lines: number[]
  result: string
  why: string
}

/** An interactive block: change the input, watch which lines run and what comes out. */
export interface WhatIf extends CodeAnchor {
  question: string
  cases: WhatIfCase[]
}

/** One box in a concept picture. */
export interface ConceptNode {
  id: string
  label: string
  /** A single emoji. */
  icon: string
  /** What this part is for, in everyday words. */
  plain: string
}

/** One hop in a concept picture: something travels from one box to another. */
export interface ConceptStep {
  from: string
  to: string
  label: string
}

/** The idea as a picture the reader steps through, before any code. */
export interface ConceptDiagram {
  caption: string
  nodes: ConceptNode[]
  steps: ConceptStep[]
}

/** 'context' = not part of a diff — existing code explored in a topic journey. */
export type ChunkChangeKind = 'added' | 'modified' | 'removed' | 'context'

/** A "predict before you read" question about one block, asked while only its code is visible. */
export interface ChunkCheck {
  question: string
  options: string[]
  correctIndex: number
  explanation: string
}

export interface WalkChunk extends CodeAnchor {
  id: string
  title: string
  /** What happened to this block. */
  changeKind: ChunkChangeKind
  /** One always-visible line: what changed here (shown even in gist mode). */
  gist: string
  story: ChunkStory
  /** The lesson's question for this block. Absent on older cached sessions — lessons fall back to a gist question. */
  check?: ChunkCheck
  /** A simplified version of this block's idea, taught before the real code. Absent on older cached sessions. */
  mini?: MiniExample
  /** The block read line by line. Absent on older cached sessions. */
  read?: ReadStep[]
}

export type SymbolKind = 'variable' | 'function' | 'type' | 'constant' | 'parameter' | 'import' | 'other'

/** Hover explanation for a symbol: what it is, where it came from, what it holds here. */
export interface InlineExplanation {
  symbol: string
  file: string
  line: number
  kind: SymbolKind
  gist: string
  deep: string
}

export interface TraceStep {
  file: string
  line: number
  label: string
  exampleValue?: string
}

/** A value the reader can watch flow through the change. */
export interface TraceableValue {
  id: string
  name: string
  description: string
  steps: TraceStep[]
}

export interface SelfCheck {
  prompt: string
  answer: string
}

export type FindingSeverity = 'bug' | 'smell' | 'nit' | 'question'

/**
 * A potential issue the agent — acting as a reviewer — spotted in a section.
 * It's the quarry for the Bug Hunt: kept hidden behind a vague `hint` until the
 * reader spots it (or reveals it), then the deep `explanation` teaches the why.
 */
export interface ReviewFinding {
  id: string
  file: string
  startLine: number
  endLine: number
  severity: FindingSeverity
  /** Short label, shown once found/revealed. */
  title: string
  /** A vague nudge shown during the hunt — points at the area, not the answer. */
  hint: string
  /** The deep "why this is a problem" explanation, revealed on find. */
  explanation: string
  /** How a reviewer would ask for it to be fixed. Optional. */
  suggestion?: string
}

/**
 * A flag the reader raised while reviewing — either a hit on a {@link ReviewFinding}
 * or their own free-form concern. Feeds the final review draft and the rewards.
 */
export interface UserFinding {
  id: string
  sectionId: string
  file: string
  startLine: number
  endLine: number
  note: string
  severity: FindingSeverity
  /** The ReviewFinding this flag matched, if any. */
  matchedId?: string
  /** 0-100 substance score from the AI for a free-form (unmatched) flag. */
  aiScore?: number
  createdAt: number
}

/** The AI's verdict on a free-form user flag (anti-farming + teaching). */
export interface FindingAssessment {
  score: number // 0-100: how real/substantiated the concern is
  verdict: string // one short line
  reasoning: string // why it is (or isn't) a genuine issue, grounded in the code
  severity: FindingSeverity
}

/**
 * A hands-on "your turn" exercise built from a chapter's code: the reader
 * completes starter code in a tiny editor and the AI scores their attempt
 * against the reference solution. The chapter's coding mini-game.
 */
export interface CodingChallenge {
  id: string
  title: string
  /** The task in plain language: what to implement/complete and why it matters here. */
  brief: string
  /** Language of the snippet, e.g. "typescript" — display only. */
  language: string
  /** Starter code containing a clearly marked gap (e.g. a TODO) the reader fills in. */
  starterCode: string
  /** The reference solution — used to score the attempt, revealed afterwards. */
  referenceSolution: string
  /** 1-3 progressive hints; each one the reader takes shaves the reward. */
  hints: string[]
  difficulty: 'easy' | 'medium' | 'hard'
}

export interface QuizQuestion {
  id: string
  question: string
  options: string[]
  correctIndex: number
  explanation: string
}

/** What an architecture question probes. */
export type ArchFacet = 'shape' | 'data' | 'flow' | 'boundary' | 'risk'

export interface ArchQuestion {
  id: string
  facet: ArchFacet
  question: string
  options: string[]
  correctIndex: number
  explanation: string
}

/**
 * The guess-first warm-up played BEFORE any section: the system at 10,000 feet —
 * its shape, the data structures it moves around, the order things happen in.
 * The point is to commit to a mental model (and find out where it's wrong)
 * before reading a single line of the diff.
 */
export interface ArchChallenge {
  /** What the stages describe, e.g. "one diff, from branch pick to rendered walkthrough". */
  flowLabel?: string
  /** 3-6 stages of the main flow, in the real order — shuffled for the reader to sort. */
  stages: string[]
  /** High-level multiple-choice guesses about the architecture. */
  questions: ArchQuestion[]
}

/** Result of the AI scoring a user's free-text answer. */
export interface ScoreResult {
  score: number // 0-100
  verdict: string // one short line
  good: string // what the user got right
  missing: string // what they missed or got wrong
}

export type ReviewDecision = 'approve' | 'request_changes' | 'comment'

export interface ReviewDraft {
  decision: ReviewDecision
  summary: string
  positives: string[]
  concerns: string[]
  body: string
}

/** One section of the walkthrough — returned by submit_walkthrough_section. */
export interface WalkthroughSection {
  id: string
  title: string
  plainSummaryGist: string
  plainSummaryDeep: string
  /** The plain-language idea taught before any code. Absent on older cached sessions. */
  primer?: Primer
  /** The idea as a steppable picture. Absent on older cached sessions. */
  diagram?: ConceptDiagram
  /** "Change the input, watch what runs." Absent on older cached sessions. */
  whatIf?: WhatIf
  files: string[]
  chunks: WalkChunk[]
  inlineExplanations: InlineExplanation[]
  traceableValues: TraceableValue[]
  selfCheck?: SelfCheck
  /** Brilliant-style "aha" insights / gotchas about this code. */
  insights: string[]
  /** Quiz questions to test understanding (and earn coins). */
  quiz: QuizQuestion[]
  /** A hands-on coding exercise built from this section's code. Optional. */
  codingChallenge?: CodingChallenge
  /** Potential issues a reviewer might flag — the quarry for the Bug Hunt. */
  reviewFindings: ReviewFinding[]
  /** Files the agent actually read/grepped to build this section. */
  investigationTrail: TrailEntry[]
}

export interface TrailEntry {
  tool: string
  target: string
  detail?: string
}

/** The big-picture overview + the section plan (cheap first pass). */
export interface Overview {
  title: string
  /** Plain-language: what does this PR do and why. */
  whatGist: string
  whatDeep: string
  why: string
  /** High-level bullet highlights. */
  highlights: string[]
  /** The plain-language idea of the whole change, taught before anything else. */
  primer?: Primer
  /** The whole system as a steppable picture. Absent on older cached sessions. */
  diagram?: ConceptDiagram
  /** The architecture warm-up shown before the sections. Absent on older cached sessions. */
  archChallenge?: ArchChallenge
  sections: SectionPlan[]
}

export interface SectionPlan {
  id: string
  title: string
  /** One-line teaser of what this section covers. */
  teaser: string
  files: string[]
}

// ---------------------------------------------------------------------------
// Streaming agent events (main -> renderer)
// ---------------------------------------------------------------------------

export type AgentEvent = (
  | { kind: 'status'; scope: string; message: string }
  | { kind: 'tool'; scope: string; entry: TrailEntry }
  | { kind: 'token'; scope: string; text: string }
  | { kind: 'done'; scope: string }
  | { kind: 'error'; scope: string; message: string }
) & {
  /** The course (see `sessionKeyOf`) the run belongs to: scopes like "sec-auth" repeat across courses. */
  course?: string
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  trail?: TrailEntry[]
}

// ---------------------------------------------------------------------------
// The learner, and the tutor that sits next to them in a lesson
// ---------------------------------------------------------------------------

/**
 * How comfortable someone is reading code. Never asked for: it's inferred from
 * how they answer (see renderer/lib/learner.ts) and can be overridden.
 */
export type LearnerLevel = 'new' | 'some' | 'fluent'

/** What the learner asked the tutor for. 'ask' = their own words. */
export type TutorIntent = 'hint' | 'simpler' | 'why-wrong' | 'example' | 'ask'

/** What's on the learner's screen, so the tutor can talk about "this". */
export interface TutorScreen {
  lessonTitle: string
  kind: string
  /** The question or the text being taught. */
  text: string
  options?: string[]
  /** What the learner has picked or written so far. */
  picked?: string
  /** True once the answer has been checked — before that the tutor must not give it away. */
  answered: boolean
  /** Whether the checked answer was right. */
  correct?: boolean
  answer?: string
  code?: CodeAnchor
  /** Code that isn't a file in the repo: the simplified example, a warm-up snippet. */
  snippet?: string
}

export interface TutorRequest {
  /** Streams back as `token` events on scope `tutor:<id>`. */
  id: string
  intent: TutorIntent
  /** The learner's own question, for intent 'ask'. */
  question: string
  level: LearnerLevel
  screen: TutorScreen
  history: { role: 'user' | 'assistant'; content: string }[]
}

/** The question behind "teach me this whole codebase" — a topic journey with a fixed topic. */
export const CODEBASE_TOPIC = 'How does this codebase work, from start to finish?'

// ---------------------------------------------------------------------------
// Persisted session (per repo+base+feature)
// ---------------------------------------------------------------------------

export interface PersistedSession {
  key: string
  repoPath: string
  base: string
  feature: string
  /** The snapshot the course was built from, so it can be resumed as it was. Absent on older sessions. */
  diff?: DiffSummary
  overview?: Overview
  sections: Record<string, WalkthroughSection>
  walked: string[]
  /** Flags the reader raised during the Bug Hunt / review. */
  findings: UserFinding[]
  updatedAt: number
}

export function sessionKeyOf(diff: DiffSummary): string {
  // Bind the cached walkthrough to the exact endpoint commits, not just the
  // (movable) branch names — so moving or switching a branch yields a fresh
  // walkthrough instead of re-serving a stale or cross-loaded one. Topic
  // journeys additionally key on the question, so different questions about
  // the same commit get their own walkthroughs.
  const base = `${diff.repoPath}::${diff.base}::${diff.feature}::${diff.baseSha}::${diff.featureSha}`
  return diff.mode === 'topic' ? `${base}::topic::${diff.topic ?? ''}` : base
}

/** A saved course, as listed on the start screen. */
export interface CourseSummary {
  key: string
  repoPath: string
  title: string
  mode: JourneyMode
  topic?: string
  base: string
  feature: string
  done: number
  total: number
  updatedAt: number
}

// ---------------------------------------------------------------------------
// IPC surface (typed window.glassbox)
// ---------------------------------------------------------------------------

export interface GlassboxApi {
  /** The host OS, e.g. 'darwin' | 'win32' | 'linux'. */
  platform: string
  /** True in the Mac App Store build. */
  appStore: boolean
  pickRepo: () => Promise<string | null>
  /** Enumerate branches. `doFetch` updates remote-tracking refs first (slow); pass false for an instant local listing. */
  listBranches: (repoPath: string, doFetch?: boolean) => Promise<BranchList>
  computeDiff: (repoPath: string, base: string, feature: string) => Promise<DiffSummary>
  /** Snapshot of the repo pinned to `branch` (freshly fetched; defaults to current HEAD if omitted), seeded with a question/topic (topic journey). */
  computeTopicSnapshot: (repoPath: string, topic: string, branch?: string) => Promise<DiffSummary>
  readFileContent: (repoPath: string, ref: string, file: string) => Promise<string>

  getSettings: () => Promise<Settings>
  saveSettings: (settings: Settings) => Promise<Settings>
  testModel: () => Promise<{ ok: boolean; message: string }>
  /**
   * Ask the provider configured in `settings` what it can serve. Takes the
   * unsaved draft so the picker reflects a key/URL typed a second ago.
   */
  listModels: (settings: Settings) => Promise<{ ok: boolean; models: string[]; message?: string }>
  /** This computer, and which local AI engines answer on it. */
  localStatus: () => Promise<LocalStatus>
  /** Have Ollama download a model. False if it was cancelled. */
  pullModel: (model: string) => Promise<boolean>
  cancelPull: () => Promise<void>
  onPullProgress: (cb: (p: PullProgress) => void) => () => void

  generateOverview: (diff: DiffSummary) => Promise<Overview>
  generateSection: (diff: DiffSummary, plan: SectionPlan) => Promise<WalkthroughSection>
  askWhy: (diff: DiffSummary, question: string, context: string) => Promise<{ answer: string; trail: TrailEntry[] }>
  chat: (diff: DiffSummary, history: ChatMessage[], question: string, context?: string) => Promise<{ answer: string; trail: TrailEntry[] }>
  explainDeeper: (diff: DiffSummary, anchor: CodeAnchor, current: string) => Promise<{ answer: string; trail: TrailEntry[] }>
  scoreAnswer: (diff: DiffSummary, question: string, reference: string, userAnswer: string, level?: LearnerLevel) => Promise<ScoreResult>
  /** AI-validate a free-form review flag the user raised (anti-farming + teaching). */
  assessFinding: (diff: DiffSummary, anchor: CodeAnchor, note: string) => Promise<FindingAssessment>
  generateReview: (diff: DiffSummary, decision: ReviewDecision, notes: string) => Promise<ReviewDraft>

  /** Ask the in-lesson tutor. Resolves with the full reply; tokens stream on scope `tutor:<id>`. */
  askTutor: (diff: DiffSummary, request: TutorRequest) => Promise<string>
  cancelTutor: (id: string) => Promise<void>

  /** Resumable courses, most recent first. */
  listCourses: () => Promise<CourseSummary[]>
  loadSession: (key: string) => Promise<PersistedSession | null>
  saveSession: (session: PersistedSession) => Promise<void>

  onAgentEvent: (cb: (event: AgentEvent) => void) => () => void

  /** The main process needs permission to send code to the AI provider. Answer with {@link answerAiConsent}. */
  onAiConsentRequest: (cb: () => void) => () => void
  answerAiConsent: (ok: boolean) => Promise<void>
}

declare global {
  interface Window {
    glassbox: GlassboxApi
  }
}
