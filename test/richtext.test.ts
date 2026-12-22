import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RichText } from '../src/renderer/components/lesson/ui'

const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text })).replace(/^<span[^>]*>|<\/span>$/g, '').replace(/ class="[^"]*"/g, '')

it('shows the emphasis a model writes', () => {
  expect(html('Ask *why* it waits, (*not* how), then **stop**.')).toBe('Ask <em>why</em> it waits, (<em>not</em> how), then <strong>stop</strong>.')
  expect(html('Das ist *für später*.')).toBe('Das ist <em>für später</em>.')
})

it('leaves asterisks alone that mean something else', () => {
  for (const s of ['2 * 3 * 4', 'a*b*c', '*.ts and *.js', 'src/*/x and lib/*/y', '* one\n* two', '**', '*'])
    expect(html(s)).toBe(s)
  expect(html('`a *b* c`')).toBe('<code>a *b* c</code>')
})
