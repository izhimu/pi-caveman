# Memory

## 2026-12-14 — Initial bootstrap

### Tech Stack
- TypeScript (ESM), no build step — pi/omp load `.ts` directly at runtime
- Node.js test runner (`node --test`), test files in `tests/*.test.mjs`
- Package: `@izhimu/pi-caveman` v0.6.1, MIT
- Peer deps: `@earendil-works/pi-coding-agent` and `@oh-my-pi/pi-coding-agent` (both optional)

### Architecture
- **`extensions/caveman.ts`** — single entry point for the pi/omp `ExtensionAPI`.
  Hooks: `session_start`, `before_agent_start`, `input`, `turn_end` (and `session_switch` for omp).
- **`skills/caveman/`**, **`skills/ultracave/`**, **`skills/megacave/`** — each has `SKILL.md` (and
  `README.md`). Loaded by `loadSkillContent(mode)`.
- **Mode canonical set**: `caveman`, `ultracave`, `megacave`. Legacy aliases (`full`, `lite`,
  `ultra`, `wenyan*`) mapped via `LEGACY_MODE_MAP` → `canonicalMode()`.
- **Config resolution order**: `CAVEMAN_DEFAULT_MODE` env → nearest repo `.caveman/config.json` or
  `.caveman.json` (walks up) → user `~/.config/caveman/config.json` → fallback `"caveman"`.
- **Reinforcement**: full skill injected on activation/mode-switch; lightweight thesis line on
  subsequent turns. Disableable via `CAVEMAN_REINFORCE=0` or `reinforce: false` in config.
- **Flag file**: `~/.pi/.caveman-active` or `~/.omp/.caveman-active` — holds active mode string.
- **Session stats**: output tokens, cache-read tokens, input tokens, turns; savings estimated via
  `COMPRESSION_RATIOS` per mode.

### Invariants
- `before_agent_start` returns `undefined` (not `null`) when inactive or reinforcement is off (pi
  contract). oh-my-pi accepts both.
- `sendMessage` payload requires `customType` and `display` fields (pi contract).
- Session stats reset only on fresh starts; `resume`/`reload`/`fork` reasons are continuations.
- `parseModeChange` has negation guard + clause-boundary guard to prevent false positives.
- Quoted spans (`` ` `` and `"`) suppress activation/deactivation triggers inside them.

### Gotchas
- No build step: source is `.ts`, shipped as-is; tsconfig is for editor/type-checking only.
- Tests import `../extensions/caveman.ts` directly (Node strips types at load time via pi runtime).
- `withConfigSandbox` and `withSandbox` test helpers sandbox `XDG_CONFIG_HOME`, `HOME`, `APPDATA`,
  `CAVEMAN_DEFAULT_MODE`, and host dir so tests never touch real config or flag files.
- `resolveHostDir()` detects pi vs omp by checking which host directory exists.
- Config files accept UTF-8 BOM, UTF-16LE BOM, JSONC (comments + trailing commas).
- Windows: reads `%APPDATA%\caveman\config.json` first, then `~/.config/caveman/config.json`.
- Standalone `/ultracave` and `/megacave` commands were removed in 0.5.0; use `/caveman ultracave`
  or `/caveman megacave`.

## 2026-12-14 — v0.7.0: prompt-section injection, English megacave, thoughts compression

### Decisions
- **`before_agent_start` injects a system prompt section, never a custom message.** pi exposes
  `event.systemPromptOptions.sections: Record<string, string>` (mutable, normalized
  `NormalizedBuildSystemPromptOptions`); a section written there is diffed by
  `diffSystemPromptSections`, persisted as a `SystemMessage.sections` patch, wrapped in
  `<caveman_rules>` tags, and survives prompt-cache reuse. Verified against
  `pi-coding-agent/dist/core/extensions/runner.js:1129` and `system-prompt.js`.
- **oh-my-pi has no section API.** Its `BeforeAgentStartEvent` is `{prompt, images, systemPrompt:
  string[]}` (upstream `packages/coding-agent/src/extensibility/extensions/types.ts:1065`) and the
  returned `systemPrompt` is a *one-turn* override cleared in the `finally` of the prompt path. So
  the omp branch appends the ruleset to the per-turn prompt string, every turn.
- **Status is UI-only.** `displayStatus` calls `ctx.ui.notify` and nothing else; status text must
  never become a model-visible turn (it used to, via `sendMessage`).
- **Never name the mode in prompt text.** `CAVEMAN MODE ACTIVE — mode: <mode>` was the leak; the
  injection is now the bare skill body and `reinforcementLine` starts at the thesis.
- **Megacave is English telegram mode**, not Classical Chinese: standard abbreviations only (no
  invented shorthand — same token count, worse readability), `=`/`→`/`+`/`&`/`~` for relations,
  skeleton dropped. `wenyan*` aliases still map to it.
- **Session state is factory-scoped.** oh-my-pi re-invokes the extension factory per child session
  while sharing the imported module, so module-level `sessionStats`/`sessionExplicitOff` let a
  subagent corrupt the parent.

### Gotchas
- `session_clear` does not exist in either host: omp's `/clear` (`resetSessionContext`) dispatches
  no extension event, and pi has no equivalent. The registration is forward-compatible only.
- pi's section name must match `/^[a-z][a-z0-9_-]*$/` — hence `caveman_rules`, not a path-like name.
- `buildSystemPromptSections` tags every non-`preamble` section; the transcript stores tagged text,
  so a section diff compares tagged strings.
- Deleting the section (mode off) is done with `delete sections[name]`, which
  `diffSystemPromptSections` turns into a `null` patch entry.
- Three `parseModeChange` tests were ambient-state dependent: they read the machine's real
  `~/.config/caveman/config.json`. They now run under `withConfigSandbox`.
- `npx tsc --noEmit` reports `Cannot find module '@earendil-works/pi-coding-agent'` — peer deps are
  not installed; this is the baseline, not a regression.

## 2026-12-18 — v0.8.0: pi section replacement bug, omp prompt blocks, reasoning tokens

### Decisions
- **pi sections are replaced, not patched.** `diffSystemPromptSections(previous, current)` emits
  `null` for a section the new map omits and the new text for one it changes
  (`dist/core/system-prompt.js:139-150`), and `_preparePromptAndToolLoadout` diffs the transcript's
  current system message against `buildSystemPromptSections(options)`. So the handler must write the
  FULL ruleset on every turn: writing the short `reinforcementLine` truncated rules 1-6 from the
  model's prompt from run 2 on, and `reinforce: false` left the key unwritten, which *deleted* the
  section. `reinforce` is now an oh-my-pi-only knob.
- **oh-my-pi takes `systemPrompt: string[]`, not a joined string.** Its
  `toolCommandPromptDelivery(base, override)` checks whether each original block is still present in
  the override; joining blocks into one string makes `kept()` fail for every block, turning off tool
  command catalog/routes. Append one extra block, never flatten.
- **Reasoning is tracked through both spellings.** pi's `Usage.reasoning`, oh-my-pi's
  `Usage.reasoningTokens`; both are a subset of `output`, so accumulation stays additive. Live omp
  `turn_end` confirmed `usage` carries `input/output/cacheRead/cacheWrite/totalTokens/cost` (no
  reasoning field for that provider).
- **`session_clear` DOES exist on oh-my-pi** — `agent-session.ts:8621` emits it from the `/clear`
  path. Correct the 0.7.0 note: the registration is live on omp, inert on pi.
- **`fallbackRuleset` carries reasoning rule 10** so installs without `skills/` still compress
  thinking; the skills' `## Thoughts` sections were already there.

### Gotchas
- Verified live, not inferred: pi 1.5.2 hands `systemPromptOptions.sections` (`keys: ["caveman_rules"]`)
  and no `systemPrompt` array; omp 18.12.6 hands `systemPrompt` with 3 blocks and NO
  `systemPromptOptions`. A probe extension registered after caveman's sees its result.
- omp sets `process.title = "omp"` and exports `OMP_BIN_NAME`/`OMP_PACKAGE_DIR`; `PI_SESSION_FILE`
  points under `~/.omp/`. pi sets `process.title = "pi"` and `PI_SESSION_FILE` under `~/.pi/`. Host
  detection now checks all of them plus `OMPCODE`.
- The omp plugin actually installed on this machine is `~/.omp/plugins/node_modules/@izhimu/pi-caveman`
  at **0.6.1** while the repo is 0.8.0 — a session started through plain `omp` runs the old code
  (banner still present). Reinstall or use `-e ./extensions/caveman.ts` to test the repo.
- `omp -p` with `--no-session` still runs the full hook path, so it is a usable live smoke test;
  `pi -p` in this environment fails upstream with `Invalid model: standard` (config issue, not code).
- Status rendering must stay ANSI-free where it reaches `notify` in tests: existing tests match
  `/ (\d+) turns/`, so keep the leading-space layout.
