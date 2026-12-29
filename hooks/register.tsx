// Stride: the context window as one bar above the prompt, a colour per category, counted
// the way /context counts it. /stride shows or hides it and /stride:round rounds the counts;
// both choices are kept across sessions.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot } from '../types'
import { allot, count, percentOf, short, toSnapshot } from './format'

const snapshot = atom({ plugin: 'stride', key: 'snapshot' } as const, null as Snapshot | null)
const isHidden = atom({ plugin: 'stride', key: 'isHidden' } as const, false)
const isRounded = atom({ plugin: 'stride', key: 'isRounded' } as const, false)

const GLYPH = { used: '█', free: '─', buffer: '░' } as const
const MIN_BAR = 20

// Only the newest reading is kept: a slow count must not overwrite a later one.
let latest = 0

async function measure($: EngineInterface): Promise<void> {
  if (await read($, isHidden)) return
  const turn = ++latest
  const { context } = await $.session.usage({ breakdown: 'full' })
  const b = context.breakdown
  if (turn !== latest || !b || !(b.rawMaxTokens > 0)) return
  const override = await $.env.get('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE')
  await update($, snapshot, () => toSnapshot(b, override))
}

// Counting takes requests, so nothing waits on it; a failed count keeps the last reading.
const refresh = ($: EngineInterface): void => void measure($).catch(() => {})

async function restore($: EngineInterface): Promise<void> {
  const stored = (await $.store.get('isHidden').catch(() => undefined)) === true
  await update($, isHidden, () => stored)
  const rounded = (await $.store.get('isRounded').catch(() => undefined)) === true
  await update($, isRounded, () => rounded)
}

async function toggleRound($: EngineInterface): Promise<{ text: string }> {
  const rounded = await update($, isRounded, was => !was)
  await $.store.set('isRounded', rounded)
  return { text: rounded ? 'Stride counts are rounded, like 8.77K.' : 'Stride counts are exact.' }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({
      name: 'stride',
      description: 'Show or hide the context window bar',
      argumentHint: '[round]',
    })
    await restore($)
    refresh($)
    return result
  })

  // Raised after each main turn; `context` is absent from `changed` when the fill did not move.
  on('session.measure', ($, e, next) => {
    if (e.changed.includes('context')) refresh($)
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId && 'messages' in result) refresh($)
    return result
  })

  // /clear raises no session.start. The read waits out the end step's time bound,
  // which would otherwise abort it.
  on('session.end', async ($, e, next) => {
    const result = await next(e)
    if (e.reason !== 'clear') return result
    latest++
    await update($, snapshot, () => null)
    await restore($)
    const left = next.budget.remainingMs
    $.clock.after(Number.isFinite(left) ? left : 0, () => refresh($))
    return result
  })

  on('command.run', { command: 'stride:round' }, $ => toggleRound($))

  on('command.run', { command: 'stride' }, async ($, e) => {
    if (e.args.trim() === 'round') return toggleRound($)
    const hidden = await update($, isHidden, was => !was)
    await $.store.set('isHidden', hidden)
    if (!hidden) refresh($)
    return { text: hidden ? 'Stride hidden. /stride shows it again.' : 'Stride on.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const drawn = await next(e)
    const s = await read($, snapshot)
    if (!s || e.props.hasSurvey || (await read($, isHidden))) return drawn

    const { Box, Text } = $.ui.resolve(e)
    const width = e.props.bodyColumns - 4
    if (width < MIN_BAR) return drawn

    // Claude Code's own placeholder is not nested: the desktop drops a band that holds it.
    const below = drawn && (drawn as { type?: string }).type !== 'engine' ? drawn : null
    const num = (await read($, isRounded)) ? short : count
    const fill = s.total / (s.compactsAt ?? s.window)
    const level = fill < 0.6 ? 'success' : fill < 0.85 ? 'warning' : 'error'
    const cells = allot(s.segments, width)

    return (
      <Box flexDirection="column">
        {below}
        <Box flexDirection="column" borderStyle="round" borderColor="promptBorder" paddingX={1}>
          <Box justifyContent="space-between">
            <Text bold>
              <Text color="#d97757">✻ </Text>
              context
            </Text>
            <Box columnGap={1}>
              <Text dimColor>
                {num(s.total)} of {num(s.window)}
                {s.compactsAt ? ` · compacts at ${num(s.compactsAt)}` : ''}
              </Text>
              <Text bold color={level}>
                {Math.round(s.percent)}%
              </Text>
            </Box>
          </Box>
          <Text wrap="truncate-end">
            {s.segments.map((seg, i) => (
              <Text key={seg.name} color={seg.color}>
                {GLYPH[seg.kind].repeat(cells[i]!)}
              </Text>
            ))}
          </Text>
          <Box flexWrap="wrap" columnGap={3}>
            {s.segments.map(seg => (
              <Text key={seg.name}>
                <Text color={seg.color}>{seg.kind === 'used' ? '■' : GLYPH[seg.kind]} </Text>
                {seg.name} <Text bold={seg.kind === 'used'}>{num(seg.tokens)}</Text>
                {seg.kind === 'used' ? <Text dimColor> {percentOf(seg.tokens, s.window)}</Text> : ''}
              </Text>
            ))}
          </Box>
        </Box>
      </Box>
    )
  })
}
