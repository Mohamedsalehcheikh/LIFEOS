# Metrics

Every number shown in the app must come from stored data through these definitions. Items marked **implemented** have unit tests; items marked **proposed** are drafted for their milestone and are not code yet.

## Sleep (implemented — `src/features/sleep/stats.ts`, `time.ts`)

**Sleep duration.** From two clock times: minutes moving forward from bedtime to wake time, crossing midnight (23:30 → 07:00 = 450). Equal times = 0. From two ISO timestamps: `wake − bedtime`, rounded to whole minutes; wake must be after bedtime and the span ≤ 24 h.

**Circular mean / standard deviation of times of day.** Each time becomes an angle `θ = 2π · minutes / 1440`. With `R` the length of the mean unit vector:

- mean = `atan2(mean sin θ, mean cos θ)` converted back to minutes
- SD = `sqrt(−2 ln R) · 1440 / (2π)` minutes

Identical times → SD 0. Times spread evenly around the clock → SD = ∞.

**Consistency score (0–100, integer).** Requires ≥ 3 nights, else `null`.

```
spread = mean( circularSD(bedtimes), circularSD(wakeTimes) )     // minutes
score  = round( 100 × (1 − min(spread, 120) / 120) )
```

0 min → 100 · 30 min → 75 · 60 min → 50 · ≥ 120 min → 0.

**Sleep debt vs target.** `Σ max(0, target − duration)` over the nights in range. No pay-back for long nights.

**Average bed/wake time.** Circular mean (above).

**Short-sleep note.** Target < 360 min shows a gentle note. The target itself is never changed automatically.

**Getting out of bed.** `delay = minutes from alarm to out-of-bed` (crosses midnight; > 12 h rejected). Trend = mean of the latest 7 entries − mean of the 7 before; ≤ −2 min "improving", ≥ +2 "worsening", else "steady"; fewer than 3 entries in either window → "insufficient data".

## 14-day program (implemented — `program.ts`)

- `totalShift` = shorter way round the clock from current to target bedtime (tie at 12 h → earlier).
- `length = smallest n ≥ max(14, ceil(totalShift / cap))` such that every step ≤ `cap`.
- Cumulative shift on day *d* of *n*: `round5(totalShift · d / n)` (clamped to `totalShift`); day *n* = `totalShift` exactly.
- `wake = bedtime + duration` every day → duration constant.
- `windDown = bed − 60`, `screenOff = bed − 45`, `caffeineCutoff = bed − 480` (minutes).

## Habits (proposed — Milestone 4)

- **Scheduled day:** a day on which the habit is due (its schedule days).
- **Streak:** consecutive *scheduled* days completed, ending today or the last scheduled day. Non-scheduled days neither extend nor break a streak. A scheduled day not completed breaks it (today is not counted as broken until it ends).
- **Completion %:** completed scheduled days ÷ scheduled days in range.

## Daily progress ring (proposed — Milestone 7, to be unit-tested)

```
components = { tasks: weight 0.5, habits: weight 0.3, focus/study: weight 0.2 }
ratio_i    = done_i / planned_i          // only for components with planned_i > 0
progress   = Σ w_i · ratio_i / Σ w_i     // over components that have something planned
```

If nothing is planned today, progress is `null` and the ring shows an empty state instead of 0 %.

## Goals (proposed — Milestone 6)

Completion % = done items ÷ total items, where items are milestones plus linked tasks; a goal with no items shows "no progress data" instead of 0 %. Status: *overdue* if deadline passed and not completed; *on-track* if completion % ≥ elapsed-time % between creation and deadline.
