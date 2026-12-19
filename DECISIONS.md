# Decisions

Each entry: what was decided, why, and what would change it.

## D1 — Build the dependency-free sleep engine first; defer the UI scaffold
Package installs were disabled, so Vite/React/Dexie etc. could not be installed or verified. The sleep engine is the brief's highest-priority module and needs no dependencies, so it was built and tested first. *Revisit:* as soon as `npm install` works, do Milestone 1.

## D2 — Tests use Vitest's API, run offline through `tsx --test`
Tests import `describe`/`it` from `'vitest'` and assert with `node:assert/strict`. Offline, `vitest` is aliased (tsconfig `paths`) to `scripts/vitest-shim.ts`, which re-exports `node:test`. Under real Vitest the same files run unchanged. *Revisit:* delete the shim and alias when Vitest is installed.

## D3 — Times of day are `HH:MM` strings on a 1440-minute circle
The engine works in minutes-since-midnight. Averages and spreads use **circular** statistics, because a plain mean/SD breaks around midnight (23:30 and 00:30 would average to noon). Program times are local wall-clock values; logged instants are stored separately as ISO/UTC (see PLAN §4).

## D4 — Consistency score = mean circular SD of bed and wake times, mapped linearly to 0–100
Formula and constants live in `METRICS.md`. Needs ≥ 3 nights; fewer returns `null` rather than a made-up number. 120 min of spread scores 0 (a round, easy-to-explain cut-off, not a clinical threshold).

## D5 — Sleep debt counts shortfalls only
`debt = Σ max(0, target − actual)`. Long nights do not "pay back" short ones. Simple, conservative, easy to explain; avoids implying you can bank sleep.

## D6 — The program preserves duration by deriving wake time from bedtime
Each day `wake = bedtime + duration`. The duration must equal the target bedtime→wake window exactly (`TARGET_WINDOW_MISMATCH` otherwise) and must be 240–720 min (`DURATION_OUT_OF_RANGE`). Below 6 h is allowed but carries a gentle Arabic health note; the engine never raises or lowers the user's value. The current wake time input is informational only. *Judgement call:* the 4-hour floor rejects values that would amount to planning sleep deprivation.

## D7 — Daily shift cap: multiples of 5 in 5–45, default 30; extend instead of exceeding
Bedtimes snap to a 5-minute grid, the last day lands exactly on target, and the program length is the smallest `≥ 14` for which every day-to-day step is within the cap. A 9-hour shift therefore takes 18+ days, never 14 days with 40-minute jumps. The loop is proven by a 876-case sweep (300 pseudo-random inputs including odd times like 02:43, plus a 24×24 grid).

## D8 — Direction is the shorter way around the clock; exactly 12 h goes "earlier"
The brief says shift earlier. If the target is later than the current time by less than 12 h, the program shifts later (with duration still constant) and shows a notice, because forcing a 20 h backwards shift would be absurd. A tie at 12 h is treated as earlier.

## D9 — Wind-down 60 min, screens off 45 min, caffeine cut-off 8 h before bed
Common sleep-hygiene heuristics, not medical advice. Wind-down and screen-off are user-configurable per program; the caffeine cut-off is a constant for now. The UI must always show the "see a doctor if problems persist" note.

## D10 — Weekend tip uses Friday/Saturday by default
Algeria's weekend is Friday–Saturday; `weekendDays` is configurable. On those days the second tip is the "keep your wake time" tip.

## D11 — Adherence: no check-in counts as missed; today never counts
Only plan days strictly before today are evaluated (today's check-in may still come). Two consecutive missed days → state `decision-needed` with options `hold` and `replan`. There is deliberately **no catch-up** option.

## D12 — Hold and re-plan semantics
*Hold* repeats a given day's bedtime for 1–14 days and pushes later days out; steps are untouched so the cap still holds. *Re-plan* generates a fresh program from the bedtime the person actually reached (the last followed day, or the start), same targets/duration/options.

## D13 — Strict TypeScript, extensionless imports
`strict`, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`. Extensionless relative imports keep the code Vite-compatible. Installed `tsc` (7.x) rejects `baseUrl`, so path aliases use `paths` alone.

## D14 — Get-up tracker trend = latest 7 entries vs the 7 before
Needs ≥ 3 entries in each window, else `insufficient-data`. A change within ±2 min is "steady". Delays over 12 h are rejected as data errors.

## D15 — Progress ring formula (proposed, not yet implemented)
See `METRICS.md`. Components with nothing planned are excluded and weights renormalised; if nothing is planned at all the ring shows an empty state, not 0 %.
