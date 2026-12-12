import { formatDate } from '@angular/common';
import { formatParis } from './paris-time';

// Integrated from the independent review r1 (DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001):
// the gate against an IANA oracle that shares no code with it, under every process TZ of the run.
const oracle = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
  timeZoneName: 'longOffset',
});

function oracleParts(ms: number): Record<string, string> {
  const p: Record<string, string> = {};
  for (const x of oracle.formatToParts(ms)) p[x.type] = x.value;
  return p;
}

/** Paris offset of the instant as `+0200` / `+0100`. */
function oracleOffset(ms: number): string {
  const zone = oracleParts(ms)['timeZoneName'];
  return zone === 'GMT' ? '+0000' : zone.replace('GMT', '').replace(':', '');
}

function oracleText(ms: number): string {
  const p = oracleParts(ms);
  return `${p['weekday']} ${p['year']}-${p['month']}-${p['day']} ${p['hour']}:${p['minute']}:${p['second']} ${oracleOffset(ms)}`;
}

describe('gate vs IANA oracle — every 7 min 13 s over 2026-2027', () => {
  it('matches the oracle (wall-clock, weekday, offset)', () => {
    const bad: string[] = [];
    let n = 0;
    for (
      let ms = Date.UTC(2026, 0, 1);
      ms < Date.UTC(2028, 0, 1);
      ms += 433_000
    ) {
      n++;
      const got = formatParis(ms, 'EEE yyyy-MM-dd HH:mm:ss Z');
      const want = oracleText(ms);
      if (got !== want)
        bad.push(`${new Date(ms).toISOString()} got=${got} want=${want}`);
      if (bad.length > 5) break;
    }
    console.info(`[paris-time-oracle] instants checked: ${n}`);
    expect(n).toBe(145663);
    expect(bad).toEqual([]);
  }, 120000);

  it('matches the oracle every second of both 2026 DST changes (±2 h)', () => {
    const bad: string[] = [];
    for (const t of [Date.UTC(2026, 2, 29, 1), Date.UTC(2026, 9, 25, 1)]) {
      for (let ms = t - 7_200_000; ms <= t + 7_200_000; ms += 1000) {
        const got = formatParis(ms, 'EEE yyyy-MM-dd HH:mm:ss Z');
        const want = oracleText(ms);
        if (got !== want)
          bad.push(`${new Date(ms).toISOString()} got=${got} want=${want}`);
        if (bad.length > 5) break;
      }
    }
    expect(bad).toEqual([]);
  }, 120000);

  it('reads the repeated October hour through explicit offsets', () => {
    expect(formatParis('2026-10-25T02:30:00+02:00', 'HH:mm Z')).toBe(
      '02:30 +0200',
    );
    expect(formatParis('2026-10-25T02:30:00+01:00', 'HH:mm Z')).toBe(
      '02:30 +0100',
    );
    expect(formatParis('2026-10-25T02:30:00+02', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-25 02:30',
    );
    expect(formatParis('2026-10-25T00:30:00.000000Z', 'HH:mm:ss')).toBe(
      '02:30:00',
    );
    expect(formatParis('2026-10-25T01:30:00z', 'HH:mm:ss Z')).toBe(
      '02:30:00 +0100',
    );
  });

  it('gives the text of Angular formatDate at the Paris offset for every named format (any process TZ)', () => {
    const formats = [
      'short',
      'medium',
      'long',
      'full',
      'shortDate',
      'mediumDate',
      'longDate',
      'fullDate',
      'shortTime',
      'mediumTime',
      'longTime',
      'fullTime',
      'w',
      'W',
      'ZZZZ',
      'z',
    ];
    for (const fmt of formats) {
      for (const iso of [
        '2026-10-25T00:30:00Z',
        '2026-10-25T01:30:00Z',
        '2026-03-29T01:00:00Z',
        '2026-12-31T23:30:00Z',
      ]) {
        const offset = oracleOffset(Date.parse(iso));
        expect(`${fmt} ${iso} ${formatParis(iso, fmt)}`).toBe(
          `${fmt} ${iso} ${formatDate(iso, fmt, 'en-US', offset)}`,
        );
      }
    }
  });

  it('week-of-year patterns w / W give the Paris-process value whatever the TZ', () => {
    expect(formatParis('2026-12-31T23:30:00Z', 'w')).toBe('53');
    expect(formatParis('2026-01-04T23:30:00Z', 'w')).toBe('2');
    expect(formatParis('2026-03-29T00:30:00Z', 'w')).toBe('13');
  });
});

describe('gate vs DatePipe — the civil string forms Angular accepts (m1)', () => {
  // DatePipe reads these as a local civil date: the same calendar text in every TZ.
  it.each([
    ['2026', 'yyyy-MM-dd HH:mm', '2026-01-01 00:00'],
    ['2026-1-5', 'yyyy-MM-dd HH:mm', '2026-01-05 00:00'],
    ['2026-10', 'yyyy-MM-dd HH:mm', '2026-10-01 00:00'],
    ['2026-10-5', 'yyyy-MM-dd', '2026-10-05'],
    ['2026-03-29', 'EEE yyyy-MM-dd', 'Sun 2026-03-29'],
  ])('%s → %s', (value, format, expected) => {
    expect(formatParis(value, format)).toBe(expected);
    expect(formatDate(value, format, 'en-US')).toBe(expected);
  });

  it('reads the compact ISO forms of Angular (no separators) as instants', () => {
    expect(formatParis('20261005T2230Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
    expect(formatParis('20261005T223000.5Z', 'HH:mm:ss.SSS')).toBe(
      '00:30:00.500',
    );
  });

  it('reads a number in a string as epoch milliseconds, like DatePipe', () => {
    const ms = Date.UTC(2026, 9, 5, 22, 30);
    expect(formatParis(String(ms), 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
  });
});
