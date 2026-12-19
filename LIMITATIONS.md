# Limitations

Three kinds, kept separate on purpose.

## A. Working and verified today

- Sleep duration across midnight (clock and timestamp forms).
- Circular mean / spread of times of day; consistency score; sleep debt; short-sleep note.
- 14-day sleep program: gradual shift, constant duration, daily cap with automatic extension, tips, wind-down / screen-off / caffeine times, shorter-way direction.
- Adherence status (hold / re-plan after two missed days), hold, re-plan.
- "Getting out of bed" delay and trend.

Verified by `tsc --noEmit` (strict) and 55 unit tests; a mutation check showed the tests fail when the core rules are broken. These are **pure functions only** — nothing is wired to storage or a screen.

## B. Not built yet (not working — do not assume)

Everything user-visible: app shell, routing, theming, RTL layout, onboarding, Dexie storage and migrations, planner/calendar, habits, focus, studies, goals, dashboard, analytics, assistant, notifications, settings, backup/import, passcode, PWA, Playwright journeys. Also not yet implemented: the habits streak rules, progress-ring formula and goal progress rules (drafted in `METRICS.md` only).

Cause: package installs were disabled in the environment that produced this slice (see `PLAN.md` §2). Lint (ESLint/Prettier), the production build and E2E have **not** been run because nothing for them exists yet.

## C. Platform limits the finished product will have (by design, to be shown honestly in the UI)

- **No cloud sync, no accounts** in v1 — data lives in the browser's IndexedDB on one device. Clearing site data or losing the device loses it unless the user exports a backup. `navigator.storage.persist()` reduces, but does not remove, the risk of eviction.
- **Notifications:** browsers cannot guarantee scheduled notifications when the app is fully closed (no push server). Plan: in-app reminders always; system notifications while the app/PWA is running or backgrounded where supported; Notification Triggers / Periodic Sync only with feature detection; `.ics` export so the phone's calendar can alert reliably.
- **Passcode lock** (planned): protects against casual access only, not an attacker with device access.
- **Assistant** (planned): a deterministic rule-based planner labelled "smart suggestions", not an AI model.
- **Sleep program:** a scheduling aid, not medical advice. It never plans less sleep than the user chose; persistent sleep problems warrant seeing a doctor.
