import type { ModelEffort } from 'claude-code'

// The slice of the statusline's theme.json the rows read: ansi256 colour + glyph per model family / effort.
type Style = { color: number; icon: string }
export type Theme = { models: Record<string, Style>; efforts: Record<string, Style> }

// The fields of an agent a row shows.
export type RowInfo = {
  name?: string
  type: string
  label: string
  description: string
  model?: string
  effort?: ModelEffort | number
  tokenCount: number
}

// for a theme file that lacks the entry
const FALLBACK: Style = { color: 245, icon: ' ' }
const NAME_WIDTH = 18
const MODEL_WIDTH = 10
const EFFORT_WIDTH = 7
const TOKEN_WIDTH = 6
// Right block: 2 spaces, icon + space + model, 2 spaces, icon + space + effort, 2 spaces, tokens (an icon is one cell).
const BLOCK_WIDTH = 2 + (2 + MODEL_WIDTH) + 2 + (2 + EFFORT_WIDTH) + 2 + TOKEN_WIDTH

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

const tokens = (n: number) => (n >= 1000 ? Math.floor(n / 100) / 10 + 'k' : String(n))

// One row's body: name and description on the left, model, effort and tokens as a right-aligned block.
export const rowBody = (a: RowInfo, theme: Theme, columns: number): string => {
  const model = theme.models[familyOf(a.model ?? '')] ?? theme.models.other ?? FALLBACK
  const effort = String(a.effort ?? 'default')
  const style = theme.efforts[effort] ?? theme.efforts.default ?? FALLBACK
  const descWidth = Math.max(columns - NAME_WIDTH - 1 - BLOCK_WIDTH, 0)

  return (
    BOLD + rpad(a.name ?? a.type, NAME_WIDTH) + RESET +
    ' ' + sgr(250) + rpad(a.label || a.description, descWidth) + RESET +
    '  ' + sgr(model.color) + model.icon + ' ' + rpad(a.model ? shortModel(a.model) : '…', MODEL_WIDTH) + RESET +
    '  ' + sgr(style.color) + style.icon + ' ' + rpad(effort, EFFORT_WIDTH) + RESET +
    '  ' + sgr(244) + lpad(tokens(a.tokenCount), TOKEN_WIDTH) + RESET
  )
}
