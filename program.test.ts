import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import {
  adherenceStatus,
  generateProgram,
  holdProgram,
  lastFollowedBedtime,
  ProgramInputError,
  replanProgram,
  type ProgramInput,
  type SleepProgram,
} from './program';
import { addDays, clockSleepMinutes, formatClock, parseClock, weekdayOf } from './time';

const START = '2026-12-20'; // a Sunday

function base(overrides: Partial<ProgramInput> = {}): ProgramInput {
  return {
    startDate: START,
    currentBedtime: '03:00',
    currentWakeTime: '11:00',
    targetBedtime: '00:00',
    targetWakeTime: '08:00',
    ...overrides,
  };
}

/** Invariants that must hold for EVERY generated program. */
function assertInvariants(program: SleepProgram, label: string): void {
  const { settings, days } = program;
  assert.ok(days.length >= settings.minDays, `${label}: shorter than minDays`);

  let previousDate = addDays(settings.startDate, -1);
  let cumulative = 0;
  for (const day of days) {
    // duration constant and never below the user's value
    assert.equal(clockSleepMinutes(day.bedtime, day.wakeTime), program.durationMinutes, `${label}: day ${day.day} duration`);
    // cap respected
    assert.ok(Math.abs(day.shiftFromPreviousMinutes) <= settings.maxDailyShiftMinutes, `${label}: day ${day.day} shift ${day.shiftFromPreviousMinutes}`);
    // consecutive dates
    assert.equal(day.date, addDays(previousDate, 1), `${label}: day ${day.day} date`);
    previousDate = day.date;
    // all in one direction
    if (program.direction === 'earlier') assert.ok(day.shiftFromPreviousMinutes <= 0, `${label}: moved the wrong way`);
    if (program.direction === 'later') assert.ok(day.shiftFromPreviousMinutes >= 0, `${label}: moved the wrong way`);
    cumulative += Math.abs(day.shiftFromPreviousMinutes);
    // 1–2 tips
    assert.ok(day.tips.length >= 1 && day.tips.length <= 2, `${label}: tips count`);
    assert.ok(day.tips.every((t) => t.trim().length > 0), `${label}: empty tip`);
  }
  const last = days[days.length - 1];
  assert.ok(last !== undefined);
  assert.equal(last.bedtime, settings.targetBedtime, `${label}: does not land on target bedtime`);
  assert.equal(last.wakeTime, settings.targetWakeTime, `${label}: does not land on target wake time`);
  assert.equal(cumulative, program.totalShiftMinutes, `${label}: steps do not add up to the total shift`);
}

describe('generateProgram — the standard case', () => {
  const program = generateProgram(base());

  it('moves 03:00 → 00:00 over 14 days, earlier, with constant 8 h sleep', () => {
    assert.equal(program.direction, 'earlier');
    assert.equal(program.totalShiftMinutes, 180);
    assert.equal(program.days.length, 14);
    assert.equal(program.durationMinutes, 480);
    assertInvariants(program, 'standard');
  });

  it('starts from the start date and ends on target', () => {
    assert.equal(program.days[0]?.date, START);
    assert.equal(program.days[13]?.date, addDays(START, 13));
    assert.equal(program.days[13]?.bedtime, '00:00');
    assert.equal(program.days[13]?.wakeTime, '08:00');
  });

  it('bedtimes never move later and day 1 is already earlier than 03:00', () => {
    let previous = parseClock('03:00');
    for (const day of program.days) {
      const bed = parseClock(day.bedtime);
      assert.ok(bed <= previous, `day ${day.day} bedtime ${day.bedtime} is later than the previous day`);
      previous = bed;
    }
    assert.ok(parseClock(program.days[0]!.bedtime) < parseClock('03:00'));
  });

  it('derives wind-down, screen-off and caffeine times from bedtime', () => {
    const last = program.days[13]!;
    assert.equal(last.windDownStart, '23:00');
    assert.equal(last.screenOff, '23:15');
    assert.equal(last.caffeineCutoff, '16:00');
  });

  it('is deterministic', () => {
    assert.deepEqual(generateProgram(base()), program);
  });

  it('always carries the see-a-doctor note and no warnings for a healthy 8 h target', () => {
    assert.ok(program.doctorNote.length > 0);
    assert.deepEqual(program.warnings, []);
  });
});

describe('generateProgram — cap and extension', () => {
  it('extends beyond 14 days instead of exceeding the daily cap', () => {
    const program = generateProgram(base({ currentBedtime: '06:00', currentWakeTime: '14:00', targetBedtime: '21:00', targetWakeTime: '05:00' }));
    assert.equal(program.direction, 'earlier');
    assert.equal(program.totalShiftMinutes, 540);
    assert.ok(program.days.length > 14, `length was ${program.days.length}`);
    assert.ok(program.warnings.some((w) => w.code === 'PROGRAM_EXTENDED'));
    assertInvariants(program, 'extended');
  });

  it('honours a smaller user-chosen cap', () => {
    const program = generateProgram(base({ maxDailyShiftMinutes: 15 }));
    assert.ok(program.days.every((d) => Math.abs(d.shiftFromPreviousMinutes) <= 15));
    assertInvariants(program, 'cap15');
  });

  it('keeps the 12-hour tie moving earlier and still obeys the cap', () => {
    const program = generateProgram(base({ currentBedtime: '03:00', targetBedtime: '15:00', targetWakeTime: '23:00' }));
    assert.equal(program.direction, 'earlier');
    assert.equal(program.totalShiftMinutes, 720);
    assert.ok(program.days.length >= 24);
    assertInvariants(program, 'tie');
  });
});

describe('generateProgram — property sweep over many inputs', () => {
  it('holds every invariant for hundreds of current/target/duration/cap combinations', () => {
    let count = 0;
    const durations = [360, 480, 540];
    const caps = [5, 15, 30, 45];
    // Deterministic pseudo-random minutes (LCG) so odd, non-grid times like 02:43 are covered.
    let seed = 20261219;
    const next = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed;
    };
    for (let i = 0; i < 300; i++) {
      const current = formatClock(next() % 1440);
      const target = formatClock(next() % 1440);
      const duration = durations[next() % durations.length] as number;
      const cap = caps[next() % caps.length] as number;
      const program = generateProgram({
        startDate: START,
        currentBedtime: current,
        targetBedtime: target,
        targetWakeTime: formatClock(parseClock(target) + duration),
        durationMinutes: duration,
        maxDailyShiftMinutes: cap,
      });
      assertInvariants(program, `${current}→${target} d=${duration} cap=${cap}`);
      count += 1;
    }
    // Plus an exhaustive hour-by-hour grid.
    for (let c = 0; c < 24; c++) {
      for (let t = 0; t < 24; t++) {
        const target = formatClock(t * 60);
        const program = generateProgram({
          startDate: START,
          currentBedtime: formatClock(c * 60),
          targetBedtime: target,
          targetWakeTime: formatClock(t * 60 + 480),
        });
        assertInvariants(program, `grid ${c}→${t}`);
        count += 1;
      }
    }
    assert.equal(count, 300 + 576);
  });
});

describe('generateProgram — other directions and edge cases', () => {
  it('does nothing when already on target, but still returns a stabilising 14-day plan', () => {
    const program = generateProgram(base({ currentBedtime: '00:00', currentWakeTime: '08:00' }));
    assert.equal(program.direction, 'none');
    assert.equal(program.totalShiftMinutes, 0);
    assert.equal(program.days.length, 14);
    assert.ok(program.days.every((d) => d.kind === 'maintain' && d.bedtime === '00:00'));
    assertInvariants(program, 'none');
  });

  it('can move later (with the duration still preserved) and says so', () => {
    const program = generateProgram(base({ currentBedtime: '22:00', targetBedtime: '23:30', targetWakeTime: '07:30' }));
    assert.equal(program.direction, 'later');
    assert.equal(program.totalShiftMinutes, 90);
    assert.ok(program.warnings.some((w) => w.code === 'SHIFT_DIRECTION_LATER'));
    assertInvariants(program, 'later');
  });

  it('adds a gentle note for a short target but never raises or lowers the duration itself', () => {
    const program = generateProgram(base({ targetBedtime: '00:00', targetWakeTime: '05:30' }));
    assert.equal(program.durationMinutes, 330);
    assert.ok(program.warnings.some((w) => w.code === 'SHORT_SLEEP_TARGET'));
    assertInvariants(program, 'short');
  });

  it('puts the weekend tip on Friday and Saturday only', () => {
    const program = generateProgram(base());
    for (const day of program.days) {
      const isWeekend = [5, 6].includes(weekdayOf(day.date));
      assert.equal(day.tips.some((t) => t.includes('عطلة نهاية الأسبوع')), isWeekend, `day ${day.day} ${day.date}`);
    }
  });
});

describe('generateProgram — input validation', () => {
  function code(input: ProgramInput): string {
    try {
      generateProgram(input);
    } catch (error) {
      assert.ok(error instanceof ProgramInputError, 'expected ProgramInputError');
      return error.code;
    }
    return 'NO_ERROR';
  }

  it('rejects bad times and dates', () => {
    assert.equal(code(base({ targetBedtime: '25:00' })), 'INVALID_TIME');
    assert.equal(code(base({ currentBedtime: '3am' })), 'INVALID_TIME');
    assert.equal(code(base({ startDate: '2026-13-01' })), 'INVALID_DATE');
  });

  it('rejects a duration that does not match the target window', () => {
    assert.equal(code(base({ durationMinutes: 420 })), 'TARGET_WINDOW_MISMATCH');
  });

  it('rejects absurd durations instead of planning sleep deprivation', () => {
    assert.equal(code(base({ targetBedtime: '00:00', targetWakeTime: '03:00' })), 'DURATION_OUT_OF_RANGE');
    assert.equal(code(base({ targetBedtime: '00:00', targetWakeTime: '00:00' })), 'DURATION_OUT_OF_RANGE');
  });

  it('rejects an invalid shift cap or program length', () => {
    assert.equal(code(base({ maxDailyShiftMinutes: 7 })), 'INVALID_OPTION');
    assert.equal(code(base({ maxDailyShiftMinutes: 50 })), 'INVALID_OPTION');
    assert.equal(code(base({ maxDailyShiftMinutes: 0 })), 'INVALID_OPTION');
    assert.equal(code(base({ minDays: 3 })), 'INVALID_OPTION');
  });
});

describe('adherence — hold or re-plan after two missed days', () => {
  const program = generateProgram(base());

  it('is on track before the program starts and on day 1', () => {
    assert.deepEqual(adherenceStatus(program, [], '2026-12-19'), { consecutiveMissed: 0, state: 'on-track', options: [] });
    assert.deepEqual(adherenceStatus(program, [], START), { consecutiveMissed: 0, state: 'on-track', options: [] });
  });

  it('is slipping after one missed day', () => {
    const status = adherenceStatus(program, [{ date: '2026-12-20', followed: true }, { date: '2026-12-21', followed: false }], '2026-12-22');
    assert.equal(status.consecutiveMissed, 1);
    assert.equal(status.state, 'slipping');
    assert.deepEqual(status.options, []);
  });

  it('offers hold or re-plan — not catch-up — after two missed days, counting no check-in as missed', () => {
    const status = adherenceStatus(program, [], '2026-12-22');
    assert.equal(status.consecutiveMissed, 2);
    assert.equal(status.state, 'decision-needed');
    assert.deepEqual(status.options, ['hold', 'replan']);
  });

  it('resets once a day is followed', () => {
    const status = adherenceStatus(
      program,
      [
        { date: '2026-12-20', followed: true },
        { date: '2026-12-21', followed: false },
        { date: '2026-12-22', followed: false },
        { date: '2026-12-23', followed: true },
      ],
      '2026-12-24',
    );
    assert.equal(status.state, 'on-track');
    assert.equal(status.consecutiveMissed, 0);
  });
});

describe('hold and re-plan', () => {
  const program = generateProgram(base());

  it('holding repeats a bedtime, pushes later days out, and keeps every invariant', () => {
    const held = holdProgram(program, 3, 2);
    assert.equal(held.days.length, program.days.length + 2);
    assert.equal(held.days[3]?.kind, 'hold');
    assert.equal(held.days[4]?.kind, 'hold');
    assert.equal(held.days[3]?.bedtime, program.days[2]?.bedtime);
    assert.equal(held.days[4]?.bedtime, program.days[2]?.bedtime);
    assert.equal(held.days[5]?.bedtime, program.days[3]?.bedtime);
    assert.equal(held.days[held.days.length - 1]?.date, addDays(START, held.days.length - 1));
    assertInvariants(held, 'hold');
  });

  it('can hold at the very start, using the current bedtime', () => {
    const held = holdProgram(program, 0, 1);
    assert.equal(held.days[0]?.kind, 'hold');
    assert.equal(held.days[0]?.bedtime, '03:00');
    assertInvariants(held, 'hold-at-start');
  });

  it('rejects invalid holds', () => {
    assert.throws(() => holdProgram(program, program.days.length, 1), ProgramInputError);
    assert.throws(() => holdProgram(program, -1, 1), ProgramInputError);
    assert.throws(() => holdProgram(program, 2, 0), ProgramInputError);
    assert.throws(() => holdProgram(program, 2, 15), ProgramInputError);
  });

  it('finds the last bedtime that was actually followed', () => {
    assert.equal(lastFollowedBedtime(program, []), '03:00');
    assert.equal(lastFollowedBedtime(program, [{ date: '2026-12-22', followed: true }]), program.days[2]?.bedtime);
    assert.equal(lastFollowedBedtime(program, [{ date: '2026-12-22', followed: false }]), '03:00');
  });

  it('re-plans from where the person really is, keeping targets, duration and options', () => {
    const replanned = replanProgram(program, { startDate: '2026-12-25', currentBedtime: '01:30' });
    assert.equal(replanned.settings.startDate, '2026-12-25');
    assert.equal(replanned.settings.currentBedtime, '01:30');
    assert.equal(replanned.totalShiftMinutes, 90);
    assert.equal(replanned.durationMinutes, program.durationMinutes);
    assert.equal(replanned.settings.maxDailyShiftMinutes, program.settings.maxDailyShiftMinutes);
    assertInvariants(replanned, 'replan');
  });
});
