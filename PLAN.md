# LifeOS — Plan

Arabic-first (RTL), local-first personal life-management PWA. Source of truth for scope: the original build brief. This file records *how* it will be built and *where it stands*.

## 1. Status (read this first)

| Milestone | Status |
|---|---|
| 1. Foundation (scaffold, tokens, RTL/i18n, Dexie, components, PWA, onboarding) | **Not started** — blocked, see §2 |
| 2. Planner & Calendar | Not started |
| 3. Sleep | **Engine done and tested** (`src/features/sleep/`); UI, storage, reminders not started |
| 4. Habits | Not started |
| 5. Focus & Studies | Not started |
| 6. Goals | Not started |
| 7. Dashboard & Analytics | Not started (progress-ring formula drafted in `METRICS.md`) |
| 8. Assistant & Notifications | Not started |
| 9. Settings, export/import, polish | Not started |

Verified so far: `tsc --noEmit` (strict) passes; 55 unit tests pass; a mutation check confirmed the tests fail when the cap, duration, circular-time or missed-day logic is broken. Nothing in the UI exists yet.

## 2. Blocker found at the start

The environment that produced this slice had **package installs disabled** (no network for npm/pip). Present: Node 22, TypeScript, tsx, React/ReactDOM (global), esbuild, Chrome. Absent: Vite, Vitest, Dexie, Zustand, Zod (only in an unrelated tool folder), React Router, Tailwind, Recharts, dnd-kit, date-fns, i18next, vite-plugin-pwa, Testing Library, `@playwright/test`.

Consequence: Milestone 1 cannot be built *and verified* here. Rather than write an unrunnable scaffold and call it done, this slice builds the part that is dependency-free and fully verifiable — the sleep engine — and leaves the UI scaffold for an environment where `npm install` works (a normal machine, or CI).

## 3. Target architecture

```
src/
  app/                 routes, providers, layout shells (side nav / bottom bar)
  components/          shared library: Button, Card, Sheet, Input, Select, TimePicker,
                       Chip, ProgressRing, EmptyState, Toast, Skeleton, chart wrappers
  data/
    db.ts              Dexie schema (versioned) + migrations
    repositories/      the ONLY place UI touches storage (tasks, sleep, habits, …)
    backup/            versioned JSON export/import (Zod-validated), CSV export
  features/
    sleep/             time.ts · stats.ts · program.ts   ← implemented
    planner/ habits/ goals/ study/ focus/ analytics/ assistant/ notifications/ settings/
  i18n/                ar.json (default) · en.json; digit-style helper
  styles/              tokens.css (CSS variables, light + dark)
  test/                shared test helpers
docs/                  PLAN · DECISIONS · METRICS · LIMITATIONS
e2e/                   Playwright journeys (mobile 390px + desktop 1280px, RTL)
```

Rules: features own their pure logic (no React, no Dexie) so it is unit-testable; UI talks to `data/repositories/*` only, so cloud sync + auth can be added later without touching components.

## 4. Data model (Dexie, v1)

| Table | Key fields |
|---|---|
| `profile` | name, onboardingDone, createdAt |
| `settings` | language, theme, digitStyle, weekStart, hourFormat, sleep targets, working hours, focus defaults, notification prefs, passcode hash |
| `categories` | id, name, color, builtin |
| `tasks` | id, title, notes, categoryId, priority, start, end, status, recurrence, reminderOffset, goalId?, milestoneId?, rescheduleCount |
| `taskExceptions` | taskId, occurrenceDate, override (for "this occurrence" edits) |
| `sleepLogs` | id, kind (`night`/`nap`), bedtime ISO, wake ISO, quality 1–5, energy 1–5, notes |
| `sleepPrograms` | id, settings snapshot, days, status (`active`/`paused`/`done`), createdAt |
| `programCheckIns` | programId, date, followed |
| `getUpEntries` | date, alarmTime, outOfBedTime |
| `habits` / `habitLogs` | schedule days, daily target, color/icon, auto-source; one log per habit per date |
| `goals` / `milestones` / `goalNotes` | status, deadline, ordered milestones |
| `subjects` / `lessons` / `exams` / `assignments` / `studyNotes` | per the Studies spec |
| `focusSessions` / `focusPresets` | start, planned/actual minutes, linked task/subject/goal, "what I completed" |

Instants are stored as ISO/UTC strings with the user's IANA timezone in `settings`. The sleep engine's `HH:MM` values are **local wall-clock** by design (bedtimes are habits, not instants).

## 5. Planned dependencies (to add at Milestone 1)

React 18, React Router, TypeScript (strict), Vite, Tailwind CSS (logical properties only), Zustand, Dexie, Zod, Recharts, dnd-kit, date-fns (+ `ar`), i18next, vite-plugin-pwa, Vitest + Testing Library, Playwright, ESLint, Prettier. When real Vitest is installed, delete `scripts/vitest-shim.ts` and the `vitest` alias in `tsconfig.json`; the tests are already written against Vitest's `describe`/`it`.

## 6. Next steps

1. In an environment with network: `npm install` the stack above, scaffold Vite + React + Tailwind, wire tokens/RTL/i18n/Dexie, ship Milestone 1 with the PWA shell and onboarding.
2. Then Milestone 3's UI on top of the existing engine (logging, program screen, check-in, get-up tracker, reminders).
3. Continue in milestone order; commit per milestone; each milestone is run, typed, linted and tested before the next.
