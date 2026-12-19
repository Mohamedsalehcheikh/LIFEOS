/**
 * Sleep statistics: consistency score, averages, sleep debt, the "getting out of
 * bed" tracker and its trend. Formulas are documented in docs/METRICS.md and must
 * stay in sync with it.
 */
import {
  circularMeanMinutes,
  circularStdDevMinutes,
  forwardMinutes,
  formatClock,
  parseClock,
} from './time';

/** Fewer than this many nights and a consistency score is not meaningful. */
export const CONSISTENCY_MIN_SAMPLES = 3;
/** An average bed/wake spread of this many minutes (or more) scores 0. */
export const CONSISTENCY_ZERO_AT_MINUTES = 120;
/** Below this many minutes a target gets a gentle health note (never auto-changed). */
export const SHORT_SLEEP_THRESHOLD_MINUTES = 360;

export const SHORT_SLEEP_NOTE =
  'يحتاج معظم البالغين إلى 7 ساعات نوم أو أكثر، ومدة أقل من 6 ساعات قد تؤثر في التركيز والمزاج. فكّر في رفع المدة المستهدفة، واستشر طبيبًا إن وجدت ذلك صعبًا.';

export interface ClockEntry {
  /** "HH:MM" */
  bedtime: string;
  /** "HH:MM" */
  wakeTime: string;
}

/**
 * Consistency score in [0, 100] (integer), or null with fewer than 3 nights.
 *
 *   spread = mean( circularSD(bedtimes), circularSD(wakeTimes) )   [minutes]
 *   score  = round( 100 × (1 − min(spread, 120) / 120) )
 *
 * 0 min spread → 100; 60 min → 50; 120 min or more → 0.
 */
export function consistencyScore(entries: readonly ClockEntry[]): number | null {
  if (entries.length < CONSISTENCY_MIN_SAMPLES) return null;
  const bedSd = circularStdDevMinutes(entries.map((e) => parseClock(e.bedtime)));
  const wakeSd = circularStdDevMinutes(entries.map((e) => parseClock(e.wakeTime)));
  if (bedSd === null || wakeSd === null) return null;
  const spread = (bedSd + wakeSd) / 2;
  const clamped = Math.min(spread, CONSISTENCY_ZERO_AT_MINUTES);
  return Math.round(100 * (1 - clamped / CONSISTENCY_ZERO_AT_MINUTES));
}

/** Average time of day ("HH:MM") using the circular mean; null if undefined. */
export function averageClock(times: readonly string[]): string | null {
  const mean = circularMeanMinutes(times.map(parseClock));
  return mean === null ? null : formatClock(mean);
}

export function averageMinutes(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Sleep debt versus a target: the sum of per-night shortfalls. Nights above the
 * target do not "pay back" earlier shortfalls (deliberately simple and conservative).
 */
export function sleepDebtMinutes(durations: readonly number[], targetMinutes: number): number {
  return durations.reduce((debt, d) => debt + Math.max(0, targetMinutes - d), 0);
}

/** A gentle note when the chosen target is under 6 h; null otherwise. Never changes the target. */
export function sleepTargetNote(durationMinutes: number): string | null {
  return durationMinutes < SHORT_SLEEP_THRESHOLD_MINUTES ? SHORT_SLEEP_NOTE : null;
}

export interface GetUpEntry {
  /** YYYY-MM-DD */
  date: string;
  /** Alarm time, "HH:MM" */
  alarmTime: string;
  /** Time you actually got out of bed, "HH:MM" */
  outOfBedTime: string;
}

/** Minutes between the alarm and getting out of bed (crosses midnight if needed). */
export function getUpDelayMinutes(entry: GetUpEntry): number {
  const delay = forwardMinutes(entry.alarmTime, entry.outOfBedTime);
  if (delay > 720) {
    throw new RangeError('Out-of-bed time is more than 12 hours after the alarm');
  }
  return delay;
}

export type GetUpTrendDirection = 'improving' | 'worsening' | 'steady' | 'insufficient-data';

export interface GetUpTrend {
  /** Mean delay of the latest 7 entries, or null if fewer than 3. */
  recentAverage: number | null;
  /** Mean delay of the 7 entries before those, or null if fewer than 3. */
  previousAverage: number | null;
  /** recent − previous (negative = getting out of bed faster). */
  changeMinutes: number | null;
  direction: GetUpTrendDirection;
}

/** Changes smaller than this many minutes count as "steady". */
export const GET_UP_STEADY_BAND_MINUTES = 2;
const TREND_WINDOW = 7;
const TREND_MIN_PER_WINDOW = 3;

/** Compare the latest 7 entries with the 7 before them (entries sorted by date here). */
export function getUpTrend(entries: readonly GetUpEntry[]): GetUpTrend {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const delays = sorted.map(getUpDelayMinutes);
  const recent = delays.slice(-TREND_WINDOW);
  const previous = delays.slice(-2 * TREND_WINDOW, -TREND_WINDOW);
  if (recent.length < TREND_MIN_PER_WINDOW || previous.length < TREND_MIN_PER_WINDOW) {
    return {
      recentAverage: recent.length >= TREND_MIN_PER_WINDOW ? averageMinutes(recent) : null,
      previousAverage: null,
      changeMinutes: null,
      direction: 'insufficient-data',
    };
  }
  const recentAverage = averageMinutes(recent) as number;
  const previousAverage = averageMinutes(previous) as number;
  const changeMinutes = recentAverage - previousAverage;
  const direction: GetUpTrendDirection =
    changeMinutes <= -GET_UP_STEADY_BAND_MINUTES
      ? 'improving'
      : changeMinutes >= GET_UP_STEADY_BAND_MINUTES
        ? 'worsening'
        : 'steady';
  return { recentAverage, previousAverage, changeMinutes, direction };
}
