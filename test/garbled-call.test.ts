import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { garbledCallFeedback, submitBySchema } from '../src/main/agent/agent'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (handler: any) => (garbledCallFeedback as any).wrapModelCall({ messages: [new HumanMessage('hi')] }, handler)

it('tells a model that its tool call was garbled, and takes the next answer', async () => {
  const answer = new AIMessage('ok')
  const handler = vi.fn().mockRejectedValueOnce(new Error('XML syntax error on line 3')).mockResolvedValueOnce(answer)
  expect(await run(handler)).toBe(answer)
  expect(handler.mock.calls.map(([r]) => r.messages.length)).toEqual([1, 2])
  expect(handler.mock.calls[1]![0].messages[1].content).toContain('could not be read')
})

it('gives up after three, and at once on any other error', async () => {
  const garbled = vi.fn().mockRejectedValue(new Error('error parsing tool call: raw'))
  await expect(run(garbled)).rejects.toThrow('error parsing')
  expect(garbled).toHaveBeenCalledTimes(3)
  const other = vi.fn().mockRejectedValue(new Error('HTTP 401'))
  await expect(run(other)).rejects.toThrow('401')
  expect(other).toHaveBeenCalledTimes(1)
})

describe('a submit that failed', () => {
  const rejected = new ToolMessage({ name: 'submit_x', tool_call_id: 'c', content: 'Your submit_x call was rejected: Expected array' })
  const tools = [{ name: 'submit_x', schema: z.object({ a: z.array(z.string()) }) }]
  const call = (last: unknown, answer: string) => {
    const invoke = vi.fn().mockResolvedValue(new AIMessage(answer))
    const handler = vi.fn().mockResolvedValue('as usual')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = (submitBySchema as any).wrapModelCall({ messages: [last], tools, model: { invoke } }, handler)
    return { result, invoke }
  }

  it.each([['was rejected', rejected], ['was forgotten', new HumanMessage("You didn't call submit_x — you responded with plain text instead.")]])(
    'and %s is asked for again, held to the schema',
    async (_, last) => {
      const { result, invoke } = call(last, '{"a":["b"]}')
      expect((await result).tool_calls).toMatchObject([{ name: 'submit_x', args: { a: ['b'] } }])
      expect(invoke.mock.calls[0]![1].format.properties.a.type).toBe('array')
    }
  )

  it('leaves everything else, and servers without schemas, as they were', async () => {
    const normal = call(new HumanMessage('hi'), '')
    expect(await normal.result).toBe('as usual')
    expect(normal.invoke).not.toHaveBeenCalled()
    expect(await call(rejected, 'Sure! Here it is').result).toBe('as usual')
  })
})
