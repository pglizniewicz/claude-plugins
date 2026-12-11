import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelEffort, Register, SessionContextUsage, StateDollar, TurnStepChunk } from 'claude-code'

import type { ContextFill, LatestModel, ModelVersion } from '../types'

const WARNING_TOKENS = 120_000
const ERROR_TOKENS = 150_000
// A rough estimate: about four characters of output per token.
const CHARS_PER_TOKEN = 4

const outputRef = { plugin: 'context-tokens', key: 'output' } as const

const fill = atom({ plugin: 'context-tokens', key: 'fill' } as const, null)
const base = atom({ plugin: 'context-tokens', key: 'base' } as const, null)
const output = atom(outputRef, null)
const compacting = atom({ plugin: 'context-tokens', key: 'compacting' } as const, false)
const model = atom({ plugin: 'context-tokens', key: 'model' } as const, null)
const effort = atom({ plugin: 'context-tokens', key: 'effort' } as const, null)
const newestModels = atom({ plugin: 'context-tokens', key: 'latest' } as const, {})

// How long a resolved family alias is trusted before it is asked again.
const LATEST_TTL_MS = 24 * 60 * 60 * 1000
const LATEST_TIMEOUT_MS = 30_000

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

// Reads a model id in either spelling, `claude-opus-4-6` or
// `claude-3-5-sonnet-20241022`, with or without a provider's prefix
// (`us.anthropic.`), a date, a `-v1:0` or a `[1m]` suffix.
export const parseModel = (id: string): ModelVersion | null => {
  const bare = id.replace(/\[.*\]$/, '')
  const current = /claude-(?<family>[a-z]+)-(?<major>\d+)(?:-(?<minor>\d{1,2}))?(?=$|-|@|:)/.exec(bare)
    ?? /claude-(?<major>\d+)(?:-(?<minor>\d{1,2}))?-(?<family>[a-z]+)/.exec(bare)
  const { family, major, minor } = current?.groups ?? {}

  return family === undefined || major === undefined
    ? null
    : { family, major: Number(major), minor: Number(minor ?? 0) }
}

export const labelOf = (id: string) => {
  const parsed = parseModel(id)

  if (parsed === null) {
    return id
  }

  const { family } = parsed

  return `${family.charAt(0).toUpperCase()}${family.slice(1)}`
}

// Whether `newest`, what the family's alias resolves to, is a higher version
// of the same family than `id`.
export const isOutdated = (id: string, newest: string | undefined) => {
  const current = parseModel(id)
  const target = newest === undefined ? null : parseModel(newest)

  return current !== null && target !== null && current.family === target.family
    && (target.major > current.major || (target.major === current.major && target.minor > current.minor))
}

// The theme's error color for a model the footer warns about; dim otherwise.
export const modelColorOf = (id: string) =>
  parseModel(id)?.family === 'fable' ? 'error' : undefined

export const formatEffort = (level: ModelEffort | number | undefined) =>
  level === undefined ? null : `${level}`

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

// Families whose alias is being resolved now, so one runs at a time.
const resolving = new Set<string>()

// Resolves the family's alias (`opus`) to the newest id this build and
// account run: from the store while it is fresh, else with a one-token
// completion, as the engine resolves an alias only on a request.
const resolveLatest = async ($: EngineInterface, family: string) => {
  if (resolving.has(family) || family in await read($, newestModels)) {
    return
  }

  resolving.add(family)

  try {
    const key = `latest.${family}`
    const now = await $.clock.now()
    let found = await $.store.get(key) as LatestModel | undefined

    if (found === undefined || now - found.at > LATEST_TTL_MS) {
      let id: string | null = null

      try {
        const result = await $.model.complete({
          model: family,
          prompt: 'Reply with: ok',
          maxTokens: 1,
          timeoutMs: LATEST_TIMEOUT_MS,
        })
        id = result.model ?? null
      } catch {
        // An alias the build does not know or a model the policy blocks.
      }

      found = { id, at: now }

      // An unresolved alias is not stored: the next session asks again.
      if (id !== null) {
        await $.store.set(key, found)
      }
    }

    const resolved = found.id
    await update($, newestModels, current => ({ ...current, [family]: resolved }))
  } finally {
    resolving.delete(family)
  }
}

// Reads the main loop's model, which only `$.session.model()` tells: no
// event says that `/model` changed it. A failure leaves the model shown as
// it was and the hook that asked goes on.
const refreshModel = async ($: EngineInterface) => {
  let id: string

  try {
    id = await $.session.model()
  } catch {
    return
  }

  if (await read($, model) !== id) {
    await update($, model, () => id)
  }

  const family = parseModel(id)?.family

  if (family !== undefined) {
    void resolveLatest($, family).catch(() => {
      // The footer shows the model without the arrow.
    })
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const { context } = await $.session.usage()
    await setFill($, context)
    await settle($, null)
    await update($, compacting, () => false)
    await refreshModel($)

    return result
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      await setFill($, e.context)
    }

    await refreshModel($)

    return next(e)
  })

  // Only the main loop raises turn.start; a subagent's run does not.
  on('turn.start', async ($, e, next) => {
    const current = await read($, fill)
    await update($, base, () => current?.tokens ?? null)
    finished = 0
    await settle($, 0)
    await refreshModel($)

    return next(e)
  })

  // Counts the main loop's output as it streams: estimated from its
  // characters, then replaced by the count the response's stop reports.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      return yield* next(e)
    }

    // The level the step asks for, or none on a model without effort.
    const level = formatEffort(e.effort)

    if (await read($, effort) !== level) {
      await update($, effort, () => level)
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
    const id = await read($, model)

    if (current === null && id === null) {
      return next(e)
    }

    const level = await read($, effort)
    const newest = await read($, newestModels)
    const isNewer = id !== null && isOutdated(id, newest[parseModel(id)?.family ?? ''] ?? undefined)
    const start = await read($, base)
    const running = await read($, output)
    const isCompacting = await read($, compacting)
    const { Box, Text } = $.ui.resolve(e)
    const color = current === null ? undefined : colorOf(current)
    const modelColor = id === null ? undefined : modelColorOf(id)
    const modes = e.props.modes.join(' & ')

    return (
      <Box>
        {modes !== '' && <Text dimColor>{modes} & </Text>}
        {id !== null && (
          <Text color={modelColor} dimColor={modelColor === undefined}>{labelOf(id)}</Text>
        )}
        {isNewer && <Text color="suggestion"> ↑</Text>}
        {level !== null && <Text dimColor>{id !== null ? ' ' : ''}{level}</Text>}
        {(id !== null || level !== null) && current !== null && <Text dimColor> · </Text>}
        {current !== null && (
          <Text color={color} dimColor={color === undefined}>
            {formatFill(current, start, running, isCompacting)}
          </Text>
        )}
      </Box>
    )
  })
}
