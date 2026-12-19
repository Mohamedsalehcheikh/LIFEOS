import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  addDays,
  circularMeanMinutes,
  circularStdDevMinutes,
  clockSleepMinutes,
  formatClock,
  forwardMinutes,
  parseClock,
  shiftClock,
  sleepDurationMinutes,
  weekdayOf,
  wrapMinutes,
} from './time';

function near(actual: number | null, expected: number, tolerance: number): void {
  assert.ok(actual !== null && Math.abs(actual - expected) <= tolerance, `expected ${actual} ≈ ${expected} (±${tolerance})`);
}

describe('clock parsing and formatting', () => {
  it('round-trips valid times', () => {
    for (const t of ['00:00', '03:30', '11:00', '23:59']) {
      assert.equal(formatClock(parseClock(t)), t);
    }
  });

  it('rejects malformed times', () => {
    for (const bad of ['24:00', '7:00', '12:60', 'abc', '', '12-30']) {
      assert.throws(() => parseClock(bad), RangeError, bad);
    }
  });

  it('wraps around midnight in both directions', () => {
    assert.equal(wrapMinutes(-60), 1380);
    assert.equal(wrapMinutes(1500), 60);
    assert.equal(formatClock(-60), '23:00');
    assert.equal(formatClock(1500), '01:00');
    assert.equal(shiftClock('00:10', -30), '23:40');
    assert.equal(shiftClock('23:50', 30), '00:20');
  });
});

describe('sleep duration across midnight', () => {
  it('computes clock durations that cross midnight', () => {
    assert.equal(clockSleepMinutes('23:30', '07:00'), 450);
    assert.equal(clockSleepMinutes('02:00', '10:00'), 480);
    assert.equal(clockSleepMinutes('00:00', '08:00'), 480);
    assert.equal(clockSleepMinutes('04:00', '12:00'), 480);
    assert.equal(forwardMinutes('22:00', '06:30'), 510);
  });

  it('treats identical clock times as zero rather than 24 hours', () => {
    assert.equal(clockSleepMinutes('07:00', '07:00'), 0);
  });

  it('computes timestamp durations, including across midnight and DST-free UTC', () => {
    assert.equal(sleepDurationMinutes('2026-12-19T23:30:00Z', '2026-12-20T07:00:00Z'), 450);
    assert.equal(sleepDurationMinutes('2026-12-20T03:00:00+01:00', '2026-12-20T11:00:00+01:00'), 480);
  });

  it('rejects impossible logs', () => {
    assert.throws(() => sleepDurationMinutes('2026-12-20T07:00:00Z', '2026-12-20T06:00:00Z'), RangeError);
    assert.throws(() => sleepDurationMinutes('2026-12-20T07:00:00Z', '2026-12-20T07:00:00Z'), RangeError);
    assert.throws(() => sleepDurationMinutes('2026-12-18T00:00:00Z', '2026-12-20T00:00:00Z'), RangeError);
    assert.throws(() => sleepDurationMinutes('nope', '2026-12-20T00:00:00Z'), RangeError);
  });
});

describe('circular statistics', () => {
  it('averages around midnight correctly (a plain mean would give 12:00)', () => {
    const mean = circularMeanMinutes([parseClock('23:30'), parseClock('00:30')]);
    assert.ok(mean !== null);
    // 00:00 is 0 or 1440 depending on wrap; measure circular distance to midnight.
    const distance = Math.min(mean, 1440 - mean);
    assert.ok(distance < 0.001, `distance to midnight was ${distance}`);
  });

  it('has no mean for perfectly opposed times', () => {
    assert.equal(circularMeanMinutes([0, 720]), null);
  });

  it('is zero for identical times and ~30 for ±30 minutes around midnight', () => {
    assert.equal(circularStdDevMinutes([180, 180, 180]), 0);
    near(circularStdDevMinutes([parseClock('23:30'), parseClock('00:30')]), 30, 0.5);
  });

  it('is infinite when times are spread evenly around the clock', () => {
    assert.equal(circularStdDevMinutes([0, 360, 720, 1080]), Number.POSITIVE_INFINITY);
  });

  it('returns null for no data', () => {
    assert.equal(circularMeanMinutes([]), null);
    assert.equal(circularStdDevMinutes([]), null);
  });
});

describe('date helpers', () => {
  it('adds days across month, year and leap boundaries', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2027-02-28', 1), '2027-03-01');
    assert.equal(addDays('2026-12-19', -19), '2026-11-30');
  });

  it('knows the weekday', () => {
    assert.equal(weekdayOf('2026-12-19'), 6); // Saturday
    assert.equal(weekdayOf('2026-12-25'), 5); // Friday
    assert.equal(weekdayOf('2026-12-20'), 0); // Sunday
  });

  it('rejects impossible dates', () => {
    assert.throws(() => addDays('2026-02-30', 1), RangeError);
    assert.throws(() => addDays('2026-13-01', 1), RangeError);
    assert.throws(() => weekdayOf('19/12/2026'), RangeError);
  });
});
