# LifeOS — project rules for Claude Code

Arabic-first (RTL), local-first personal life-management PWA. Read `docs/PLAN.md` (status + architecture) and `docs/DECISIONS.md` before changing anything.

## Working method
- Plan before large tasks and agree the plan with the owner first; split exploration from execution (subagents for big sweeps).
- Build in the milestone order in `docs/PLAN.md`. One milestone = runnable, typed, linted, tested, committed.
- **Verify before saying done:** run it. Never report a check as passing unless it was actually run.
- No fake functionality: every button/route must work, or be labelled honestly in the UI and in `docs/LIMITATIONS.md`.
- Ask only when blocked; otherwise pick a sensible default and record it in `docs/DECISIONS.md`.

## Commands
- `npm run typecheck` — `tsc --noEmit` (strict)
- `npm test` — unit tests (currently via `tsx --test`; see `scripts/vitest-shim.ts`)
- `npm run check` — both
- Target once the stack is installed: `lint`, `build`, `e2e` too; the final gate is `npm run lint && npm run typecheck && npm run test && npm run build && npm run e2e`.

## Conventions
- Pure logic lives in `src/features/<name>/` with no React/Dexie imports, and has unit tests next to it.
- UI reaches storage only through `src/data/repositories/*`.
- RTL: Tailwind **logical** utilities only (`ms-*`, `ps-*`, `start-*`, `text-start`); never `left/right`. Arabic UI text, English only as small secondary labels.
- Tests: `import { describe, it } from 'vitest'` + `node:assert/strict`. Cover edge cases (midnight crossing, odd minutes, invalid input), not just the happy path.
- Sleep rules that must never regress: duration is never reduced; daily shift never exceeds the cap (extend the program instead); two missed days → offer hold/re-plan, never catch-up; no "sleep less" messaging.
- Docs must match reality: update `PLAN.md` status and `LIMITATIONS.md` in the same commit as the change.
