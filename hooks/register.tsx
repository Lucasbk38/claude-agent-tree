import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Row } from '../types'
import { depthOf, descendantLines, duration, rowBody, viewedPath } from './row'
import type { Theme, TreeAgent } from './row'

const rows = atom({ plugin: 'agent-tree', key: 'rows' } as const, [] as Row[])

// where the subagent status line reads parent links from
const PARENTS_PATH = '.claude/statusline/agent-parents.json'
// shared with the main status line: colours and icons of the subagent rows
const THEME_PATH = '.claude/statusline/theme.json'
const LIVE = new Set(['pending', 'running', 'waiting', 'idle'])
const ICON: Record<string, string> = { pending: '○', running: '●', waiting: '◐', idle: '◌' }

const familyOf = (m: string) => (/opus|sonnet|haiku|fable/i.exec(m)?.[0] ?? m).toLowerCase()

type Line = { id: string; prefix: string; row: Row }

// Depth-first walk: roots are agents whose parent is absent (main) or no longer live.
const layout = (all: Row[]): Line[] => {
  const ids = new Set(all.map(r => r.id))
  const kids = new Map<string, Row[]>()
  const roots: Row[] = []

  for (const r of all) {
    if (r.parentId && ids.has(r.parentId)) {
      kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r])
    } else {
      roots.push(r)
    }
  }

  const out: Line[] = []
  const walk = (r: Row, indent: string, isLast: boolean, isRoot: boolean) => {
    out.push({ id: r.id, prefix: isRoot ? '' : indent + (isLast ? '└── ' : '├── '), row: r })
    const next = isRoot ? '' : indent + (isLast ? '    ' : '│   ')
    const list = kids.get(r.id) ?? []
    list.forEach((k, i) => walk(k, next, i === list.length - 1, false))
  }
  roots.forEach(r => walk(r, '', true, true))

  return out
}

export const register: Register = on => {
  // Read once, on the first row; null (file missing or unreadable) leaves the engine's rows as they are.
  let theme: Promise<Theme | null> | undefined
  // The agent whose transcript is in view (absent: the main conversation), as the AbovePrompt site last saw it.
  let viewed: string | undefined
  // When each agent was first seen ended (AgentInfo has its start only): its time stops there.
  const ended = new Map<string, number>()
  const elapsed = (a: { id: string; startTime: number }, now: number) => (ended.get(a.id) ?? now) - a.startTime

  on('session.start', async ($, e, next) => {
    let last = ''
    let lastParents = ''
    let lastRows = ''
    const parentsFile = `${(await $.env.get('HOME')) ?? ''}/${PARENTS_PATH}`

    $.clock.every(1000, async () => {
      const list = await $.agent.list()
      const now = await $.clock.now()
      for (const a of list) {
        if (!LIVE.has(a.status) && !ended.has(a.id)) ended.set(a.id, now)
      }
      // Bridge for the subagent status line, which gets no parent ids of its own.
      const parents = JSON.stringify(Object.fromEntries(list.filter(a => a.parentId).map(a => [a.id, a.parentId])))

      if (parents !== lastParents) {
        lastParents = parents
        await $.fs.write(parentsFile, parents)
      }

      // A parent's row draws its folded descendants: ask the rows again when one of them changes.
      const rowsKey = JSON.stringify(list.filter(a => a.hasRow).map(a => [a.id, a.parentId, a.status, a.name, a.label, a.model, a.effort, Math.floor(a.tokenCount / 100), duration(elapsed(a, now))]))

      if (rowsKey !== lastRows) {
        lastRows = rowsKey
        $.ui.invalidate('ui.render')
      }

      const live = new Set(list.filter(a => LIVE.has(a.status)).map(a => a.id))
      // A finished parent stays in the tree while one of its descendants is still live.
      const byId = new Map(list.map(a => [a.id, a]))
      const keep = new Set(live)
      for (const id of live) {
        let p = byId.get(id)?.parentId
        while (p && !keep.has(p)) {
          keep.add(p)
          p = byId.get(p)?.parentId
        }
      }
      const snapshot: Row[] = list
        .filter(a => keep.has(a.id))
        .map(a => ({
          id: a.id,
          parentId: a.parentId,
          label: a.name ?? a.description ?? a.type,
          type: a.type,
          model: a.model ? familyOf(a.model) : 'inherit',
          status: a.status,
        }))
      const key = JSON.stringify(snapshot)

      if (key !== last) {
        last = key
        await update($, rows, () => snapshot)
      }
    })

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.view.agentId !== viewed) {
      viewed = e.props.view.agentId
      $.ui.invalidate('ui.render')
    }

    const all = await read($, rows)

    if (e.props.hasSurvey || all.length === 0) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const lines = layout(all)

    return (
      <Box flexDirection="column">
        {lines.map(l => (
          <Text key={l.id}>
            <Text dimColor>{l.prefix}</Text>
            <Text bold>{ICON[l.row.status] ?? '·'} {l.row.label}</Text>
            <Text dimColor> {l.row.type} · {l.row.model}{LIVE.has(l.row.status) ? '' : ' · ' + l.row.status}</Text>
          </Text>
        ))}
      </Box>
    )
  })

  // Redraws each subagent row from the theme; the engine draws pointer, connectors and bullet around it.
  // The engine draws a nested row only under the agent in view and its ancestors: any other row
  // draws its live descendants itself, as extra lines of its body.
  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    theme ??= (async () => {
      try {
        const path = `${(await $.env.get('HOME')) ?? ''}/${THEME_PATH}`

        return (await $.fs.exists(path)) ? (JSON.parse(await $.fs.read(path)) as Theme) : null
      } catch {
        return null
      }
    })()
    const t = await theme

    if (!t) {
      return next(e)
    }

    const now = await $.clock.now()
    const all: TreeAgent[] = (await $.agent.list()).filter(a => a.hasRow).map(a => ({ ...a, elapsedMs: elapsed(a, now) }))
    const width = (e.props.columns ?? 100) - 2 * depthOf(e.props.id, all)
    const folded = viewedPath(viewed, all).has(e.props.id)
      ? []
      : descendantLines(e.props.id, all, t, width, a => LIVE.has(a.status))
    const body = [rowBody({ ...e.props, elapsedMs: elapsed(e.props, now) }, t, width), ...folded].join('\n')

    return next({ ...e, props: { ...e.props, body } })
  })
}
