# Changelog

All notable changes to `@izhimu/pi-caveman` will be documented in this file.

## [0.8.0] - 2026-12-18

### Fixed
- **pi lost most of the ruleset after the first turn**: on any non-mode-change run the handler wrote only the one-line reminder into `caveman_rules`. pi diffs each section against the transcript copy and applies a *replacement*, so rules 1-6, the mode-specific language rule, and the reasoning rule vanished from the system prompt from the second run onward. The section is now rewritten with the full ruleset every turn, which makes the diff a no-op and keeps the cached prefix stable.
- **`reinforce: false` deleted the section on pi**: the handler left `caveman_rules` unwritten, and `diffSystemPromptSections` turns an omitted section into a `null` patch. pi now ignores the switch; it remains an oh-my-pi knob, which has no section to clobber.
- **oh-my-pi prompt blocks were flattened**: the handler joined `systemPrompt: string[]` into one string, destroying the block boundaries oh-my-pi's `toolCommandPromptDelivery` inspects to keep tool-command routing alive. The ruleset is now appended as an extra block and every original block stays byte-identical.
- **Host detection missed real oh-my-pi sessions**: the flag now also reads `OMP_BIN_NAME`, `OMP_PACKAGE_DIR`, `OMPCODE`, and an omp transcript path in `PI_SESSION_FILE` (both separators), so a Termux/managed omp run no longer writes `~/.pi/.caveman-active`.

### Added
- **Reasoning tokens in `/caveman status`**: `turn_end` accumulates `usage.reasoning` (pi) or `usage.reasoningTokens` (oh-my-pi) and the status block shows `N of that reasoning (X% of output)` when the provider reports it. Reasoning is a subset of output, so totals stay comparable.
- **Reasoning rule in the fallback ruleset**: rule 10 states that thinking compresses like output. Packages installed without `skills/` previously lost the `## Thoughts` guarantee entirely.
- **`session_clear` resets counters on oh-my-pi**: its `/clear` path emits the event (verified in `agent-session.ts`); pi never does, so the registration is inert there.

### Changed
- Status and mode toasts stay UI-only; `notifyMode` no longer touches the status bar, which it cleared while the mode was active.

### Testing
- 28 tests pass. New coverage: the full ruleset surviving consecutive pi turns with reinforcement both on and off, oh-my-pi's array-shaped prompt keeping its first block, both reasoning-usage spellings, and omission of the reasoning row when unreported. Verified live against pi 1.5.2 (`sections: ["caveman_rules"]`) and omp 18.12.6 (`systemPrompt` array, no section API).

## [0.7.0] - 2026-12-14

### Fixed
- **Mode name leaked into model context**: the `before_agent_start` injection prefixed every ruleset with `CAVEMAN MODE ACTIVE — mode: <mode>`, and `/caveman status` sent its ANSI status block through `sendMessage`. Both reached the provider as `role: "user"` turns, so the model was told its own mode name and read a colour-coded stats box. Neither exists now: the ruleset is plain skill text, and status is UI-only (`ctx.ui.notify`).
- **oh-my-pi subagent state pollution**: `sessionStats` and `sessionExplicitOff` were module-level. oh-my-pi re-invokes the extension factory per child session while sharing the imported module, so a subagent's counters and its `/caveman off` corrupted the parent session. Both now live in factory scope.

### Changed
- **Injection is a system prompt section, not a custom message**: the ruleset is written to `event.systemPromptOptions.sections.caveman_rules` on pi (a named, diffed, cache-stable section persisted as a system-section patch). oh-my-pi exposes no section API and treats a returned `systemPrompt` as a one-turn override, so there the ruleset is appended to the per-turn prompt string.
- **Megacave is English telegram mode, not Classical Chinese**: standard abbreviations (u, ur, b/c, tho, w/), symbols for relations (`=` `→` `+` `&` `~`), articles/pronouns/copulas cut, one fact per line. Code, paths, errors, negations, and numbers stay verbatim. Legacy `wenyan*` aliases still map to it.
- **Thoughts are covered by the rules**: all three skills gained a `## Thoughts` section, and the per-turn reminder states it — reasoning compresses the same way as the answer.
- `/caveman status` and `/caveman-status` report through the TUI toast only; in non-UI (RPC/JSON) mode they print nothing.

### Added
- `session_clear` is registered as a session boundary. No current host emits it; the registration is forward-compatible, and an unknown reason resets state.

### Testing
- Runtime tests now cover both host shapes: pi (section mutation, `undefined` return) and oh-my-pi (per-turn `systemPrompt` append, no section API). Added regressions for the mode-name leak, UI-only status, factory isolation across parent/child bindings, and the megacave rewrite. 26 tests pass.
- Three `parseModeChange` tests were previously order-dependent on the machine's real `~/.config/caveman/config.json` (with `defaultMode: "off"` they failed); they are now sandboxed.

## [0.6.2] - 2026-12-16

### Fixed
- **Direct directory loading on pi & oh-my-pi**: changed `package.json` `pi.extensions` and `omp.extensions` from `["./extensions"]` to `["./extensions/caveman.ts"]`. Both hosts only look for `index.{ts,js}` inside a manifest-declared directory under direct directory loading (`-e <dir>` / `.pi/extensions/<dir>` / `.omp/extensions/<dir>`), which failed or silently loaded 0 extensions without an `index.ts`.

### Testing
- Added a manifest regression asserting `pi.extensions` and `omp.extensions` resolve directly to existing files; all 23 tests pass.

## [0.6.1] - 2026-11-19

### Fixed
- **Pi `before_agent_start` contract**: inactive sessions and disabled reinforcement now return `undefined` instead of `null`, matching the current `ExtensionHandler` result type. oh-my-pi behavior is unchanged.

### Testing
- Updated the sandboxed mock-host regression to require `undefined`; all 22 tests pass.

## [0.6.0] - 2026-11-17

### Added & Changed
- **Upstream hook sync (`v3.2.0..9b243662`)**: `defaultMode` now accepts UTF-8 BOM, UTF-16LE BOM, comments, and trailing commas. Mode writes preserve other JSONC settings. Repo config files without a recognized `defaultMode` no longer hide a sibling or parent config. Windows reads `%APPDATA%\caveman\config.json`, then `~/.config/caveman/config.json`. Missing skill files now fall back to the complete core ruleset instead of a one-line reminder.
- **Configurable reinforcement**: `CAVEMAN_REINFORCE` and the `reinforce` config field can disable repeated per-turn reminders. Activation and mode changes still inject the full skill ruleset. Resolution order is environment, nearest repo config naming the setting, user config, then enabled.

### Testing
- Added sandboxed regressions for hand-edited config parsing, config precedence, Windows fallback, and reinforcement behavior. Verified all host API calls against current pi and oh-my-pi source; no host adaptation was needed.

## [0.5.0] - 2026-10-24

### Removed
- **Standalone `/ultracave` and `/megacave` slash commands** (including their plugin-namespaced `/caveman:ultracave` / `/caveman:megacave` forms and the `input` interception branches). The modes themselves are unchanged and remain reachable via `/caveman ultracave`, `/caveman megacave` (plus legacy aliases `ultra`, `wenyan*`) and natural-language triggers.

## [0.4.1] - 2026-10-24

### Fixed
- **Host API conformance for `sendMessage`**: the `/caveman status` summary is now sent as `{ customType: "caveman-status", content, display: false }`, matching pi's `SendMessageHandler` payload (which requires `customType`/`display` and has no `attribution` field). The old call passed an unsupported `attribution: "user"` and omitted `customType`, so pi persisted a session entry with `customType: undefined`. oh-my-pi accepts both shapes.
- **Session boundary handling**:
  - Fixed a dead-code bug: `reason === "resume" || reason === "reload" || "fork"` was always truthy (the last operand is a non-empty string literal), so session stats never reset on fresh sessions.
  - oh-my-pi adaptation: its `session_start` carries no `reason` and fires only on initial load; mid-process switches arrive as a separate `session_switch` event with reason `new|resume|fork`. The extension now handles both events; on pi the extra registration is a no-op (its runtime accepts arbitrary event names and never dispatches it).

### Testing
- Added mock-`ExtensionAPI` runtime tests: status message payload shape (including the `attribution` regression guard) and session stats continuity across `reload`/`resume`/`fork`/`session_switch` boundaries, sandboxed via `XDG_CONFIG_HOME` so they never touch `~/.pi`, `~/.omp`, or the machine caveman config.

## [0.4.0] - 2026-10-10

### Added & Changed
- **Three Skills, One Mode Model (Upstream 3.2.0 Sync)**:
  - Replaced the 6 intensity levels with 3 dedicated standalone skills:
    - `caveman`: Default smart terse voice, adhering to 9 core rules.
    - `ultracave`: Grammar stripped, fragments only, each fact once.
    - `megacave`: Classical Chinese (文言文) register with character minimization.
  - Shipped `skills/ultracave/` and `skills/megacave/` skills directories alongside `skills/caveman/`.
  - Added `canonicalMode()` to seamlessly map legacy mode names (`full`, `lite`, `ultra`, `wenyan*`) to the new three-skill architecture.
- **Upstream 3.2.0 Core Rules**:
  - Rule 6: Retain existing file comments in full unless explicitly asked to modify them.
  - Rule 7: Bounded tool runs — no narration between routine tool calls; single-line phase notices.
  - Exceptions: Always use full sentences when offering options or asking clarifying questions to the user.
  - Updated reinforcement thesis line extraction to synchronize with skill definitions.
- **Commands & UX**:
  - Added dedicated `/ultracave` and `/megacave` slash commands.
  - Supported `/caveman status` as a first-class subcommand.
  - Non-permanent status bar: clears status bar on mode changes and session start while providing clean transient toast notifications (`ui.notify`).
- **Testing**:
  - Comprehensive unit test suite covering mode canonicalization, three-skill loading, negation boundaries, and slash command parsing without logic duplication.

## [0.3.0] - 2026-09-17

### Changed & Improved
- **Upstream Core Sync**: Synchronized `skills/caveman/SKILL.md` with upstream Caveman ruleset:
  - Added ASD-STE100 Simplified Technical English clarity register (sentences ≤20 words, imperative instructions, unambiguous terms).
  - Added explicit reply-language precedence (honoring user/project language directives while preserving technical terms).
  - Removed meta-announcements and boilerplate prefixes (`me caveman think`, `Caveman:` tags).
  - Shortened skill description and token-optimized punctuation.
- **Host Adaptation (pi & oh-my-pi)**:
  - Dynamic host directory resolution (`~/.pi` vs `~/.omp`) for flags and logs.
  - Gated prompt reinforcement: injects full ruleset on activation or mode change; subsequent turns use lightweight one-line reminders to save tokens and avoid prompt cache misses.
  - Session persistence: preserves mid-session modes across compactions, reloads, and forks.
  - Removed unsupported `attribution: "system"` property from injected custom messages.
  - Added `"omp"` manifest and optional peer dependencies in `package.json`.
- **Robust Mode Parsing**:
  - Integrated upstream gap whitelist (`ACTIVATION_GAP`) to prevent false positives on phrases like "i want to start building a caveman-themed game".
  - Added clause-bounded negation detection (`don't activate caveman` won't trigger; `don't use vim, activate caveman` works).
- **Pruning**:
  - Removed `caveman-compress` skill and Python scripts to keep the package lightweight and focused purely on core caveman communication.

## [0.2.1] - 2026-08-21

### Changed & Improved
- **Prompt Rules Upstream Sync**: Synchronized core compression rules with upstream Caveman v2.2.0 — added anti-expansion guards (no fake broken grammar), verb preservation on equal token cost, and clear external issue/ticket boundaries.
- **Robust Mode Parser**: Added quoted-span disambiguation to prevent quoted text like `"stop caveman"` from triggering deactivation; added punctuation and quote normalization for `/caveman` arguments.
- **Enhanced `caveman-compress`**: Fixed Windows `cp1252` encoding exceptions, improved CommonMark code fence parsing, and preserved original file line endings (CRLF/LF) atomically.
- **Skill Slimming**: Trimmed redundant cloud-dependent and generic workflow skills to reduce initial system prompt index overhead by ~75%.

## [0.2.0] - 2026-08-16

### Added
- Multi-skill integration for pi package format.
- Namespaced slash commands and extended mode parsing.
- Published package under `@izhimu/pi-caveman`.

## [0.1.0] - 2026-07-15

### Added
- Initial release of pi-caveman extension for the Pi coding agent.
- 6 compression intensity levels (`lite`, `full`, `ultra`, `wenyan-lite`, `wenyan-full`, `wenyan-ultra`).
- Per-turn prompt reinforcement and auto-activation support.
- Session token tracking and estimated savings display via `/caveman-status`.
