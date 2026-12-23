import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AIMessage, ToolMessage } from '@langchain/core/messages'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listModels, localServerProblem } from '../src/main/agent/catalog'
import { makeModel } from '../src/main/agent/model'
import { DEFAULT_SETTINGS, type Provider, type Settings } from '../src/shared/types'

// A stand-in for `splash serve`: one model, answers streamed or not at all.
const LOADED = 'org/some-model:Q4'
let server: Server
let root: string
let requests: { url?: string; auth?: string; body: any }[]

const sse = (delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: LOADED, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

const read = async (req: IncomingMessage) => {
  let text = ''
  for await (const part of req) text += part
  return text ? JSON.parse(text) : undefined
}

beforeEach(async () => {
  vi.stubEnv('SPLASH_API_KEY', '')
  requests = []
  server = createServer(async (req, res) => {
    const body = await read(req)
    requests.push({ url: req.url, auth: req.headers.authorization, body })
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: LOADED }] }))
    if (!body?.stream) return res.writeHead(500).end()
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(sse({ role: 'assistant', content: '', reasoning_content: 'let me think' }))
    res.write(sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'submit', arguments: '{"a":' } }] }))
    res.write(sse({ tool_calls: [{ index: 0, function: { arguments: '1}' } }] }))
    res.end(sse({}, 'tool_calls') + 'data: [DONE]\n\n')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

const stop = () => new Promise((done) => (server.closeAllConnections(), server.close(done)))
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await stop()
})

const using = (over: Partial<Settings> = {}, provider: Provider = 'splash'): Settings => ({
  ...DEFAULT_SETTINGS,
  provider,
  model: LOADED,
  baseUrls: { [provider]: provider === 'ollama' ? root : `${root}/v1` },
  ...over
})

describe('Splash', () => {
  it('lists the model it serves, without a key', async () => {
    expect(await listModels(using())).toEqual({ ok: true, models: [LOADED] })
    expect(requests[0].auth).toBeUndefined()
  })

  it('sends the key of a server that asks for one', async () => {
    await listModels(using({ apiKeys: { splash: 'from-settings' } }))
    vi.stubEnv('SPLASH_API_KEY', 'from-env')
    await listModels(using())
    expect(requests.map((r) => r.auth)).toEqual(['Bearer from-settings', 'Bearer from-env'])
  })

  it('says which model is loaded when another is configured', async () => {
    await expect(makeModel(using({ model: 'other' }))).rejects.toThrow(`Splash is serving ${LOADED}, not other.`)
    // It takes an empty name to mean the loaded one.
    expect(await localServerProblem(using({ model: '' }))).toBeNull()
  })

  it('streams an answer it could take minutes over, and talks to nobody else', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    const reply = await (await makeModel(using())).invoke('hi')
    expect(reply.tool_calls).toMatchObject([{ name: 'submit', args: { a: 1 } }])
    expect(requests.at(-1)?.body).toMatchObject({ model: LOADED, stream: true })
    expect(fetched.mock.calls.map(([to]) => String(to)).filter((to) => !to.startsWith(root))).toEqual([])
  })
})

describe('a local server that is not running', () => {
  it.each<[Provider, string]>([
    ['splash', 'Splash'],
    ['ollama', 'Ollama'],
    ['lmstudio', 'LM Studio']
  ])('%s is named at once, with its address', async (provider, label) => {
    const settings = using({}, provider)
    await stop()
    await expect(makeModel(settings)).rejects.toThrow(`Can't reach ${label} at ${root}`)
    expect((await listModels(settings)).message).toContain('Is it running?')
  })
})

it('hands Ollama a tool result that came in parts as plain text', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const model = await makeModel(using({ model: 'm' }, 'ollama'))
  await model
    .invoke([
      new AIMessage({ content: '', tool_calls: [{ id: 'c1', name: 'read_file', args: {} }] }),
      new ToolMessage({ tool_call_id: 'c1', content: [{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }] })
    ])
    .catch(() => {}) // the stand-in does not speak Ollama's answer format
  expect(requests.at(-1)?.body.messages.at(-1)).toMatchObject({ role: 'tool', content: 'one\ntwo' })
})

it('leaves the model name to servers that load models on demand', async () => {
  expect(await localServerProblem(using({ model: 'other' }, 'lmstudio'))).toBeNull()
})

it('asks for no key on an OpenAI-compatible endpoint, where llama.cpp and vLLM want none', async () => {
  vi.stubEnv('OPENAI_COMPATIBLE_API_KEY', '')
  await expect(makeModel(using({}, 'custom'))).resolves.toBeDefined()
})
