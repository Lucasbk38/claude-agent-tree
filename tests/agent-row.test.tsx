import type { RenderPropsOf } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const THEME = {
  models: { opus: { color: 170, icon: 'O' }, other: { color: 245, icon: '?' } },
  efforts: { default: { color: 240, icon: 'd' }, high: { color: 215, icon: 'H' } },
}

type AgentProps = RenderPropsOf['AgentRow']

const row = (over: Partial<AgentProps> = {}) => ({
  plugin: 'agent-tree',
  surface: 'terminal',
  component: 'AgentRow',
  requestId: 'r1',
  props: {
    id: 'a1',
    description: 'Scan the repo',
    type: 'Explore',
    status: 'running',
    kind: 'local_agent',
    taskStatus: 'running',
    label: 'Scan the repo',
    startTime: 0,
    cwd: '/',
    tokenCount: 12345,
    tokenSamples: [],
    hasRow: true,
    name: 'scout',
    model: 'claude-opus-4-5-20251101',
    effort: 'high',
    rowIds: ['a1'],
    columns: 80,
    isHidden: false,
    ...over,
  } satisfies AgentProps,
}) as const

// The engine stands beneath the mod: its row shows the body the mod handed down, the escape drawn as ␛
// (a plain Text may not hold one).
const engine = (on: any, theme?: typeof THEME, agents: unknown[] = []) => {
  on('env.get', () => ({ value: '/home/test' }))
  on('agent.list', () => ({ value: agents }))
  // 3 min 5 s after the rows' startTime of 0
  on('clock.now', () => ({ value: 185_000 }))
  on('fs.exists', () => ({ value: theme !== undefined }))
  on('fs.read', () => ({ value: JSON.stringify(theme) }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{(e.props.body ?? 'engine').replaceAll('\x1b', '␛')}</Text>
  })
}

const plain = (s?: string) => (s ?? '').replace(/␛\[[0-9;]*m/g, '')

test('the body is built from the agent and the theme', async ($, on) => {
  engine(on, THEME)
  const ui = await $.ui.mount(row())
  const text = plain((await ui.find({ type: 'Text' }))?.text)
  expect(text).toBe('Explore  scout' + ' '.repeat(80 - 43 - 14) + '  O Opus 4.5    H high      12.3k  󰔟 3m05s ')
  expect([...text].length).toBe(80)
  // styled: bold name, theme colour 170 on the model
  expect((await ui.find({ type: 'Text' }))?.text).toContain('␛[38;5;170mO Opus 4.5')
  await ui.unmount()
})

test('a long description is cut and an unknown model uses the other style', async ($, on) => {
  engine(on, THEME)
  const ui = await $.ui.mount(row({ name: 'x'.repeat(100), model: 'gpt-x', effort: undefined, tokenCount: 7 }))
  const text = plain((await ui.find({ type: 'Text' }))?.text)
  expect(text).toContain('x'.repeat(27) + '…')
  expect(text).toContain('? gpt-x')
  expect(text).toContain('d default')
  expect(text.endsWith('     7  󰔟 3m05s ')).toBe(true)
  await ui.unmount()
})

test('without a theme the engine row is left alone', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount(row())
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('a live child the engine folds away is drawn under its parent, at the parent row width', async ($, on) => {
  const parent = row().props
  const child = { ...parent, id: 'a2', parentId: 'a1', name: 'helper', label: 'Read files', tokenCount: 500 }
  engine(on, THEME, [parent, child])
  const ui = await $.ui.mount(row())
  const lines = plain((await ui.find({ type: 'Text' }))?.text).split('\n')
  expect(lines.length).toBe(2)
  expect(lines[1]?.startsWith('└ ◯ Explore  helper')).toBe(true)
  expect([...(lines[1] ?? '')].length).toBe(80)
  await ui.unmount()
})

test('an unnamed agent shows its task, not its progress or its cut type', async ($, on) => {
  engine(on, THEME)
  const ui = await $.ui.mount(row({ name: undefined, type: 'tiered-loop:loop-worker', description: 'Guard narrowed properties', label: 'Polling background task status', columns: 110 }))
  const text = plain((await ui.find({ type: 'Text' }))?.text)
  expect(text.startsWith('loop-worker  Guard narrowed properties ')).toBe(true)
  expect(text).not.toContain('Polling')
  expect([...text].length).toBe(110)
  await ui.unmount()
})

test('names start at the same column whatever the types', async ($, on) => {
  const mine = row().props
  engine(on, THEME, [mine, { ...mine, id: 'a2', type: 'tiered-loop:loop-worker' }])
  const ui = await $.ui.mount(row())
  const text = plain((await ui.find({ type: 'Text' }))?.text)
  expect(text.startsWith('Explore      scout ')).toBe(true)
  expect([...text].length).toBe(80)
  await ui.unmount()
})
