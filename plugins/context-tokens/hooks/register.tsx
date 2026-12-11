import { atom, read, update } from 'claude-code'
import type { Register, SessionContextUsage, StateDollar, TurnStepChunk } from 'claude-code'

import type { ContextFill } from '../types'

const WARNING_TOKENS = 120_000
const ERROR_TOKENS = 150_000
// A rough estimate: about four characters of output per token.
const CHARS_PER_TOKEN = 4

const outputRef = { plugin: 'context-tokens', key: 'output' } as const

const fill = atom({ plugin: 'context-tokens', key: 'fill' } as const, null)
const base = atom({ plugin: 'context-tokens', key: 'base' } as const, null)
const output = atom(outputRef, null)
const compacting = atom({ plugin: 'context-tokens', key: 'compacting' } as const, false)

const formatTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M`
  : n >= 1000 ? `${(n / 1000).toFixed(1)}k`
  : `${n}`

export const toFill = (context: SessionContextUsage): ContextFill | null =>
  context.tokens === undefined
    ? null
    : { tokens: context.tokens, window: context.window, percent: context.percent ?? 0 }

const formatDelta = (delta: number) =>
  delta === 0 ? '' : ` (${delta > 0 ? '+' : '-'}${formatTokens(Math.abs(delta))})`

const formatOutput = (tokens: number) =>
  tokens === 0 ? '' : ` (↓ ${formatTokens(tokens)})`

// While a compaction runs, the parentheses say so; while a turn runs, they
// hold its output tokens so far; between turns, how much the context grew
// in the last one.
export const formatFill = (
  { tokens, window, percent }: ContextFill,
  start: number | null = null,
  running: number | null = null,
  isCompacting = false,
) =>
  `context: ${formatTokens(tokens)}`
  + (isCompacting ? ' (compacting…)'
    : running !== null ? formatOutput(running)
    : start !== null ? formatDelta(tokens - start)
    : '')
  + ` / ${formatTokens(window)} (${percent}%)`

export const colorOf = ({ tokens }: ContextFill) =>
  tokens >= ERROR_TOKENS ? 'error'
  : tokens >= WARNING_TOKENS ? 'warning'
  : undefined

export const charsOf = (chunk: TurnStepChunk) =>
  chunk.kind === 'text' || chunk.kind === 'thinking' ? chunk.text.length
  : chunk.kind === 'input' ? chunk.json.length
  : 0

export const estimateTokens = (chars: number) => Math.round(chars / CHARS_PER_TOKEN)

// A context without a fill (a fresh or just compacted one) also drops the
// turn's starting count, so no difference is shown across a compaction.
const setFill = async ($: StateDollar, context: SessionContextUsage) => {
  const next = toFill(context)
  await update($, fill, () => next)

  if (next === null) {
    await update($, base, () => null)
  }
}

// Output tokens of the finished steps of the running turn.
let finished = 0
// The value the footer should show, and the write carrying it, if one runs.
// One write runs at a time and takes the latest value when it ends, so a
// fast stream costs one write per round trip, not one per chunk.
let latest: number | null = null
let writing: Promise<void> | null = null

const publish = ($: StateDollar, value: number | null) => {
  latest = value
  writing ??= (async () => {
    try {
      for (let written = latest; ; written = latest) {
        await $.state.set(outputRef, written)

        if (latest === written) {
          return
        }
      }
    } catch {
      // The footer misses one value; the next write corrects it.
    } finally {
      writing = null
    }
  })()

  return writing
}

// Sets the value with the calling hook's own `$`, not through a write a step
// started: an interrupted step's write may never land. A step's write sent
// before this one and ending after it sees `latest` moved and writes it again.
const settle = async ($: StateDollar, value: number | null) => {
  latest = value
  await $.state.set(outputRef, value)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const { context } = await $.session.usage()
    await setFill($, context)
    await settle($, null)
    await update($, compacting, () => false)

    return result
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      await setFill($, e.context)
    }

    return next(e)
  })

  // Only the main loop raises turn.start; a subagent's run does not.
  on('turn.start', async ($, e, next) => {
    const current = await read($, fill)
    await update($, base, () => current?.tokens ?? null)
    finished = 0
    await settle($, 0)

    return next(e)
  })

  // Counts the main loop's output as it streams: estimated from its
  // characters, then replaced by the count the response's stop reports.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      return yield* next(e)
    }

    let chars = 0
    let reported: number | undefined

    for await (const chunk of next(e)) {
      const added = charsOf(chunk)

      if (added > 0) {
        chars += added
        void publish($, finished + estimateTokens(chars))
      } else if (chunk.kind === 'stop') {
        reported = chunk.usage?.output_tokens
      }

      yield chunk
    }

    finished += reported ?? estimateTokens(chars)
    await publish($, finished)
  })

  // A compaction's own model request raises no turn.step, so its output is
  // not counted while it runs: the footer says it is compacting. Once the
  // compaction stands, the footer shows the size the engine recorded
  // afterwards, with no difference against the last turn.
  // A failure here must not veto the compaction: `.catch` replays its result.
  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined || e.trigger === 'precompute') {
      return next(e)
    }

    await update($, compacting, () => true)

    try {
      const result = await next(e)

      if (result.skip !== undefined) {
        return result
      }

      // The measure the compaction's request raised holds the size before it;
      // without a recorded size afterwards, the footer waits for the next one.
      const after = result.tokensAfter
      const window = (await read($, fill))?.window ?? (await $.session.usage()).context.window
      const compacted = after === undefined
        ? null
        : { tokens: after, window, percent: Math.round(after / window * 100) }
      await update($, fill, () => compacted)
      await update($, base, () => null)
      await settle($, null)

      return result
    } finally {
      await update($, compacting, () => false)
    }
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await settle($, null)
    }

    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const current = await read($, fill)

    if (current === null) {
      return next(e)
    }

    const start = await read($, base)
    const running = await read($, output)
    const isCompacting = await read($, compacting)
    const { Box, Text } = $.ui.resolve(e)
    const color = colorOf(current)
    const modes = e.props.modes.join(' & ')

    return (
      <Box>
        {modes !== '' && <Text dimColor>{modes} & </Text>}
        <Text color={color} dimColor={color === undefined}>
          {formatFill(current, start, running, isCompacting)}
        </Text>
      </Box>
    )
  })
}
