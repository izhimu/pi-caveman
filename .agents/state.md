# State

## Goal
Maintain and evolve the `@izhimu/pi-caveman` pi/omp extension package.

## Today's Progress
- Shipped **v0.8.0** (`package.json`, `CHANGELOG.md`, `README.md`):
  - **pi section truncation fixed.** A non-mode-change run wrote only the one-line reminder into
    `caveman_rules`; pi's `diffSystemPromptSections` treats that as a replacement, so rules 1-6 and
    the mode-specific rule disappeared from the system prompt after the first run. The section is
    now rewritten with the full ruleset every turn (diff becomes a no-op, cached prefix stable).
  - **`reinforce: false` no longer deletes the section on pi.** An unwritten section becomes a
    `null` patch. The switch is documented and implemented as oh-my-pi-only; omp still gets the
    short reminder after the activation turn.
  - **oh-my-pi prompt blocks preserved.** The handler joined `systemPrompt: string[]` into one
    string, which breaks omp's `toolCommandPromptDelivery` block checks. It now appends the ruleset
    as one extra block and leaves the originals byte-identical.
  - **Reasoning tokens tracked and shown.** `turn_end` reads `usage.reasoning` (pi) or
    `usage.reasoningTokens` (omp); `/caveman status` adds `N of that reasoning (X% of output)` when
    the provider reports a value.
  - **`fallbackRuleset` gained rule 10** (think in the same compression), so installs without a
    `skills/` directory still compress reasoning.
  - **Host detection hardened** with `OMP_BIN_NAME`, `OMP_PACKAGE_DIR`, `OMPCODE`, and omp session
    paths in `PI_SESSION_FILE` (both separators).
  - **Stale comments corrected**: `session_clear` is real on oh-my-pi (`agent-session.ts:8621` from
    `/clear`), not forward-compat only.
  - Tests: 28 pass. New coverage for consecutive pi turns (reinforce on and off), the omp block
    array, both reasoning-usage spellings, and the row's absence when unreported.

## Blockers
None.

## Next Actions
- Reinstall the extension for this machine's omp: `~/.omp/plugins/node_modules/@izhimu/pi-caveman` is
  still **0.6.1**, so a normal `omp` run executes the old code (banner still in the prompt).
- Publish: `npm publish` for `@izhimu/pi-caveman@0.8.0` when the user asks.
- No token measurement exists for the rewritten megacave; the figure in `skills/caveman/README.md`
  is labelled as pre-rewrite.
- `pi -p` fails in this environment with `Invalid model: standard` — a local model-config issue,
  unrelated to the extension.
