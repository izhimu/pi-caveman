# pi-caveman — Agent Guide

Caveman mode extension for pi and oh-my-pi. Cuts ~65% output tokens while preserving technical
accuracy. Package: `@izhimu/pi-caveman` v0.6.1.

## Session Start

Read `.agents/state.md` then `.agents/memory.md` before any substantive work.

## Key Paths

| Path | Role |
|---|---|
| `extensions/caveman.ts` | Extension entry point; all hooks and logic |
| `skills/caveman/SKILL.md` | Standard caveman voice ruleset |
| `skills/ultracave/SKILL.md` | Grammar-stripped fragments ruleset |
| `skills/megacave/SKILL.md` | Classical Chinese 文言文 ruleset |
| `tests/extension.test.mjs` | Extension unit tests (22 tests) |
| `tests/skills.test.mjs` | Skill content tests |
| `package.json` | pi/omp manifest; `pi.extensions`, `pi.skills`, `omp.*` |

## Build / Test

```bash
# Run all tests
node --test --test-force-exit tests/*.test.mjs
```

No compilation step — TypeScript is loaded directly by the pi/omp runtime.

## Conventions

- Modes: `caveman`, `ultracave`, `megacave` only. Legacy aliases mapped via `canonicalMode()`.
- `before_agent_start` must return `undefined` (not `null`) when no-op — pi contract.
- `sendMessage` payload must have `customType` and `display` fields — pi contract.
- Tests sandbox all config/flag/home paths; never touch real user config.
- Config files: JSONC-tolerant (BOM, comments, trailing commas). Writes preserve other settings.
- Changelog entry required for every release in `CHANGELOG.md`.

## Memory Bank

- `.agents/README.md` — schema and maintenance rules
- `.agents/memory.md` — decisions, gotchas, architecture
- `.agents/state.md` — current goal, progress, blockers, next actions
