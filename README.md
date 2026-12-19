# LifeOS — Your Life. Your Time. Your Progress.

Arabic-first (RTL), local-first personal life-management PWA (planner, sleep repair, habits, focus, studies, goals, analytics).

## Current state

**Only the sleep engine exists** (`src/features/sleep/`). There is no UI yet — see `docs/PLAN.md` for why and what comes next, and `docs/LIMITATIONS.md` for exactly what works.

## Run what exists

Requires Node 22+.

```bash
npm install        # typescript, tsx, @types/node
npm run check      # strict type-check + 55 unit tests
```

Offline fallback (no install): with `tsx` available globally, `npm test` works as-is. `npm run typecheck` needs `@types/node`; without it, run `tsc --noEmit --typeRoots <dir containing @types/node>` (this is how it was verified in the environment that produced this slice).

## Use the engine

```ts
import { generateProgram } from './src/features/sleep/program';

const program = generateProgram({
  startDate: '2026-12-20',
  currentBedtime: '03:00',
  targetBedtime: '00:00',
  targetWakeTime: '08:00',   // duration = 8 h, preserved every day
});
program.days[0];   // { day: 1, date, bedtime, wakeTime, windDownStart, screenOff, caffeineCutoff, tips, … }
```

## Docs

`docs/PLAN.md` · `docs/DECISIONS.md` · `docs/METRICS.md` · `docs/LIMITATIONS.md` · `CLAUDE.md`
