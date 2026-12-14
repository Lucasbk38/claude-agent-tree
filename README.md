# agent-tree

A [Claude Code](https://claude.com/claude-code) mod that draws running subagents as a tree (like `tree`) above the prompt, so you can see which agent spawned which.

![agent tree above the prompt](docs/agent-tree.png)

## Under the status line

The same tree also drives the subagent panel of [claude-statusline](https://github.com/Lucasbk38/claude-statusline): one row per agent with model, effort and token count.

![subagent panel under the status line](docs/subagent-panel.png)

## Subagent rows

The mod redraws each subagent row in the agent list from `~/.claude/statusline/theme.json` (the claude-statusline theme): name and description on the left, model, effort, token count and elapsed time (󰔟, frozen once the agent ends; an optional `time` entry `{color, icon}` in the theme overrides it) as a right-aligned block. It replaces the deprecated `subagentStatusLine` setting, which can be removed. Without that file the rows stay as Claude Code draws them.

Claude Code itself lists a nested subagent only under the agent you are viewing. The mod draws the running descendants of every other row under that row, so sub-subagents show at all times; once you view their parent, Claude Code's own rows take over (nothing is drawn twice). Nested rows are narrowed by their connector, so their right blocks line up with the top-level ones.

## Features

- Shows every live agent, plus finished parents that still have running children.
- Each row: status icon, name, agent type, model family.
- Writes the parent links to `~/.claude/statusline/agent-parents.json` once a second (only when they change) so the companion [claude-statusline](https://github.com/Lucasbk38/claude-statusline) subagent panel can draw the same tree.

## Install

macOS / Linux / Windows (any shell with `claude` on the PATH):

```sh
claude plugin marketplace add Lucasbk38/claude-agent-tree && claude plugin install agent-tree@claude-agent-tree
```

On Windows PowerShell 5, replace `&&` with `;`. Then restart Claude Code, or run `/reload-plugins`.

Tip: nested subagents are limited to 3 levels by default. Raise it with `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` (for example `5`) in the `env` block of `settings.json`.

## Notes

The image is an illustration of the layout with sample agents. MIT licensed.
