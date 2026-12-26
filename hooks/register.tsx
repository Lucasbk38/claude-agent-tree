import type { AgentInfo, EngineInterface, Register } from 'claude-code'

import { depthOf, descendantLines, duration, rowBody, shownMs, typeWidth, viewedPath } from './row'
import type { Theme, TreeAgent } from './row'

// where the subagent status line reads parent links from
const PARENTS_PATH = '.claude/statusline/agent-parents.json'
// shared with the main status line: colours and icons of the subagent rows
const THEME_PATH = '.claude/statusline/theme.json'
const LIVE = new Set(['pending', 'running', 'waiting', 'idle'])
const ROW = { plugin: 'agent-tree', key: 'row' } as const
/** With no agent alive the list is only looked at once in this many seconds. */
const QUIET_EVERY = 3
/** Rows drawn within this many ms of each other share one reading of the list. */
const FRESH = 500

type Read = { at?: number; list?: Promise<AgentInfo[]> }

const listAt = ($: EngineInterface, read: Read, now: number) => {
  if (!read.list || read.at === undefined || now - read.at >= FRESH) Object.assign(read, { at: now, list: $.agent.list() })

  return read.list!
}

export const register: Register = on => {
  // Read once, on the first row; null (file missing or unreadable) leaves the engine's rows as they are.
  let theme: Promise<Theme | null> | undefined
  // The agent whose transcript is in view (absent: the main conversation), as the AbovePrompt site last saw it.
  let viewed: string | undefined
  // When each agent was first seen ended (AgentInfo has its start only): its time stops there.
  const ended = new Map<string, number>()
  // to the figure the row writes, so that it only changes when there is something new to read
  const elapsed = (a: { id: string; startTime: number }, now: number) => shownMs((ended.get(a.id) ?? now) - a.startTime)
  const read: Read = {}

  on('session.start', async ($, e, next) => {
    let lastParents = ''
    // by agent id, what its row last showed
    const shown = new Map<string, string>()
    let beat = 0
    let isBusy = true
    const parentsFile = `${(await $.env.get('HOME')) ?? ''}/${PARENTS_PATH}`

    $.clock.every(1000, async () => {
      beat += 1
      if (!isBusy && beat % QUIET_EVERY) return

      const list = await $.agent.list()
      const now = await $.clock.now()

      Object.assign(read, { at: now, list: Promise.resolve(list) })
      isBusy = list.some(a => LIVE.has(a.status))
      for (const a of list) {
        if (!LIVE.has(a.status) && !ended.has(a.id)) ended.set(a.id, now)
      }
      // Bridge for the subagent status line, which gets no parent ids of its own.
      const parents = JSON.stringify(Object.fromEntries(list.filter(a => a.parentId).map(a => [a.id, a.parentId])))

      if (parents !== lastParents) {
        lastParents = parents
        await $.fs.write(parentsFile, parents)
      }

      // A row moves by its own figures, and a parent's by its folded descendants: redraw the rows that changed, no other.
      const all: TreeAgent[] = list.filter(a => a.hasRow).map(a => ({ ...a, elapsedMs: elapsed(a, now) }))
      const types = typeWidth(all.filter(a => LIVE.has(a.status)))
      const figures = new Map(all.map(a => [a.id, [a.id, a.parentId, a.status, a.name, a.description, a.model, a.effort, Math.floor(a.tokenCount / 100), duration(a.elapsedMs ?? 0)]]))
      const under = (id: string, depth = 0): unknown[] =>
        depth > 32 ? [] : all.filter(a => a.parentId === id).flatMap(a => [figures.get(a.id), ...under(a.id, depth + 1)])

      for (const a of all) {
        const signature = JSON.stringify([types, figures.get(a.id), under(a.id)])

        if (shown.get(a.id) !== signature) {
          shown.set(a.id, signature)
          await $.state.set({ ...ROW, id: a.id }, signature)
        }
      }
    })

    return next(e)
  })

  // Draws nothing above the prompt: it only learns which agent's transcript is in view.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.view.agentId !== viewed) {
      viewed = e.props.view.agentId
      $.ui.invalidate('ui.render')
    }

    return next(e)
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

    // reading it is what has this row, and no other, drawn again when it changes
    await $.state.get({ ...ROW, id: e.props.id })

    const now = await $.clock.now()
    const all: TreeAgent[] = (await listAt($, read, now)).filter(a => a.hasRow).map(a => ({ ...a, elapsedMs: elapsed(a, now) }))
    const width = (e.props.columns ?? 100) - 2 * depthOf(e.props.id, all)
    const types = typeWidth([e.props, ...all.filter(a => LIVE.has(a.status))])
    const folded = viewedPath(viewed, all).has(e.props.id)
      ? []
      : descendantLines(e.props.id, all, t, width, a => LIVE.has(a.status), types)
    const body = [rowBody({ ...e.props, elapsedMs: elapsed(e.props, now) }, t, width, types), ...folded].join('\n')

    return next({ ...e, props: { ...e.props, body } })
  })
}
