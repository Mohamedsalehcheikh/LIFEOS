import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  averageClock,
  consistencyScore,
  getUpDelayMinutes,
  getUpTrend,
  sleepDebtMinutes,
  sleepTargetNote,
  type GetUpEntry,
} from './stats';
import { addDays } from './time';

describe('consistencyScore', () => {
  it('needs at least 3 nights', () => {
    assert.equal(consistencyScore([]), null);
    assert.equal(
      consistencyScore([
        { bedtime: '00:00', wakeTime: '08:00' },
        { bedtime: '00:00', wakeTime: '08:00' },
      ]),
      null,
    );
  });

  it('is 100 for identical times', () => {
    const entries = Array.from({ length: 7 }, () => ({ bedtime: '01:15', wakeTime: '09:15' }));
    assert.equal(consistencyScore(entries), 100);
  });

  it('matches the documented formula for a known spread', () => {
    // bed ±30 min around 00:00 and wake ±30 min around 08:00 → both SD ≈ 24.5 min → 80
    const entries = [
      { bedtime: '23:30', wakeTime: '07:30' },
      { bedtime: '00:00', wakeTime: '08:00' },
      { bedtime: '00:30', wakeTime: '08:30' },
    ];
    assert.equal(consistencyScore(entries), 80);
  });

  it('does not penalise times that straddle midnight', () => {
    const straddling = [
      { bedtime: '23:50', wakeTime: '07:50' },
      { bedtime: '00:10', wakeTime: '08:10' },
      { bedtime: '23:55', wakeTime: '07:55' },
    ];
    const score = consistencyScore(straddling);
    assert.ok(score !== null && score >= 90, `score was ${score}`);
  });

  it('is 0 when times are spread around the whole clock', () => {
    const entries = ['00:00', '06:00', '12:00', '18:00'].map((t) => ({ bedtime: t, wakeTime: t }));
    assert.equal(consistencyScore(entries), 0);
  });

  it('gets lower as the spread grows', () => {
    const tight = [
      { bedtime: '00:00', wakeTime: '08:00' },
      { bedtime: '00:15', wakeTime: '08:15' },
      { bedtime: '23:50', wakeTime: '07:50' },
    ];
    const loose = [
      { bedtime: '22:00', wakeTime: '06:00' },
      { bedtime: '03:00', wakeTime: '11:00' },
      { bedtime: '00:30', wakeTime: '09:00' },
    ];
    assert.ok((consistencyScore(tight) as number) > (consistencyScore(loose) as number));
  });
});

describe('averages and debt', () => {
  it('averages clock times circularly', () => {
    assert.equal(averageClock(['23:30', '00:30']), '00:00');
    assert.equal(averageClock(['02:00', '04:00']), '03:00');
    assert.equal(averageClock([]), null);
  });

  it('sums only shortfalls for sleep debt', () => {
    assert.equal(sleepDebtMinutes([420, 480, 540], 480), 60);
    assert.equal(sleepDebtMinutes([480, 480], 480), 0);
    assert.equal(sleepDebtMinutes([], 480), 0);
  });

  it('shows a gentle note below 6 h and never otherwise', () => {
    assert.equal(typeof sleepTargetNote(359), 'string');
    assert.equal(sleepTargetNote(360), null);
    assert.equal(sleepTargetNote(480), null);
  });
});

describe('getting out of bed tracker', () => {
  function entries(startDate: string, delays: number[]): GetUpEntry[] {
    return delays.map((delay, i) => {
      const total = 7 * 60 + delay;
      const out = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      return { date: addDays(startDate, i), alarmTime: '07:00', outOfBedTime: out };
    });
  }

  it('computes delay, including across midnight', () => {
    assert.equal(getUpDelayMinutes({ date: '2026-12-19', alarmTime: '07:00', outOfBedTime: '07:25' }), 25);
    assert.equal(getUpDelayMinutes({ date: '2026-12-19', alarmTime: '23:50', outOfBedTime: '00:10' }), 20);
    assert.throws(() => getUpDelayMinutes({ date: '2026-12-19', alarmTime: '07:00', outOfBedTime: '20:00' }), RangeError);
  });

  it('reports improvement when the latest week is faster', () => {
    const trend = getUpTrend(entries('2026-12-01', [40, 40, 40, 40, 40, 40, 40, 20, 20, 20, 20, 20, 20, 20]));
    assert.equal(trend.direction, 'improving');
    assert.equal(trend.changeMinutes, -20);
    assert.equal(trend.recentAverage, 20);
    assert.equal(trend.previousAverage, 40);
  });

  it('reports worsening and steady', () => {
    assert.equal(getUpTrend(entries('2026-12-01', [10, 10, 10, 10, 10, 10, 10, 30, 30, 30, 30, 30, 30, 30])).direction, 'worsening');
    assert.equal(getUpTrend(entries('2026-12-01', [20, 20, 20, 20, 20, 20, 20, 21, 21, 21, 21, 21, 21, 21])).direction, 'steady');
  });

  it('says there is not enough data instead of guessing', () => {
    assert.equal(getUpTrend(entries('2026-12-01', [30, 25, 20, 15, 10])).direction, 'insufficient-data');
    assert.equal(getUpTrend([]).direction, 'insufficient-data');
  });
});
