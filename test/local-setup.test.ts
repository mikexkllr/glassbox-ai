import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cancelPull, localStatus, pullModel } from '../src/main/agent/local'
import { modelsFor, splashBlocker, type Machine } from '../src/shared/local-models'
import { DEFAULT_SETTINGS, type Settings } from '../src/shared/types'

let server: Server
let settings: Settings
let onPull: (res: ServerResponse) => void
let asked: string

beforeEach(async () => {
  server = createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'org/model:Q4' }] }))
    if (req.url === '/api/tags')
      return res.end(
        JSON.stringify({
          models: [
            { name: 'qwen3.5:4b', capabilities: ['completion', 'tools'] },
            { name: 'gemma3:1b', capabilities: ['completion'] },
            { name: 'big:cloud', capabilities: ['tools'] },
            { name: 'from-an-old-ollama:7b' }
          ]
        })
      )
    asked = ''
    for await (const part of req) asked += part
    onPull(res)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  settings = { ...DEFAULT_SETTINGS, baseUrls: { ollama: root, splash: `${root}/v1` } }
})
const stop = () => new Promise((done) => (server.closeAllConnections(), server.close(done)))
afterEach(stop)

describe('what runs here', () => {
  it('finds both engines, and only models that run here and can call tools', async () => {
    const found = await localStatus(settings)
    expect(found.splash).toEqual({ running: true, models: ['org/model:Q4'] })
    expect(found.ollama).toEqual({ running: true, models: ['qwen3.5:4b', 'from-an-old-ollama:7b'] })
  })

  it('says so when neither is there', async () => {
    await stop()
    const found = await localStatus(settings)
    expect([found.splash.running, found.ollama.running]).toEqual([false, false])
  })
})

describe('downloading a model with Ollama', () => {
  it('adds up the files of a model, also when a line arrives in two pieces', async () => {
    onPull = (res) => {
      res.write('{"status":"pulling manifest"}\n{"status":"a","digest":"a","total":300,"completed":300}\n{"status":"b","dig')
      setTimeout(() => res.end('est":"b","total":100,"completed":0}\n{"status":"success"}\n'), 20)
    }
    const parts: (number | null)[] = []
    expect(await pullModel(settings, 'qwen3.5:4b', (p) => parts.push(p.part))).toBe(true)
    expect(JSON.parse(asked)).toEqual({ model: 'qwen3.5:4b' })
    expect(parts).toEqual([null, 1, 0.75, 0.75])
  })

  it('passes on what went wrong', async () => {
    onPull = (res) => res.end('{"error":"no space left on device"}\n')
    await expect(pullModel(settings, 'x', () => {})).rejects.toThrow('no space left on device')
    onPull = (res) => res.end('{"status":"pulling manifest"}\n')
    await expect(pullModel(settings, 'x', () => {})).rejects.toThrow('stopped early')
  })

  it('can be cancelled', async () => {
    onPull = (res) => res.write('{"status":"a","digest":"a","total":300,"completed":3}\n')
    expect(await pullModel(settings, 'x', () => cancelPull())).toBe(false)
  })
})

describe('what is offered', () => {
  const m5: Machine = { platform: 'darwin', arch: 'arm64', chip: 'Apple M5 Pro', osVersion: '26.4', memory: 48 }
  it.each([
    [{}, null],
    [{ osVersion: '27.0.1', chip: 'Apple M10' }, null],
    [{ osVersion: '26.3.9' }, 'macos'],
    [{ chip: 'Apple M2 Max' }, 'chip'],
    [{ arch: 'x64', chip: 'Intel(R) Core(TM) i9' }, 'chip'],
    [{ memory: 8 }, 'memory'],
    [{ platform: 'win32' }, 'mac']
  ])('Splash on %j: %s', (over, blocker) => {
    expect(splashBlocker({ ...m5, ...over })).toBe(blocker)
  })

  it('fits the memory, each name once', () => {
    expect(modelsFor('ollama', 8).map((m) => m.id)).toEqual(['qwen3.5:4b'])
    expect(modelsFor('ollama', 16)[0]!.id).toBe('qwen3.5:9b')
    expect(modelsFor('ollama', 4)).toEqual([])
    expect(modelsFor('splash', 16)[0]!.name).toBe('Qwen3.6 35B')
    for (const memory of [16, 24, 36, 48, 128])
      for (const engine of ['splash', 'ollama'] as const) {
        const names = modelsFor(engine, memory).map((m) => m.name)
        expect(new Set(names).size).toBe(names.length)
        expect(modelsFor(engine, memory).every((m) => m.memory <= memory)).toBe(true)
      }
  })
})
