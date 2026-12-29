import { describe, expect, mock, test } from 'claude-code/testing'

import { allot, compactionPoint, count, percentOf, short, toSnapshot } from '../hooks/format'

const row = (id: string, name: string, tokens: number, kind: string) => ({ id, name, tokens, kind, color: 'inactive', isDeferred: kind === 'deferred' })

const BREAKDOWN: any = {
  categories: [
    row('system_prompt', 'System prompt', 10_312, 'used'),
    row('mcp_tools_deferred', 'MCP tools (deferred)', 90_000, 'deferred'),
    row('messages', 'Messages', 2_604, 'used'),
    row('free_space', 'Free space', 354_084, 'free'),
    row('autocompact_buffer', 'Autocompact buffer', 33_000, 'buffer'),
  ],
  totalTokens: 12_916,
  rawMaxTokens: 400_000,
  percentage: 3,
  autoCompactThreshold: 367_000,
  isAutoCompactEnabled: true,
}

const BAND: any = {
  plugin: 'stride',
  surface: 'terminal',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 20 }, view: {} },
}

const settle = () => new Promise(done => (globalThis as any).setTimeout(done, 20))

function engine(on: any, store: Record<string, unknown> = {}) {
  const asked: any[] = []
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('command.register', () => ({ value: { command: 'stride' } }))
  on('env.get', () => ({ value: undefined }))
  on('store.get', (_: any, e: any) => ({ value: store[e.key] }))
  on('store.set', (_: any, e: any) => ((store[e.key] = e.value), { value: undefined }))
  on('session.usage', (_: any, e: any) => (asked.push(e), { value: { context: { window: 400_000, breakdown: BREAKDOWN }, rateLimits: [] } }))
  on('ui.render', ($: any, e: any) => h($.ui.resolve(e).Text, null, 'beneath'))
  return { asked, store }
}

const start = async ($: any) => {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await settle()
}

const shown = async ($: any, pattern: RegExp) => {
  const ui = await $.ui.mount(BAND)
  const found = await ui.find({ type: 'Text', text: pattern })
  await ui.unmount()
  return found !== undefined
}

describe('format', () => {
  test('counts are exact', () => {
    expect(count(950)).toBe('950')
    expect(count(10_312)).toBe('10,312')
    expect(count(1_000_000)).toBe('1,000,000')
    expect(percentOf(100, 400_000)).toBe('<0.1%')
    expect(percentOf(10_312, 400_000)).toBe('2.6%')
  })

  test('rounded counts keep two decimals', () => {
    expect([950, 8_774, 33_000, 130_867, 999_995, 1_000_000].map(short)).toEqual(['950', '8.77K', '33K', '130.87K', '1M', '1M'])
  })

  test('the override only lowers the compaction point', () => {
    expect(compactionPoint(367_000)).toBe(367_000)
    expect(compactionPoint(367_000, '50')).toBe(190_000)
    expect(compactionPoint(367_000, '100')).toBe(367_000)
    expect(compactionPoint(367_000, 'nonsense')).toBe(367_000)
  })

  test('the bar fills its width and keeps small categories visible', () => {
    const s = toSnapshot(BREAKDOWN)
    expect(s.segments.map(x => x.name)).toEqual(['system prompt', 'messages', 'free space', 'autocompact buffer'])
    for (const width of [20, 57, 96, 200]) {
      const cells = allot(s.segments, width)
      expect(cells.reduce((a, n) => a + n, 0)).toBe(width)
      expect(cells[1]! >= 1).toBe(true)
    }
  })
})

describe('band', () => {
  test('draws a full count above the prompt, keeping what is beneath', async ($, on) => {
    const { asked } = engine(on)
    await start($)
    expect(asked).toEqual([{ breakdown: 'full' }])
    expect(await shown($, /12,916 of 400,000 · compacts at 367,000/)).toBe(true)
    expect(await shown($, /system prompt 10,312 2\.6%/)).toBe(true)
    expect(await shown($, /beneath/)).toBe(true)
    expect(await shown($, /✻ context/)).toBe(true)
  })

  test('recounts only when the context moved', async ($, on) => {
    const { asked } = engine(on)
    await start($)
    await $.session.measure({ changed: ['rateLimits'], context: { window: 400_000 }, rateLimits: [] } as any)
    await settle()
    expect(asked.length).toBe(1)
    await $.session.measure({ changed: ['context'], context: { window: 400_000 }, rateLimits: [] } as any)
    await settle()
    expect(asked.length).toBe(2)
  })

  test('/clear drops the reading and counts again', async ($, on) => {
    const { asked } = engine(on)
    const clock = mock.clock(on)
    await start($)
    await $.session.end({ reason: 'clear', sessionId: 's', resume: {} } as any)
    expect(await shown($, /✻ context/)).toBe(false)
    await clock.advance(10 * 60_000)
    await settle()
    expect(asked.length).toBe(2)
    expect(await shown($, /12,916 of/)).toBe(true)
  })

  test('/stride hides it and remembers', async ($, on) => {
    const { store } = engine(on)
    await start($)
    await $.command.run({ command: 'stride', args: '' } as any)
    expect(store.isHidden).toBe(true)
    expect(await shown($, /12,916 of/)).toBe(false)
    await $.command.run({ command: 'stride', args: '' } as any)
    await settle()
    expect(store.isHidden).toBe(false)
    expect(await shown($, /12,916 of/)).toBe(true)
  })

  test('/stride:round and /stride round switch the counts', async ($, on) => {
    const { store } = engine(on)
    await start($)
    await $.command.run({ command: 'stride:round', args: '' } as any)
    expect(store.isRounded).toBe(true)
    expect(await shown($, /12\.92K of 400K · compacts at 367K/)).toBe(true)
    expect(await shown($, /system prompt 10\.31K 2\.6%/)).toBe(true)
    await $.command.run({ command: 'stride', args: 'round' } as any)
    expect(store.isRounded).toBe(false)
    expect(await shown($, /12,916 of 400,000/)).toBe(true)
  })

  test('a session that hid it does not count', async ($, on) => {
    const { asked } = engine(on, { isHidden: true })
    await start($)
    expect(asked.length).toBe(0)
  })
})
