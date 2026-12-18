# pi-caveman

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![pi extension](https://img.shields.io/badge/pi-extension-green.svg)](https://github.com/earendil-works/pi)
[![npm version](https://img.shields.io/npm/v/@izhimu/pi-caveman.svg)](https://www.npmjs.com/package/@izhimu/pi-caveman)

Caveman mode for [pi](https://github.com/earendil-works/pi) and [oh-my-pi](https://github.com/can1357/oh-my-pi). Ultra-compressed communication — cuts **65% output tokens** (measured) while maintaining full technical accuracy.

Upstream: [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman)

## Features

- **Auto-activates** on every pi / oh-my-pi session (default: `caveman` mode)
- **3 dedicated skills** — `caveman` (smart concise voice), `ultracave` (payload only, fragments), and `megacave` (telegram mode: abbreviations, symbols, minimum words)
- **9 core upstream 3.2.0 rules plus a reasoning rule** — answer first, kill ceremony, STE clarity, preserved comments, bounded tool runs; thinking compresses too
- **Reasoning compression** — the rules cover the model's thinking blocks, not just the visible answer; `/caveman status` reports reasoning tokens when the provider exposes them
- **System-prompt injection** — rules load as a named prompt section (`caveman_rules`), so they are cache-stable, never appear as a fake user turn, and never name the active mode
- **Host-accurate** — pi gets a mutable prompt section; oh-my-pi gets an appended prompt block, so its tool-command routing still sees the original blocks verbatim
- **Natural language triggers** — "talk like caveman", "be brief", "stop caveman", "normal mode" (with negation guard and gap whitelist)
- **Direct persistence & aliases** — `/caveman <mode>` instantly applies and persists; legacy aliases (`full`, `lite`, `ultra`, `wenyan`) seamlessly mapped
- **Token savings stats** — tracks session output tokens and estimated savings via `/caveman status` or `/caveman-status`
## Install

### npm (recommended)

For pi:
```bash
pi install @izhimu/pi-caveman
```

For oh-my-pi (omp):
```bash
omp plugin install @izhimu/pi-caveman
```

### From git

```bash
# Global (pi)
pi install git:github.com/izhimu/pi-caveman

# Project-local (pi)
pi install git:github.com/izhimu/pi-caveman -l
```

### Quick test (no install)

```bash
pi -e ./extensions/caveman.ts
# or
omp -e ./extensions/caveman.ts
```

## Commands

| Command | Effect |
|---------|--------|
| `/caveman` | Activate default caveman mode (persists) |
| `/caveman <mode>` | Switch mode: `caveman`, `ultracave`, `megacave`, `off`, `status` (persists) |
| `/caveman status` | Show current mode, session token usage, and config paths |
| `/caveman-status` | Alias for `/caveman status` |
| `/caveman off` | Deactivate caveman mode (persists) |

All `/caveman` mode switches automatically persist to user config (`~/.config/caveman/config.json` or `%APPDATA%\caveman\config.json`). Legacy aliases (`full`, `lite`, `ultra`, `wenyan*`) are transparently mapped.

Natural-language triggers also work: "talk like caveman", "be brief", "less tokens", "stop caveman", "normal mode".

## Skills & Modes

| Skill / Mode | Description | Savings |
|--------------|-------------|---------|
| **`caveman`** | Smart caveman voice. Terse, active voice, 9 upstream 3.2.0 rules plus a reasoning rule (default) | ~65% tokens |
| **`ultracave`** | Maximum compression. Grammar stripped, payload only, fragments | ~75% tokens |
| **`megacave`** | Telegram mode. Standard abbreviations, symbols for relations, skeleton cut. Same language as the user | ~80% tokens |

### Examples

**Q: "Why does my React component re-render?"**

- **caveman:** "New object ref each render. Inline object prop = new ref = re-render. Wrap in `useMemo`."
- **ultracave:** "Inline obj prop, new ref, re-render. `useMemo`."
- **megacave:** "Inline obj → new ref → re-render. `useMemo`."
## Configuration

Switch and persist directly with `/caveman <mode>` (e.g. `/caveman ultra`).

Default mode resolution order:

1. `CAVEMAN_DEFAULT_MODE` environment variable
2. Repo-local: nearest `.caveman/config.json` or `.caveman.json` naming `defaultMode` (walks up to root)
3. User config: `~/.config/caveman/config.json` (or `%APPDATA%\caveman\config.json`, then `~/.config/caveman/config.json`, on Windows)
4. `caveman` (fallback default)

Manual config file format:
```json
{
  "defaultMode": "ultracave",
  "reinforce": true
}
```

Config files accept UTF-8 BOM, UTF-16LE BOM, comments, and trailing commas. Set `reinforce` to `false` or `CAVEMAN_REINFORCE=0` to send only a one-line reminder instead of the full ruleset on subsequent oh-my-pi turns; activation and mode changes still inject the full skill ruleset. The switch resolves through `CAVEMAN_REINFORCE`, repo config, then user config.

On pi the switch has no effect: the ruleset lives in the `caveman_rules` section and is rewritten identically every turn. A shorter reminder there would replace the section rather than extend it, deleting rules 1-6 from the model's system prompt.

## How It Works

pi and oh-my-pi load extensions and skills declared in `package.json` (`pi` / `omp`). This extension hooks four lifecycle events (three session boundaries share one handler):

1. **`session_start` / `session_switch` / `session_clear`** — writes mode flag, notifies user via toast, resets counters on fresh sessions, preserves mid-session modes across compactions/reloads
2. **`before_agent_start`** — writes the ruleset to the `caveman_rules` system-prompt section on pi; on oh-my-pi, which has no section API and clears overrides each turn, appends it as a new block to the per-turn prompt array
3. **`input`** — intercepts `/caveman` commands and natural-language triggers (with negation and clause-boundary guards)
4. **`turn_end`** — accumulates token usage (input, output, cache-read, reasoning) and savings stats

## Project Structure

```
pi-caveman/
├── extensions/
│   └── caveman.ts          # pi & omp ExtensionAPI integration & mode manager
├── skills/
│   ├── caveman/            # Standard caveman voice (SKILL.md)
│   ├── ultracave/          # Grammar-stripped fragments (SKILL.md)
│   └── megacave/           # Telegram mode: abbreviations, symbols (SKILL.md)
├── CHANGELOG.md
├── package.json            # pi & omp package manifest
├── tsconfig.json
├── LICENSE
└── README.md
```

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for release history.

## License

[MIT](LICENSE) © [izhimu](https://github.com/izhimu)
