export type Segment = {
  name: string
  tokens: number
  color: string
  kind: 'used' | 'free' | 'buffer'
}

export type Snapshot = {
  segments: Segment[]
  total: number
  window: number
  percent: number
  /** Where auto-compaction runs; absent when it is off. */
  compactsAt?: number
}

declare module 'claude-code' {
  interface PluginState {
    stride: { snapshot: Snapshot | null; isHidden: boolean; isRounded: boolean }
  }
}
