import type { SessionContextBreakdown } from 'claude-code'

import type { Segment, Snapshot } from '../types'

const COLORS: Record<string, string> = {
  system_prompt: '#5b8def',
  system_tools: '#4cc3e0',
  mcp_tools: '#a78bfa',
  mcp_instructions: '#84cc66',
  custom_agents: '#e5a84b',
  memory_files: '#ec6a88',
  skills: '#3ecfae',
  messages: '#d97757',
}
const OTHER = '#9aa5ce'
const MUTED = '#808080'
const ORDER = { used: 0, free: 1, buffer: 2 } as const

// Auto-compaction keeps this far below the window it may fill.
const COMPACT_MARGIN = 13_000

export const count = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',')

// 8774 is 8.77K, 33000 is 33K, 1000000 is 1M. Under a thousand stays exact.
export function short(n: number): string {
  if (n < 1000) return count(n)
  const two = (value: number) => Math.round(value * 100) / 100
  const thousands = two(n / 1000)
  return thousands < 1000 ? `${thousands}K` : `${two(n / 1_000_000)}M`
}

export function percentOf(n: number, window: number): string {
  const p = (n / window) * 100
  if (p > 0 && p < 0.1) return '<0.1%'
  return `${p >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`
}

// The reported threshold ignores CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, which can only lower it.
export function compactionPoint(threshold: number, override?: string): number {
  const pct = Number.parseFloat(override ?? '')
  if (!(pct > 0 && pct <= 100)) return threshold
  return Math.min(threshold, Math.floor(((threshold + COMPACT_MARGIN) * pct) / 100))
}

export function toSnapshot(b: SessionContextBreakdown, override?: string): Snapshot {
  const segments: Segment[] = []
  for (const c of b.categories) {
    if (c.kind === 'deferred' || c.tokens <= 0) continue
    const color = c.kind === 'used' ? (COLORS[c.id ?? ''] ?? OTHER) : MUTED
    segments.push({ name: c.name.toLowerCase(), tokens: c.tokens, color, kind: c.kind })
  }
  segments.sort((a, z) => ORDER[a.kind] - ORDER[z.kind])
  return {
    segments,
    total: b.totalTokens,
    window: b.rawMaxTokens,
    percent: b.percentage,
    compactsAt:
      b.isAutoCompactEnabled && b.autoCompactThreshold !== undefined
        ? compactionPoint(b.autoCompactThreshold, override)
        : undefined,
  }
}

// Splits `width` cells between the segments by largest remainder. A used segment always
// gets a cell, so a small category stays visible.
export function allot(segments: readonly Segment[], width: number): number[] {
  const sum = segments.reduce((n, s) => n + s.tokens, 0)
  if (sum <= 0) return segments.map(() => 0)
  const exact = segments.map(s => (s.tokens / sum) * width)
  const cells = segments.map((s, i) => Math.max(s.kind === 'used' ? 1 : 0, Math.floor(exact[i]!)))
  let spare = width - cells.reduce((a, n) => a + n, 0)
  const byRemainder = segments.map((_, i) => i).sort((a, z) => (exact[z]! % 1) - (exact[a]! % 1))
  for (const i of byRemainder) {
    if (spare <= 0) break
    cells[i]!++
    spare--
  }
  while (spare < 0) {
    const widest = cells.indexOf(Math.max(...cells))
    if (cells[widest]! <= 1) break
    cells[widest]!--
    spare++
  }
  return cells
}
