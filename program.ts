/**
 * 14-day sleep improvement program (pure, deterministic, dependency-free).
 *
 * Guarantees (all covered by tests):
 *  - Bedtime and wake time move together, so sleep DURATION is identical every day
 *    (wake = bedtime + duration). The duration is never reduced.
 *  - The day-to-day shift never exceeds `maxDailyShiftMinutes`; when the total
 *    shift is large the program is EXTENDED beyond 14 days rather than exceeding it.
 *  - The last day lands exactly on the target bedtime.
 *  - Missing two days produces a "decision needed" state (hold or re-plan) — never
 *    a catch-up that adds pressure.
 */
import { sleepTargetNote } from './stats';
import {
  addDays,
  assertIsoDate,
  forwardMinutes,
  formatClock,
  isClock,
  MINUTES_PER_DAY,
  parseClock,
  shiftClock,
  weekdayOf,
  wrapMinutes,
} from './time';

export const SLEEP_DOCTOR_NOTE =
  'إذا استمرّت مشكلات نومك رغم الالتزام بالبرنامج، فالأفضل استشارة طبيب.';

export const PROGRAM_DEFAULTS = {
  currentBedtime: '03:00',
  currentWakeTime: '11:00',
  minDays: 14,
  maxDailyShiftMinutes: 30,
  windDownMinutes: 60,
  screenOffMinutes: 45,
  caffeineCutoffMinutesBeforeBed: 480,
  /** Algeria's weekend: Friday (5) and Saturday (6). 0 = Sunday. */
  weekendDays: [5, 6] as readonly number[],
} as const;

/** Allowed range for the per-day shift cap (multiples of 5 only). */
export const SHIFT_CAP_LIMITS = { min: 5, max: 45, step: 5 } as const;
/** Allowed range for the sleep duration the program preserves. */
export const DURATION_LIMITS = { min: 240, max: 720 } as const;
export const PROGRAM_LENGTH_LIMITS = { min: 7, max: 60 } as const;
/** Bedtimes are planned on a 5-minute grid so the schedule reads naturally. */
const GRID_MINUTES = 5;

export type ProgramErrorCode =
  | 'INVALID_TIME'
  | 'INVALID_DATE'
  | 'INVALID_OPTION'
  | 'DURATION_OUT_OF_RANGE'
  | 'TARGET_WINDOW_MISMATCH'
  | 'INVALID_HOLD';

export class ProgramInputError extends Error {
  readonly code: ProgramErrorCode;
  constructor(code: ProgramErrorCode, message: string) {
    super(message);
    this.name = 'ProgramInputError';
    this.code = code;
  }
}

export interface ProgramInput {
  /** Date of day 1, YYYY-MM-DD. */
  startDate: string;
  /** Typical bedtime today. Default "03:00". */
  currentBedtime?: string;
  /** Typical wake time today. Default "11:00". Informational: the plan wakes you at bedtime + duration. */
  currentWakeTime?: string;
  targetBedtime: string;
  targetWakeTime: string;
  /**
   * Sleep duration to preserve, in minutes. Defaults to the length of the target
   * window. If given it must equal that window exactly.
   */
  durationMinutes?: number;
  /** Max shift between consecutive days (multiple of 5, 5–45). Default 30. */
  maxDailyShiftMinutes?: number;
  /** Minimum program length in days (7–60). Default 14. */
  minDays?: number;
  windDownMinutes?: number;
  screenOffMinutes?: number;
  /** Weekday numbers (0 = Sun … 6 = Sat) treated as weekend for tips. Default [5, 6]. */
  weekendDays?: readonly number[];
}

export interface ProgramSettings {
  startDate: string;
  currentBedtime: string;
  currentWakeTime: string;
  targetBedtime: string;
  targetWakeTime: string;
  durationMinutes: number;
  maxDailyShiftMinutes: number;
  minDays: number;
  windDownMinutes: number;
  screenOffMinutes: number;
  weekendDays: readonly number[];
}

export type ProgramDayKind = 'shift' | 'maintain' | 'hold';

export interface ProgramDay {
  /** 1-based position in the program. */
  day: number;
  /** YYYY-MM-DD */
  date: string;
  kind: ProgramDayKind;
  bedtime: string;
  wakeTime: string;
  windDownStart: string;
  screenOff: string;
  caffeineCutoff: string;
  /** Signed shift versus the previous day (negative = earlier). Day 1 compares with the current bedtime. */
  shiftFromPreviousMinutes: number;
  /** One or two short Arabic tips. */
  tips: string[];
}

export type ProgramWarningCode = 'SHORT_SLEEP_TARGET' | 'PROGRAM_EXTENDED' | 'SHIFT_DIRECTION_LATER';

export interface ProgramWarning {
  code: ProgramWarningCode;
  /** Arabic message ready to show. */
  message: string;
}

export interface SleepProgram {
  settings: ProgramSettings;
  direction: 'earlier' | 'later' | 'none';
  /** Absolute total shift from current to target bedtime, in minutes. */
  totalShiftMinutes: number;
  durationMinutes: number;
  days: ProgramDay[];
  warnings: ProgramWarning[];
  doctorNote: string;
}

// ---------------------------------------------------------------- validation

function requireClock(label: string, value: string | undefined): string {
  if (value === undefined || !isClock(value)) {
    throw new ProgramInputError('INVALID_TIME', `${label} must be a 24-hour HH:MM time, got "${String(value)}"`);
  }
  return value;
}

function requireDate(label: string, value: string): string {
  try {
    assertIsoDate(value);
  } catch {
    throw new ProgramInputError('INVALID_DATE', `${label} must be a valid YYYY-MM-DD date, got "${value}"`);
  }
  return value;
}

function requireInt(label: string, value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ProgramInputError('INVALID_OPTION', `${label} must be an integer between ${min} and ${max}, got ${value}`);
  }
  return value;
}

export function resolveSettings(input: ProgramInput): ProgramSettings {
  const startDate = requireDate('startDate', input.startDate);
  const currentBedtime = requireClock('currentBedtime', input.currentBedtime ?? PROGRAM_DEFAULTS.currentBedtime);
  const currentWakeTime = requireClock('currentWakeTime', input.currentWakeTime ?? PROGRAM_DEFAULTS.currentWakeTime);
  const targetBedtime = requireClock('targetBedtime', input.targetBedtime);
  const targetWakeTime = requireClock('targetWakeTime', input.targetWakeTime);

  const window = forwardMinutes(targetBedtime, targetWakeTime);
  const durationMinutes = input.durationMinutes ?? window;
  if (!Number.isInteger(durationMinutes) || durationMinutes < DURATION_LIMITS.min || durationMinutes > DURATION_LIMITS.max) {
    throw new ProgramInputError(
      'DURATION_OUT_OF_RANGE',
      `Sleep duration must be between ${DURATION_LIMITS.min} and ${DURATION_LIMITS.max} minutes, got ${durationMinutes}`,
    );
  }
  if (durationMinutes !== window) {
    throw new ProgramInputError(
      'TARGET_WINDOW_MISMATCH',
      `Target bedtime ${targetBedtime} to wake time ${targetWakeTime} is ${window} min, but the duration to preserve is ${durationMinutes} min`,
    );
  }

  const maxDailyShiftMinutes = input.maxDailyShiftMinutes ?? PROGRAM_DEFAULTS.maxDailyShiftMinutes;
  requireInt('maxDailyShiftMinutes', maxDailyShiftMinutes, SHIFT_CAP_LIMITS.min, SHIFT_CAP_LIMITS.max);
  if (maxDailyShiftMinutes % SHIFT_CAP_LIMITS.step !== 0) {
    throw new ProgramInputError('INVALID_OPTION', `maxDailyShiftMinutes must be a multiple of ${SHIFT_CAP_LIMITS.step}`);
  }
  const minDays = requireInt('minDays', input.minDays ?? PROGRAM_DEFAULTS.minDays, PROGRAM_LENGTH_LIMITS.min, PROGRAM_LENGTH_LIMITS.max);
  const windDownMinutes = requireInt('windDownMinutes', input.windDownMinutes ?? PROGRAM_DEFAULTS.windDownMinutes, 0, 240);
  const screenOffMinutes = requireInt('screenOffMinutes', input.screenOffMinutes ?? PROGRAM_DEFAULTS.screenOffMinutes, 0, 240);
  const weekendDays = input.weekendDays ?? PROGRAM_DEFAULTS.weekendDays;
  for (const w of weekendDays) requireInt('weekendDays entry', w, 0, 6);

  return {
    startDate,
    currentBedtime,
    currentWakeTime,
    targetBedtime,
    targetWakeTime,
    durationMinutes,
    maxDailyShiftMinutes,
    minDays,
    windDownMinutes,
    screenOffMinutes,
    weekendDays,
  };
}

// ----------------------------------------------------------------- scheduling

/**
 * Cumulative shift (minutes, absolute) reached at the end of each day. Interior
 * days snap to the 5-minute grid; the last day is exactly `total`. Monotone.
 */
function cumulativeSchedule(total: number, days: number): number[] {
  const out: number[] = [];
  for (let d = 1; d <= days; d++) {
    if (d === days) {
      out.push(total);
    } else {
      const snapped = Math.round((total * d) / days / GRID_MINUTES) * GRID_MINUTES;
      out.push(Math.min(total, snapped));
    }
  }
  return out;
}

function largestStep(cumulative: readonly number[]): number {
  let previous = 0;
  let largest = 0;
  for (const value of cumulative) {
    largest = Math.max(largest, value - previous);
    previous = value;
  }
  return largest;
}

/** Smallest length ≥ minDays whose largest single-day shift is within the cap. */
function chooseLength(total: number, minDays: number, cap: number): { days: number; cumulative: number[] } {
  let days = Math.max(minDays, Math.ceil(total / cap));
  for (;;) {
    const cumulative = cumulativeSchedule(total, days);
    if (largestStep(cumulative) <= cap) return { days, cumulative };
    days += 1;
  }
}

// ----------------------------------------------------------------------- tips

const MORNING_TIPS: readonly string[] = [
  'ضع المنبّه بعيدًا عن السرير حتى تضطر إلى الوقوف لإيقافه.',
  'بعد الاستيقاظ مباشرة افتح الستائر أو اخرج إلى ضوء النهار لدقائق قليلة.',
  'اشرب كوب ماء فور نهوضك لتوقظ جسمك بلطف.',
  'عُدّ تنازليًا 5-4-3-2-1 ثم انهض فورًا دون مفاوضة نفسك.',
];

const WEEKEND_TIP = 'حافظ على موعد استيقاظك نفسه في عطلة نهاية الأسبوع (بفارق لا يتجاوز 30 دقيقة).';

function eveningTip(index: number, day: { caffeineCutoff: string; screenOff: string }): string {
  switch (index % 3) {
    case 0:
      return `آخر موعد للكافيين اليوم هو ${day.caffeineCutoff}.`;
    case 1:
      return `أطفئ الشاشات عند ${day.screenOff} وخفّف الإضاءة في المنزل.`;
    default:
      return 'جهّز ملابس الغد وأغراضك قبل النوم لتسهّل النهوض صباحًا.';
  }
}

// ------------------------------------------------------------------ day build

interface PlannedDay {
  bedMinutes: number;
  kind: ProgramDayKind;
  shiftFromPrevious: number;
}

function buildDay(settings: ProgramSettings, index: number, planned: PlannedDay): ProgramDay {
  const date = addDays(settings.startDate, index);
  const bedtime = formatClock(planned.bedMinutes);
  const wakeTime = formatClock(planned.bedMinutes + settings.durationMinutes);
  const windDownStart = formatClock(planned.bedMinutes - settings.windDownMinutes);
  const screenOff = formatClock(planned.bedMinutes - settings.screenOffMinutes);
  const caffeineCutoff = formatClock(planned.bedMinutes - PROGRAM_DEFAULTS.caffeineCutoffMinutesBeforeBed);
  const isWeekend = settings.weekendDays.includes(weekdayOf(date));
  const tips = [
    MORNING_TIPS[index % MORNING_TIPS.length] as string,
    isWeekend ? WEEKEND_TIP : eveningTip(index, { caffeineCutoff, screenOff }),
  ];
  return {
    day: index + 1,
    date,
    kind: planned.kind,
    bedtime,
    wakeTime,
    windDownStart,
    screenOff,
    caffeineCutoff,
    shiftFromPreviousMinutes: planned.shiftFromPrevious,
    tips,
  };
}

function buildWarnings(settings: ProgramSettings, direction: SleepProgram['direction'], length: number): ProgramWarning[] {
  const warnings: ProgramWarning[] = [];
  const shortNote = sleepTargetNote(settings.durationMinutes);
  if (shortNote !== null) warnings.push({ code: 'SHORT_SLEEP_TARGET', message: shortNote });
  if (length > settings.minDays) {
    warnings.push({
      code: 'PROGRAM_EXTENDED',
      message: `التحوّل المطلوب كبير، لذلك امتدّ البرنامج إلى ${length} يومًا حتى لا تتجاوز الإزاحة اليومية ${settings.maxDailyShiftMinutes} دقيقة.`,
    });
  }
  if (direction === 'later') {
    warnings.push({
      code: 'SHIFT_DIRECTION_LATER',
      message: 'موعد النوم المستهدف يأتي بعد موعدك الحالي، لذا سيتحرّك البرنامج تدريجيًا نحو وقت متأخر مع ثبات مدة النوم.',
    });
  }
  return warnings;
}

// ------------------------------------------------------------------- generate

/** Build the program. Throws `ProgramInputError` for invalid input. */
export function generateProgram(input: ProgramInput): SleepProgram {
  const settings = resolveSettings(input);

  // Minimal circular move from current to target bedtime. A tie (exactly 12 h) goes "earlier".
  const later = wrapMinutes(parseClock(settings.targetBedtime) - parseClock(settings.currentBedtime));
  let direction: SleepProgram['direction'];
  let total: number;
  if (later === 0) {
    direction = 'none';
    total = 0;
  } else if (later < MINUTES_PER_DAY / 2) {
    direction = 'later';
    total = later;
  } else {
    direction = 'earlier';
    total = MINUTES_PER_DAY - later;
  }
  const sign = direction === 'later' ? 1 : -1;

  const { cumulative } = chooseLength(total, settings.minDays, settings.maxDailyShiftMinutes);
  const startBed = parseClock(settings.currentBedtime);
  let previous = 0;
  const days = cumulative.map((reached, index) => {
    const step = reached - previous;
    previous = reached;
    return buildDay(settings, index, {
      bedMinutes: startBed + sign * reached,
      kind: step === 0 ? 'maintain' : 'shift',
      shiftFromPrevious: sign * step,
    });
  });

  return {
    settings,
    direction,
    totalShiftMinutes: total,
    durationMinutes: settings.durationMinutes,
    days,
    warnings: buildWarnings(settings, direction, days.length),
    doctorNote: SLEEP_DOCTOR_NOTE,
  };
}

// ------------------------------------------------------------------ adherence

export interface CheckIn {
  /** YYYY-MM-DD */
  date: string;
  /** Did the person keep to that day's plan? */
  followed: boolean;
}

export type AdherenceState = 'on-track' | 'slipping' | 'decision-needed';

export interface AdherenceStatus {
  /** Consecutive plan days before today that were not followed (or never checked in). */
  consecutiveMissed: number;
  state: AdherenceState;
  /** Offered only when a decision is needed. */
  options: ('hold' | 'replan')[];
}

/** Two missed days in a row is the point where we stop pushing and offer hold / re-plan. */
export const MISSED_DAYS_BEFORE_DECISION = 2;

/**
 * Look at plan days strictly BEFORE `today` (today's check-in may still come) and
 * count the unbroken run of missed days ending yesterday. A day with no check-in
 * counts as missed.
 */
export function adherenceStatus(program: SleepProgram, checkIns: readonly CheckIn[], today: string): AdherenceStatus {
  assertIsoDate(today);
  const followedByDate = new Map(checkIns.map((c) => [c.date, c.followed] as const));
  const past = program.days.filter((d) => d.date < today);
  let missed = 0;
  for (let i = past.length - 1; i >= 0; i--) {
    const day = past[i] as ProgramDay;
    if (followedByDate.get(day.date) === true) break;
    missed += 1;
  }
  if (missed >= MISSED_DAYS_BEFORE_DECISION) {
    return { consecutiveMissed: missed, state: 'decision-needed', options: ['hold', 'replan'] };
  }
  return { consecutiveMissed: missed, state: missed === 1 ? 'slipping' : 'on-track', options: [] };
}

/**
 * HOLD: repeat the bedtime of day `afterDay` for `holdDays` more days (0 = hold at
 * the current baseline), then continue the original steps. Later days move out by
 * `holdDays`; nothing is squeezed, so the daily cap still holds.
 */
export function holdProgram(program: SleepProgram, afterDay: number, holdDays = 1): SleepProgram {
  const length = program.days.length;
  if (!Number.isInteger(afterDay) || afterDay < 0 || afterDay >= length) {
    throw new ProgramInputError('INVALID_HOLD', `afterDay must be an integer from 0 to ${length - 1}, got ${afterDay}`);
  }
  if (!Number.isInteger(holdDays) || holdDays < 1 || holdDays > 14) {
    throw new ProgramInputError('INVALID_HOLD', `holdDays must be an integer from 1 to 14, got ${holdDays}`);
  }
  const planned: PlannedDay[] = program.days.map((d) => ({
    bedMinutes: parseClock(d.bedtime),
    kind: d.kind,
    shiftFromPrevious: d.shiftFromPreviousMinutes,
  }));
  const referenceBed =
    afterDay === 0 ? parseClock(program.settings.currentBedtime) : (planned[afterDay - 1] as PlannedDay).bedMinutes;
  const held: PlannedDay[] = Array.from({ length: holdDays }, () => ({
    bedMinutes: referenceBed,
    kind: 'hold' as const,
    shiftFromPrevious: 0,
  }));
  const sequence = [...planned.slice(0, afterDay), ...held, ...planned.slice(afterDay)];
  const days = sequence.map((p, index) => buildDay(program.settings, index, p));
  return { ...program, days };
}

/** Bedtime of the latest plan day the person followed, or the starting bedtime if none. */
export function lastFollowedBedtime(program: SleepProgram, checkIns: readonly CheckIn[]): string {
  const followed = new Set(checkIns.filter((c) => c.followed).map((c) => c.date));
  for (let i = program.days.length - 1; i >= 0; i--) {
    const day = program.days[i] as ProgramDay;
    if (followed.has(day.date)) return day.bedtime;
  }
  return program.settings.currentBedtime;
}

/**
 * RE-PLAN: start a fresh program on `startDate` from where the person actually is
 * (`currentBedtime`), keeping the same targets, duration and options.
 */
export function replanProgram(program: SleepProgram, options: { startDate: string; currentBedtime: string }): SleepProgram {
  const s = program.settings;
  return generateProgram({
    startDate: options.startDate,
    currentBedtime: options.currentBedtime,
    currentWakeTime: shiftClock(options.currentBedtime, s.durationMinutes),
    targetBedtime: s.targetBedtime,
    targetWakeTime: s.targetWakeTime,
    durationMinutes: s.durationMinutes,
    maxDailyShiftMinutes: s.maxDailyShiftMinutes,
    minDays: s.minDays,
    windDownMinutes: s.windDownMinutes,
    screenOffMinutes: s.screenOffMinutes,
    weekendDays: s.weekendDays,
  });
}
