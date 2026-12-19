/**
 * Clock-time helpers for the sleep engine.
 *
 * Times of day are "HH:MM" (24-hour) strings; internally they are minutes since
 * midnight on a circle of 1440 minutes. Everything here is pure and has no
 * dependencies, so it can be unit-tested without a DOM, a database or a locale.
 */

export const MINUTES_PER_DAY = 1440;

const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TWO_PI = 2 * Math.PI;

export function isClock(value: string): boolean {
  return CLOCK_RE.test(value);
}

/** "03:30" -> 210. Throws RangeError for anything that is not a valid 24h HH:MM. */
export function parseClock(value: string): number {
  const match = CLOCK_RE.exec(value);
  if (!match) {
    throw new RangeError(`Invalid clock time "${value}" (expected 24-hour HH:MM)`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Wrap any number of minutes onto [0, 1440). Works for negatives. */
export function wrapMinutes(minutes: number): number {
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/** 210 -> "03:30"; 1500 -> "01:00"; -60 -> "23:00". Rounds to whole minutes. */
export function formatClock(minutes: number): string {
  const total = Math.round(wrapMinutes(minutes)) % MINUTES_PER_DAY;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** Minutes you must move forward on the clock to get from `from` to `to`, in [0, 1440). */
export function forwardMinutes(from: string, to: string): number {
  return wrapMinutes(parseClock(to) - parseClock(from));
}

/** Add (or subtract) minutes to a clock time, wrapping around midnight. */
export function shiftClock(time: string, deltaMinutes: number): string {
  return formatClock(parseClock(time) + deltaMinutes);
}

/**
 * Sleep length from two clock times, crossing midnight when needed:
 * 23:30 -> 07:00 is 450 min. Equal times return 0 (a clock cannot tell "0" from
 * "24 h"; a 24-hour sleep is never a valid log).
 */
export function clockSleepMinutes(bedtime: string, wakeTime: string): number {
  return forwardMinutes(bedtime, wakeTime);
}

/**
 * Sleep length from two full timestamps (ISO 8601). Throws if wake is not after
 * bedtime, or if the span exceeds 24 hours (almost certainly a data-entry error).
 */
export function sleepDurationMinutes(bedtimeIso: string, wakeIso: string): number {
  const bed = Date.parse(bedtimeIso);
  const wake = Date.parse(wakeIso);
  if (Number.isNaN(bed) || Number.isNaN(wake)) {
    throw new RangeError('Invalid ISO timestamp for bedtime or wake time');
  }
  if (wake <= bed) {
    throw new RangeError('Wake time must be after bedtime');
  }
  const minutes = Math.round((wake - bed) / 60_000);
  if (minutes > MINUTES_PER_DAY) {
    throw new RangeError('Sleep span is longer than 24 hours');
  }
  return minutes;
}

function toAngle(minutes: number): number {
  return (wrapMinutes(minutes) / MINUTES_PER_DAY) * TWO_PI;
}

function resultant(minutes: readonly number[]): { sin: number; cos: number; r: number } {
  let sin = 0;
  let cos = 0;
  for (const m of minutes) {
    const angle = toAngle(m);
    sin += Math.sin(angle);
    cos += Math.cos(angle);
  }
  sin /= minutes.length;
  cos /= minutes.length;
  return { sin, cos, r: Math.hypot(sin, cos) };
}

/**
 * Circular mean of times of day, in minutes [0, 1440). A plain average is wrong
 * around midnight (23:30 and 00:30 average to 12:00, not 00:00). Returns null for
 * no data or for a perfectly opposed set whose mean is undefined.
 */
export function circularMeanMinutes(minutes: readonly number[]): number | null {
  if (minutes.length === 0) return null;
  const { sin, cos, r } = resultant(minutes);
  if (r < 1e-9) return null;
  return wrapMinutes((Math.atan2(sin, cos) / TWO_PI) * MINUTES_PER_DAY);
}

/**
 * Circular standard deviation of times of day, in minutes:
 *   SD = sqrt(-2 ln R) * 1440 / (2π),  R = length of the mean resultant vector.
 * Identical times give 0; times spread evenly around the clock give Infinity.
 * For tight clusters it matches the ordinary standard deviation closely.
 */
export function circularStdDevMinutes(minutes: readonly number[]): number | null {
  if (minutes.length === 0) return null;
  const { r } = resultant(minutes);
  if (r < 1e-9) return Number.POSITIVE_INFINITY;
  if (r >= 1 - 1e-12) return 0;
  return (Math.sqrt(-2 * Math.log(r)) * MINUTES_PER_DAY) / TWO_PI;
}

/** Add `days` to a YYYY-MM-DD date (UTC arithmetic, so no timezone/DST drift). */
export function addDays(isoDate: string, days: number): string {
  assertIsoDate(isoDate);
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a YYYY-MM-DD date. */
export function weekdayOf(isoDate: string): number {
  assertIsoDate(isoDate);
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

export function assertIsoDate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError(`Invalid date "${value}" (expected YYYY-MM-DD)`);
  }
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (parsed.getUTCFullYear() !== y || parsed.getUTCMonth() !== m - 1 || parsed.getUTCDate() !== d) {
    throw new RangeError(`Invalid calendar date "${value}"`);
  }
}
