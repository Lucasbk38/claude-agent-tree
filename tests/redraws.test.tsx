import { expect, mock, test } from 'claude-code/testing'

const THEME = { models: { other: { color: 245, icon: '?' } }, efforts: { default: { color: 240, icon: 'd' } } }
const agent = (id: string, over: Record<string, unknown> = {}) => ({ id, description: id, type: 'Explore', status: 'running', kind: 'local_agent', label: id, startTime: 0, tokenCount: 100, hasRow: true, ...over })

/** Starts the mod on a clock the test moves; answers the rows it asked to redraw, and how often it read the list. */
const start = async ($: any, on: any, agents: unknown[]) => {
  const clock = mock.clock(on)
  const seen = { redraws: [] as string[], lists: 0 }
  on('env.get', () => ({ value: '/home/test' }))
  on('fs.write', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: true }))
  on('fs.read', () => ({ value: JSON.stringify(THEME) }))
  on('agent.list', () => (seen.lists++, { value: agents }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('state.set', (_: any, e: any, next: any) => (e.plugin === 'agent-tree' && seen.redraws.push(e.id), next(e)))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  return { clock, seen }
}

test('over a minute a running row is redrawn every 5 s, and only it', async ($, on) => {
  const { clock, seen } = await start($, on, [agent('old', { startTime: -600_000 }), agent('done', { status: 'completed' })])
  await clock.advance(1000)
  seen.redraws.length = 0
  await clock.advance(30_000)
  expect(seen.redraws.filter(id => id === 'done').length).toBe(0)
  expect(seen.redraws.filter(id => id === 'old').length).toBe(6)
})

test('under a minute it is redrawn each second', async ($, on) => {
  const { clock, seen } = await start($, on, [agent('new')])
  await clock.advance(1000)
  seen.redraws.length = 0
  await clock.advance(10_000)
  expect(seen.redraws.length).toBe(10)
})

test('with no agent alive nothing is redrawn and the list is read a third as often', async ($, on) => {
  const { clock, seen } = await start($, on, [agent('done', { status: 'completed' })])
  await clock.advance(1000)
  seen.redraws.length = 0
  seen.lists = 0
  await clock.advance(30_000)
  expect(seen.redraws.length).toBe(0)
  expect(seen.lists).toBe(10)
})
