// Offline stand-in for Vitest's `describe` / `it` / `test`.
//
// Why this exists: the build environment that produced this slice had package
// installs disabled, so Vitest could not be installed. Tests are written against
// the Vitest API surface (describe/it from 'vitest' + node:assert/strict for
// assertions), so they run unchanged under real Vitest later.
//
// When real Vitest is installed (Milestone 1), delete this file and the
// `paths` alias for "vitest" in tsconfig.json.
export { describe, it, test } from 'node:test';
