export type ContextFill = { tokens: number; window: number; percent: number }

export type ModelVersion = { family: string; major: number; minor: number }

// A family alias as resolved at `at` ($.clock.now()); `id` null when the
// alias could not be resolved (such an entry is held for the session only).
export type LatestModel = { id: string | null; at: number }

declare module 'claude-code' {
  interface PluginState {
    'context-tokens': {
      fill: ContextFill | null
      // Context tokens when the current or the last main-loop turn started.
      base: number | null
      // Output tokens of the running main-loop turn; null between turns.
      output: number | null
      // Whether the main conversation is being compacted now.
      compacting: boolean
      // The main loop's model id, as `$.session.model()` spells it.
      model: string | null
      // The effort level of the main loop's last request; null before the
      // first one and on a model without effort.
      effort: string | null
      // Per family alias (`opus`), the newest model id it resolves to, or
      // null when it could not be resolved.
      latest: Record<string, string | null>
    }
  }
}
