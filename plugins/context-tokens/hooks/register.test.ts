import { test, expect } from 'claude-code/testing'
import type { SessionCompactInput, TurnStepChunk, TurnUsage } from 'claude-code'
import { charsOf, colorOf, estimateTokens, formatFill, toFill } from './register'

test('formats tokens against the window', () => {
  expect(formatFill({ tokens: 45_210, window: 200_000, percent: 23 })).toBe('context: 45.2k / 200.0k (23%)')
  expect(formatFill({ tokens: 512_000, window: 1_000_000, percent: 51 })).toBe('context: 512.0k / 1.00M (51%)')
})

test('shows nothing before the first response', () => {
  expect(toFill({ window: 200_000 })).toBeNull()
})

test('turns yellow from 120k and red from 150k tokens', () => {
  expect(colorOf({ tokens: 119_999, window: 200_000, percent: 59 })).toBeUndefined()
  expect(colorOf({ tokens: 120_000, window: 200_000, percent: 60 })).toBe('warning')
  expect(colorOf({ tokens: 149_999, window: 200_000, percent: 74 })).toBe('warning')
  expect(colorOf({ tokens: 150_000, window: 200_000, percent: 75 })).toBe('error')
})

test('shows the growth since the turn started', () => {
  const fill = { tokens: 105_800, window: 1_000_000, percent: 11 }
  expect(formatFill(fill, 92_600)).toBe('context: 105.8k (+13.2k) / 1.00M (11%)')
  expect(formatFill(fill, 106_000)).toBe('context: 105.8k (-200) / 1.00M (11%)')
  expect(formatFill(fill, 105_800)).toBe('context: 105.8k / 1.00M (11%)')
  expect(formatFill(fill, null)).toBe('context: 105.8k / 1.00M (11%)')
})

test('shows the output of a running turn in place of the growth', () => {
  const fill = { tokens: 105_800, window: 1_000_000, percent: 11 }
  expect(formatFill(fill, 92_600, 328)).toBe('context: 105.8k (↓ 328) / 1.00M (11%)')
  expect(formatFill(fill, 92_600, 1_250)).toBe('context: 105.8k (↓ 1.3k) / 1.00M (11%)')
  expect(formatFill(fill, 92_600, 0)).toBe('context: 105.8k / 1.00M (11%)')
})

test('says when a compaction runs', () => {
  const fill = { tokens: 219_100, window: 1_000_000, percent: 22 }
  expect(formatFill(fill, 176_800, null, true)).toBe('context: 219.1k (compacting…) / 1.00M (22%)')
})

test('counts the characters of text, thinking and tool arguments', () => {
  expect(charsOf({ kind: 'text', index: 0, text: 'abcd' })).toBe(4)
  expect(charsOf({ kind: 'thinking', index: 0, text: 'ab' })).toBe(2)
  expect(charsOf({ kind: 'input', index: 1, json: '{"a":1}' })).toBe(7)
  expect(charsOf({ kind: 'tool', index: 1, id: 't', name: 'Bash' })).toBe(0)
  expect(estimateTokens(400)).toBe(100)
})

const usage = (output_tokens: number): TurnUsage => ({
  input_tokens: 0,
  output_tokens,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  model: 'claude-opus-5-5',
})

const drain = async (stream: AsyncIterable<unknown>) => {
  for await (const _ of stream) {
    // Only the side effects on the state matter here.
  }
}

test('shows the turn\'s output while it runs and the growth after it', async ($, on) => {
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_$, e) {
    const text: TurnStepChunk = { kind: 'text', index: 0, text: 'x'.repeat(400) }
    yield text
    // The first step's stop reports its count; the second's does not.
    const reported = e.index === 0 ? usage(120) : null
    yield { kind: 'stop', stopReason: 'end_turn', usage: reported } satisfies TurnStepChunk

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: reported }
  })
  on('turn.complete', (_$, e) => ({ text: e.answer }))

  const measure = (tokens: number) =>
    $.session.measure({ context: { tokens, window: 1_000_000, percent: 9 }, rateLimits: [], changed: ['context'] })
  const footer = async () => {
    const ui = await $.ui.mount({ plugin: 'context-tokens', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })

    return (await ui.find({ text: /^context:/ }))?.text
  }

  await measure(92_600)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  expect(await footer()).toBe('context: 92.6k / 1.00M (9%)')

  await drain($.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 }))
  expect(await footer()).toBe('context: 92.6k (↓ 120) / 1.00M (9%)')

  await measure(98_000)
  await drain($.turn.step({ turnId: 't1', index: 1, model: 'claude-opus-5-5', messageCount: 3 }))
  expect(await footer()).toBe('context: 98.0k (↓ 220) / 1.00M (9%)')

  await measure(105_800)
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(await footer()).toBe('context: 105.8k (+13.2k) / 1.00M (9%)')

  // An interrupt mid-stream: the step never reaches its end.
  await $.turn.start({ text: 'more', turnId: 't2' })
  for await (const _ of $.turn.step({ turnId: 't2', index: 0, model: 'claude-opus-5-5', messageCount: 5 })) {
    break
  }
  await $.turn.complete({ answer: '', durationMs: 500, isAborted: true, turnId: 't2', reason: 'aborted' })
  expect(await footer()).toBe('context: 105.8k / 1.00M (9%)')
})

test('says it is compacting, then shows the size after, with no growth', async ($, on) => {
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  // The footer as it reads while the compaction runs.
  let during: string | undefined
  on('session.compact', async () => {
    during = await footer()

    return {
      messages: [{ role: 'user', text: 'summary', toolUses: [] }],
      tokensBefore: 219_100,
      tokensAfter: 4_630,
      usage: { input_tokens: 0, output_tokens: 3_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
  })

  const measure = (tokens: number) =>
    $.session.measure({ context: { tokens, window: 1_000_000, percent: 18 }, rateLimits: [], changed: ['context'] })
  const footer = async () => {
    const ui = await $.ui.mount({ plugin: 'context-tokens', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })

    return (await ui.find({ text: /^context:/ }))?.text
  }

  await measure(176_800)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await measure(219_100)
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(await footer()).toBe('context: 219.1k (+42.3k) / 1.00M (18%)')

  // As the engine raises it for `/compact`: the test's session holds no
  // transcript of its own to fill `messages` from.
  const manual: SessionCompactInput = { trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [] }] }
  await $.session.compact(manual)
  expect(during).toBe('context: 219.1k (compacting…) / 1.00M (18%)')
  expect(await footer()).toBe('context: 4.6k / 1.00M (0%)')
})
