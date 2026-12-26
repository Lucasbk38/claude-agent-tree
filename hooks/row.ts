import type { ModelEffort } from 'claude-code'

// The slice of the statusline's theme.json the rows read: ansi256 colour + glyph per model family / effort.
type Style = { color: number; icon: string }
export type Theme = { models: Record<string, Style>; efforts: Record<string, Style>; time?: Style }

// The fields of an agent a row shows.
export type RowInfo = {
  name?: string
  type: string
  label: string
  description: string
  model?: string
  effort?: ModelEffort | number
  tokenCount: number
  // How long it has run, frozen once it ended; absent leaves the column blank.
  elapsedMs?: number
}

// for a theme file that lacks the entry
const FALLBACK: Style = { color: 245, icon: ' ' }
const CLOCK: Style = { color: 110, icon: '󰔟' }
const MODEL_WIDTH = 10
const EFFORT_WIDTH = 7
const TOKEN_WIDTH = 6
const TIME_WIDTH = 6
// Right block: 2 spaces, icon + space + model, 2 spaces, icon + space + effort, 2 spaces, tokens, 2 spaces, icon + space + time
// (an icon is one cell).
const BLOCK_WIDTH = 2 + (2 + MODEL_WIDTH) + 2 + (2 + EFFORT_WIDTH) + 2 + TOKEN_WIDTH + 2 + (2 + TIME_WIDTH)

const sgr = (color: number) => '\x1b[38;5;' + color + 'm'
const RESET = '\x1b[0m'
const BOLD = '\x1b[1m'

// Padding counts code points, as the Nerd Font icons are astral.
const cut = (s: string, n: number) => {
  const chars = [...s]

  return n <= 0 ? '' : chars.length > n ? chars.slice(0, n - 1).join('') + '…' : s
}
const rpad = (s: string, n: number) => cut(s, n) + ' '.repeat(Math.max(n - [...cut(s, n)].length, 0))
const lpad = (s: string, n: number) => ' '.repeat(Math.max(n - [...cut(s, n)].length, 0)) + cut(s, n)

const familyOf = (m: string) => /opus|sonnet|haiku|fable/i.exec(m)?.[0].toLowerCase() ?? 'other'

// claude-opus-4-7-20260101 -> Opus 4.7; anything else stays as is
const shortModel = (m: string) => {
  const [, family, version] = /^([a-z]+)-(\d+(?:-\d+)?)/.exec(m.replace(/^claude-/, '').replace(/-\d{8}$/, '')) ?? []

  return family && version ? family.charAt(0).toUpperCase() + family.slice(1) + ' ' + version.replace('-', '.') : m
}

// An agent as the tree helpers need it.
export type TreeAgent = RowInfo & { id: string; parentId?: string; status: string }

// Levels below the top-level list: a nested row's connector takes 2 of the top-level columns a level.
export const depthOf = (id: string, all: TreeAgent[]): number => {
  const byId = new Map(all.map(a => [a.id, a]))
  let d = 0
  for (let p = byId.get(id)?.parentId; p && byId.has(p) && d < 32; p = byId.get(p)?.parentId) d++

  return d
}

// The agent in view and its ancestors: the engine unfolds their children itself.
export const viewedPath = (viewed: string | undefined, all: TreeAgent[]): Set<string> => {
  const byId = new Map(all.map(a => [a.id, a]))
  const path = new Set<string>()
  for (let p = viewed; p && !path.has(p); p = byId.get(p)?.parentId) path.add(p)

  return path
}

// Lines for the descendants of `rootId` that the engine folds away, drawn under its row's body:
// a 2-column connector a level and a bullet, then the same columns as a row, so the right blocks line up.
export const descendantLines = (rootId: string, all: TreeAgent[], theme: Theme, width: number, isLive: (a: TreeAgent) => boolean, types = typeWidth(all)): string[] => {
  const kids = new Map<string, TreeAgent[]>()
  for (const a of all) {
    if (a.parentId && isLive(a)) kids.set(a.parentId, [...(kids.get(a.parentId) ?? []), a])
  }
  const out: string[] = []
  const walk = (id: string, indent: string, level: number) => {
    const list = kids.get(id) ?? []
    list.forEach((k, i) => {
      const last = i === list.length - 1
      out.push(sgr(240) + indent + (last ? '└ ' : '├ ') + RESET + '◯ ' + rowBody(k, theme, width - 2 * level - 2, types))
      walk(k.id, indent + (last ? '  ' : sgr(240) + '│ ' + RESET), level + 1)
    })
  }
  walk(rootId, '', 1)

  return out
}

// 42s, 3m05s, 1h02m: at most 6 cells below 100 hours
export const duration = (ms: number) => {
  const s = Math.max(Math.floor(ms / 1000), 0)
  const two = (n: number) => String(n).padStart(2, '0')

  return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' + two(s % 60) + 's' : Math.floor(s / 3600) + 'h' + two(Math.floor(s / 60) % 60) + 'm'
}

// Past a minute the seconds move five by five: a row is then drawn again a fifth as often.
export const shownMs = (ms: number) => (ms < 60_000 ? ms : ms - (ms % 5000))

const tokens = (n: number) => (n >= 1000 ? Math.floor(n / 100) / 10 + 'k' : String(n))

// tiered-loop:loop-worker -> loop-worker
const shortType = (t: string) => t.slice(t.lastIndexOf(':') + 1)

// What the row is called: the agent's name, else the task it was given (its label is only its latest progress).
// With neither, its type alone names it.
const titleOf = (a: RowInfo) => a.name ?? a.description

const MAX_TYPE_WIDTH = 16

// Cells the type column takes, so that the names of all rows start at the same place.
export const typeWidth = (all: { type: string }[]): number =>
  Math.min(Math.max(0, ...all.map(a => [...shortType(a.type)].length)), MAX_TYPE_WIDTH)

// One row's body: type then title on the left, model, effort and tokens as a right-aligned block.
export const rowBody = (a: RowInfo, theme: Theme, columns: number, types = typeWidth([a])): string => {
  const model = theme.models[familyOf(a.model ?? '')] ?? theme.models.other ?? FALLBACK
  const effort = String(a.effort ?? 'default')
  const style = theme.efforts[effort] ?? theme.efforts.default ?? FALLBACK
  const clock = theme.time ?? CLOCK
  const left = Math.max(columns - BLOCK_WIDTH, 0)
  const type = cut(rpad(shortType(a.type), types) + '  ', left)
  const title = rpad(titleOf(a), left - [...type].length)

  return (
    sgr(244) + type + RESET +
    BOLD + title + RESET +
    '  ' + sgr(model.color) + model.icon + ' ' + rpad(a.model ? shortModel(a.model) : '…', MODEL_WIDTH) + RESET +
    '  ' + sgr(style.color) + style.icon + ' ' + rpad(effort, EFFORT_WIDTH) + RESET +
    '  ' + sgr(244) + lpad(tokens(a.tokenCount), TOKEN_WIDTH) + RESET +
    '  ' + (a.elapsedMs === undefined ? ' '.repeat(2 + TIME_WIDTH) : sgr(clock.color) + clock.icon + ' ' + rpad(duration(a.elapsedMs), TIME_WIDTH) + RESET)
  )
}
