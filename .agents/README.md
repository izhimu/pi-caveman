# Memory Bank Schema

## Files

- `memory.md` — persistent knowledge: tech stack, architecture, invariants, gotchas, decisions.
  Append `## YYYY-MM-DD — <topic>` entries. Never silently delete prior entries. Supersede wrong
  entries by appending a newer one.
- `state.md` — always-current status. Rewrite with: Goal, Today's progress, Blockers, Next actions.
  Update last, after code and docs land.
- Root `AGENTS.md` — stable repo guidance for every tool. Re-read at session start.

## Maintenance Rules

- Read `state.md` then `memory.md` before any substantive work.
- After a large successful task (feature, multi-file change, root-cause bug fix, migration, contract
  change), run the **sync** skill to update these files.
- Skip sync for typos, version bumps, one-line tweaks.
- Never store secrets, tokens, or private URLs here.
