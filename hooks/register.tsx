import type { Register } from 'claude-code'

import { depthOf, descendantLines, duration, rowBody, typeWidth, viewedPath } from './row'
import type { Theme, TreeAgent } from './row'

// where the subagent status line reads parent links from
const PARENTS_PATH = '.claude/statusline/agent-parents.json'
// shared with the main status line: colours and icons of the subagent rows
const THEME_PATH = '.claude/statusline/theme.json'
const LIVE = new Set(['pending', 'running', 'waiting', 'idle'])

export const register: Register = on => {
  // Read once, on the first row; null (file missing or unreadable) leaves the engine's rows as they are.
  let theme: Promise<Theme | null> | undefined
  // The agent whose transcript is in view (absent: the main conversation), as the AbovePrompt site last saw it.
  let viewed: string | undefined
  // When each agent was first seen ended (AgentInfo has its start only): its time stops there.
  const ended = new Map<string, number>()
  const elapsed = (a: { id: string; startTime: number }, now: number) => (ended.get(a.id) ?? now) - a.startTime

  on('session.start', async ($, e, next) => {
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
      const rowsKey = JSON.stringify(list.filter(a => a.hasRow).map(a => [a.id, a.parentId, a.status, a.name, a.description, a.model, a.effort, Math.floor(a.tokenCount / 100), duration(elapsed(a, now))]))

      if (rowsKey !== lastRows) {
        lastRows = rowsKey
        $.ui.invalidate('ui.render')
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

    const now = await $.clock.now()
    const all: TreeAgent[] = (await $.agent.list()).filter(a => a.hasRow).map(a => ({ ...a, elapsedMs: elapsed(a, now) }))
    const width = (e.props.columns ?? 100) - 2 * depthOf(e.props.id, all)
    const types = typeWidth([e.props, ...all.filter(a => LIVE.has(a.status))])
    const folded = viewedPath(viewed, all).has(e.props.id)
      ? []
      : descendantLines(e.props.id, all, t, width, a => LIVE.has(a.status), types)
    const body = [rowBody({ ...e.props, elapsedMs: elapsed(e.props, now) }, t, width, types), ...folded].join('\n')

    return next({ ...e, props: { ...e.props, body } })
  })
}
