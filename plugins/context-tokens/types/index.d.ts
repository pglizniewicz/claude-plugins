export type ContextFill = { tokens: number; window: number; percent: number }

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
    }
  }
}
