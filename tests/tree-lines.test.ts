import { expect, test } from 'claude-code/testing'

import { depthOf, descendantLines, duration, viewedPath } from '../hooks/row'
import type { TreeAgent } from '../hooks/row'

const THEME = { models: { other: { color: 245, icon: '?' } }, efforts: { default: { color: 240, icon: 'd' } } }
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const agent = (id: string, parentId?: string, status = 'running'): TreeAgent =>
  ({ id, parentId, status, type: 'general-purpose', label: id, description: id, tokenCount: 0 })

// outer -> inner -> deep, outer -> done (finished), side (another top-level row)
const ALL = [agent('outer'), agent('inner', 'outer'), agent('deep', 'inner'), agent('done', 'outer', 'completed'), agent('side')]
const live = (a: TreeAgent) => a.status === 'running'

test('folded descendants are drawn as a tree under the row, finished ones left out', async () => {
  const lines = descendantLines('outer', ALL, THEME, 80, live).map(plain)
  expect(lines.length).toBe(2)
  expect(lines[0]?.startsWith('└ ◯ general-purpose    inner')).toBe(true)
  expect(lines[1]?.startsWith('  └ ◯ general-purpose    deep')).toBe(true)
  // the right blocks end at the row's edge: each line is as wide as the row
  for (const l of lines) expect([...l].length).toBe(80)
  expect(descendantLines('side', ALL, THEME, 80, live)).toEqual([])
})

test('depth and the viewed path follow parent links', async () => {
  expect(depthOf('outer', ALL)).toBe(0)
  expect(depthOf('deep', ALL)).toBe(2)
  expect([...viewedPath('inner', ALL)].sort()).toEqual(['inner', 'outer'])
  expect(viewedPath(undefined, ALL).size).toBe(0)
})

test('durations stay within the 6-cell column', async () => {
  expect(duration(42_000)).toBe('42s')
  expect(duration(185_000)).toBe('3m05s')
  expect(duration(3_725_000)).toBe('1h02m')
  expect(duration(-5)).toBe('0s')
  expect(duration(99 * 3_600_000 + 59 * 60_000).length).toBe(6)
})
