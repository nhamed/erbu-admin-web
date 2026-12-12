import { formatDate } from '@angular/common';

/**
 * The single display gate for dates and hours in the admin web
 * (DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001).
 *
 * Every business date or hour is shown on the Europe/Paris wall-clock, whatever
 * the timezone of the operator's browser — the same contract as the driver and
 * rider apps (`lib/core/time/paris_time.dart`):
 *
 * - An instant is shown on the Europe/Paris wall-clock: a `Date`, an epoch
 *   number, or an ISO-8601 string that carries its zone (`Z` or an offset —
 *   what the backend writes for every `timestamptz` / `DateTimeOffset`).
 * - A value without a zone is shown as written: a civil date (`2026-10-05`,
 *   `DateOnly`) or a zone-less timestamp (`2026-10-05T22:30:00`). Moving it
 *   through a zone would shift a civil date by a day in a browser far from Paris.
 *   Backend rule (checked 04/12/2026): no field read by the admin is a zone-less
 *   timestamp — `timestamptz` everywhere, and the repositories that read a
 *   `DateTimeKind.Unspecified` convert it to a UTC `DateTimeOffset` before
 *   sending it. Their convention is "zone-less = UTC": a zone-less timestamp that
 *   appeared one day would be shown at the UTC clock here, without warning, so a
 *   new timestamp field must be emitted with its zone (`Z`). Only civil dates
 *   (`DateOnly`) travel without a zone.
 *
 * Why not `DatePipe` + `DATE_PIPE_DEFAULT_OPTIONS`: Angular 22 resolves the
 * `timezone` option with `Date.parse('Jan 01, 1970 00:00:00 ' + timezone)`.
 * An IANA name such as `Europe/Paris` does not parse there, so the pipe falls
 * back silently to the browser zone; a fixed offset (`+0100`) would be wrong
 * half of the year. The offset is therefore read from the IANA database through
 * `Intl.DateTimeFormat({ timeZone: 'Europe/Paris' })`, and the Angular patterns
 * and locale data are kept: the formatted value is a `Date` whose calendar
 * getters answer the Paris wall-clock fields, so `formatDate` never does local
 * arithmetic (no shift when the Paris hour falls in a daylight-saving gap of the
 * browser's own zone).
 *
 * Templates use `ParisDatePipe` (`| parisDate`); code uses `formatParis`;
 * an ECharts time axis uses `parisChartTime` + `formatParisChartTime` with
 * `useUTC: true`; a category axis receives labels already made by `formatParis`.
 * The structure guard `no-browser-timezone.guard.spec.ts` forbids `| date`,
 * `toLocale*String` on dates, `Intl.DateTimeFormat` and the local calendar
 * getters everywhere else in `apps/` and `libs/`.
 */
export const PARIS_TIME_ZONE = 'Europe/Paris';

/** What the gate accepts: the same inputs as Angular's `DatePipe` (same string forms, see below). */
export type DateInput = Date | string | number | null | undefined;

interface WallClockFields {
  year: number;
  month: number; // 0-11
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
}

// Same reading order as Angular's DatePipe (`toDate`), so the same texts are accepted:
// 1. a civil date `yyyy`, `yyyy-M` or `yyyy-M-d` (1 or 2 digits), read as written;
// 2. a number in a string (epoch milliseconds);
// 3. ISO-8601 `yyyy-MM-dd[T| ]HH[:mm[:ss[.fraction]]]` (separators optional, like
//    Angular's ISO8601_DATE_REGEX), with an optional zone (Z, ±HH, ±HHmm, ±HH:mm).
const CIVIL_DATE = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;
const NUMERIC = /^-?\d+(?:\.\d+)?$/;
const ISO_8601 =
  /^(\d{4,})-?(\d\d)-?(\d\d)(?:[T ](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/i;
const MS_PER_MINUTE = 60_000;

let parisFieldsFormat: Intl.DateTimeFormat | undefined;

function parisFieldsFormatter(): Intl.DateTimeFormat {
  parisFieldsFormat ??= new Intl.DateTimeFormat('en-US', {
    timeZone: PARIS_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  return parisFieldsFormat;
}

/** The Europe/Paris wall-clock fields of the instant [epochMs]. */
function parisFieldsOf(epochMs: number): WallClockFields {
  const parts: Record<string, number> = {};
  for (const part of parisFieldsFormatter().formatToParts(epochMs)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts['year'],
    month: parts['month'] - 1,
    day: parts['day'],
    hours: parts['hour'] === 24 ? 0 : parts['hour'],
    minutes: parts['minute'],
    seconds: parts['second'],
    milliseconds: ((epochMs % 1000) + 1000) % 1000,
  };
}

function fieldsAsUtcMs(f: WallClockFields): number {
  const ms = Date.UTC(
    f.year,
    f.month,
    f.day,
    f.hours,
    f.minutes,
    f.seconds,
    f.milliseconds,
  );
  // Date.UTC maps years 0-99 to 1900-1999; restore the year as written.
  return f.year < 100 ? new Date(ms).setUTCFullYear(f.year) : ms;
}

/** Europe/Paris offset from UTC, in minutes east of Greenwich, at [epochMs]. */
function parisOffsetMinutes(epochMs: number): number {
  const wholeSecond = epochMs - (((epochMs % 1000) + 1000) % 1000);
  return Math.round(
    (fieldsAsUtcMs(parisFieldsOf(wholeSecond)) - wholeSecond) / MS_PER_MINUTE,
  );
}

/**
 * A `Date` whose calendar getters answer fixed wall-clock fields.
 * `formatDate` (no timezone argument) reads only these getters, so the text is
 * the wall-clock whatever the zone of the browser running the code.
 */
class WallClockDate extends Date {
  readonly wall: WallClockFields;
  private readonly offsetMinutes: number;

  constructor(epochMs: number, wall: WallClockFields, offsetMinutes: number) {
    super(epochMs);
    this.wall = wall;
    this.offsetMinutes = offsetMinutes;
  }

  override getFullYear(): number {
    return this.wall.year;
  }
  override getMonth(): number {
    return this.wall.month;
  }
  override getDate(): number {
    return this.wall.day;
  }
  override getDay(): number {
    return new Date(
      fieldsAsUtcMs({
        ...this.wall,
        hours: 0,
        minutes: 0,
        seconds: 0,
        milliseconds: 0,
      }),
    ).getUTCDay();
  }
  override getHours(): number {
    return this.wall.hours;
  }
  override getMinutes(): number {
    return this.wall.minutes;
  }
  override getSeconds(): number {
    return this.wall.seconds;
  }
  override getMilliseconds(): number {
    return this.wall.milliseconds;
  }
  /** Minutes WEST of Greenwich, like `Date.prototype.getTimezoneOffset`. */
  override getTimezoneOffset(): number {
    return -this.offsetMinutes;
  }
}

function invalid(value: unknown): Error {
  return new Error(
    `parisDate: unable to convert "${String(value)}" into a date`,
  );
}

function fromInstant(epochMs: number, value: unknown): WallClockDate {
  if (!Number.isFinite(epochMs)) throw invalid(value);
  return new WallClockDate(
    epochMs,
    parisFieldsOf(epochMs),
    parisOffsetMinutes(epochMs),
  );
}

/** [wall] as a UTC epoch, after checking that the fields are a real calendar date. */
function validatedUtcMs(wall: WallClockFields, value: unknown): number {
  const asUtc = fieldsAsUtcMs(wall);
  const check = new Date(asUtc);
  if (
    !Number.isFinite(asUtc) ||
    check.getUTCMonth() !== wall.month ||
    check.getUTCDate() !== wall.day ||
    check.getUTCHours() !== wall.hours ||
    check.getUTCMinutes() !== wall.minutes ||
    check.getUTCSeconds() !== wall.seconds
  ) {
    throw invalid(value);
  }
  return asUtc;
}

function fromZoneLess(wall: WallClockFields, value: unknown): WallClockDate {
  const asUtc = validatedUtcMs(wall, value);
  // The value is read as a Paris wall-clock: the offset (for a `Z` / `z`
  // pattern) is the Paris one at that wall-clock.
  let offset = parisOffsetMinutes(asUtc);
  offset = parisOffsetMinutes(asUtc - offset * MS_PER_MINUTE);
  return new WallClockDate(asUtc - offset * MS_PER_MINUTE, wall, offset);
}

function fromIsoMatch(m: RegExpMatchArray, value: string): WallClockDate {
  const fraction = (m[7] ?? '').padEnd(3, '0').slice(0, 3);
  const wall: WallClockFields = {
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
    hours: Number(m[4] ?? 0),
    minutes: Number(m[5] ?? 0),
    seconds: Number(m[6] ?? 0),
    milliseconds: Number(fraction),
  };
  const zone = m[8];
  if (!zone) return fromZoneLess(wall, value);
  let offsetMinutes = 0;
  if (zone.toUpperCase() !== 'Z') {
    const sign = zone.startsWith('-') ? -1 : 1;
    const digits = zone.slice(1).replace(':', '');
    offsetMinutes =
      sign *
      (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0));
  }
  return fromInstant(
    validatedUtcMs(wall, value) - offsetMinutes * MS_PER_MINUTE,
    value,
  );
}

/**
 * The Europe/Paris wall-clock of [value] as a `Date` for Angular's `formatDate`
 * (see the contract at the top of this file). `null`, `undefined`, `''` and
 * `NaN` give `null`; a value that is not a date throws, like `DatePipe`.
 */
export function parisWallClock(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return null;
    return fromInstant(value, value);
  }
  if (value instanceof Date) return fromInstant(value.getTime(), value);
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return null;
    const civil = text.match(CIVIL_DATE);
    if (civil) {
      return fromZoneLess(
        {
          year: Number(civil[1]),
          month: Number(civil[2] ?? 1) - 1,
          day: Number(civil[3] ?? 1),
          hours: 0,
          minutes: 0,
          seconds: 0,
          milliseconds: 0,
        },
        value,
      );
    }
    if (NUMERIC.test(text)) return fromInstant(Number(text), value);
    const iso = text.match(ISO_8601);
    if (iso) return fromIsoMatch(iso, value);
    // Any other text (RFC 2822 `Mon, 05 Oct 2026 22:30:00 GMT`, …) is read by the
    // browser, as DatePipe does: give it a zone, or it is read in the browser zone.
    // The backend never sends such text (ISO-8601 only).
    return fromInstant(new Date(text).getTime(), value);
  }
  throw invalid(value);
}

const loggedUnreadable = new Set<string>();

/**
 * An unreadable value is shown as it came (an operator still reads it) and
 * reported once per distinct value on the console — never swallowed silently,
 * never a crash of the whole template block.
 */
function reportUnreadable(value: unknown, error: unknown): string {
  const raw = String(value);
  if (!loggedUnreadable.has(raw)) {
    loggedUnreadable.add(raw);
    console.error(
      `[parisDate] value shown as received, not a date: "${raw}"`,
      error,
    );
  }
  return raw;
}

/** Test seam: forget which unreadable values were already reported. */
export function resetParisDateReports(): void {
  loggedUnreadable.clear();
}

/**
 * [value] formatted with an Angular date pattern or named format
 * (`'medium'`, `'yyyy-MM-dd HH:mm'`, …) on the Europe/Paris wall-clock.
 * Returns `null` for an empty value, like `DatePipe`; a `Date` or an epoch
 * number (an instant read in the browser, e.g. `new Date()`) always gives text.
 * A value that is not a date is returned as received and reported once
 * (`console.error`), instead of throwing like `DatePipe`.
 */
export function formatParis(
  value: Date | number,
  format?: string,
  locale?: string,
): string;
export function formatParis(
  value: DateInput,
  format?: string,
  locale?: string,
): string | null;
export function formatParis(
  value: DateInput,
  format = 'mediumDate',
  locale = 'en-US',
): string | null {
  let wall: Date | null;
  try {
    wall = parisWallClock(value);
  } catch (error) {
    return reportUnreadable(value, error);
  }
  return wall === null ? null : formatDate(wall, format, locale);
}

/**
 * ECharts time axis (`type: 'time'`) on the Paris clock: ECharts places the
 * ticks of a time axis in the browser zone, or in UTC with `useUTC: true`.
 * Feed the axis with `parisChartTime(value)` — the Paris wall-clock fields
 * written as a UTC epoch — set `useUTC: true` on the chart, and label it with
 * `formatParisChartTime`: ticks then fall on round Paris hours and days in
 * every browser. `null` for an empty or unreadable value (reported once).
 */
export function parisChartTime(value: DateInput): number | null {
  let wall: Date | null;
  try {
    wall = parisWallClock(value);
  } catch (error) {
    reportUnreadable(value, error);
    return null;
  }
  return wall instanceof WallClockDate ? fieldsAsUtcMs(wall.wall) : null;
}

/** Formats a value of [parisChartTime] (a Paris wall-clock written in UTC) as written. */
export function formatParisChartTime(
  chartMs: number,
  format = 'medium',
  locale = 'en-US',
): string {
  const d = new Date(chartMs);
  const wall: WallClockFields = {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hours: d.getUTCHours(),
    minutes: d.getUTCMinutes(),
    seconds: d.getUTCSeconds(),
    milliseconds: d.getUTCMilliseconds(),
  };
  try {
    return formatDate(fromZoneLess(wall, chartMs), format, locale);
  } catch (error) {
    return reportUnreadable(chartMs, error);
  }
}
