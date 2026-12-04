import {
  formatParis,
  formatParisChartTime,
  parisChartTime,
  parisWallClock,
  PARIS_TIME_ZONE,
  resetParisDateReports,
} from './paris-time';

// These cases run under several process timezones (TZ=Europe/Paris,
// TZ=America/Los_Angeles, TZ=Pacific/Auckland, the UTC CI runner): the expected
// text is the Europe/Paris wall-clock in every one of them.
const NNBSP = ' '; // CLDR space before AM/PM in Angular's en-US formats

describe('process timezone', () => {
  it('is the one the run asked for (TZ is honoured, else the proof is void)', () => {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    console.info(
      `[paris-time] process timezone: ${resolved} (TZ=${process.env['TZ'] ?? 'unset'})`,
    );
    if (process.env['TZ']) expect(resolved).toBe(process.env['TZ']);
  });
});

describe('formatParis — instants (Z / offset / Date / epoch) on the Paris wall-clock', () => {
  it('reads the zone from the IANA database', () => {
    expect(PARIS_TIME_ZONE).toBe('Europe/Paris');
  });

  it('shows a 22:30 UTC instant on the next Paris day (summer, UTC+2)', () => {
    expect(formatParis('2026-10-05T22:30:00Z', 'yyyy-MM-dd HH:mm:ss')).toBe(
      '2026-10-06 00:30:00',
    );
    expect(formatParis('2026-10-05T22:30:00Z', 'mediumDate')).toBe(
      'Oct 6, 2026',
    );
  });

  it('shows a 23:30 UTC instant of 31 December on 1 January of the next year (winter, UTC+1)', () => {
    expect(formatParis('2026-12-31T23:30:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2027-01-01 00:30',
    );
    expect(formatParis('2026-12-31T23:30:00Z', 'shortDate')).toBe('1/1/27');
  });

  it('shows a 00:30 UTC instant on the same Paris day', () => {
    expect(formatParis('2026-01-15T00:30:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-01-15 01:30',
    );
  });

  it('follows the end of summer time (25 Oct 2026, 03:00 CEST -> 02:00 CET)', () => {
    expect(formatParis('2026-10-24T23:59:00Z', 'yyyy-MM-dd HH:mm Z')).toBe(
      '2026-10-25 01:59 +0200',
    );
    expect(formatParis('2026-10-25T00:30:00Z', 'HH:mm Z')).toBe('02:30 +0200');
    expect(formatParis('2026-10-25T01:30:00Z', 'HH:mm Z')).toBe('02:30 +0100');
    expect(formatParis('2026-10-25T02:30:00Z', 'HH:mm Z')).toBe('03:30 +0100');
    expect(formatParis('2026-10-25T22:59:59Z', 'yyyy-MM-dd HH:mm:ss')).toBe(
      '2026-10-25 23:59:59',
    );
    expect(formatParis('2026-10-25T23:00:00Z', 'yyyy-MM-dd HH:mm:ss')).toBe(
      '2026-10-26 00:00:00',
    );
  });

  it('follows the start of summer time (29 Mar 2026, 02:00 CET -> 03:00 CEST)', () => {
    expect(formatParis('2026-03-28T23:30:00Z', 'yyyy-MM-dd HH:mm Z')).toBe(
      '2026-03-29 00:30 +0100',
    );
    expect(formatParis('2026-03-29T00:59:59Z', 'HH:mm:ss Z')).toBe(
      '01:59:59 +0100',
    );
    expect(formatParis('2026-03-29T01:00:00Z', 'HH:mm:ss Z')).toBe(
      '03:00:00 +0200',
    );
    expect(formatParis('2026-03-29T21:59:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-03-29 23:59',
    );
    expect(formatParis('2026-03-29T22:00:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-03-30 00:00',
    );
  });

  it('keeps the Paris hour when it falls in a daylight-saving gap of the browser zone', () => {
    // 02:30 does not exist in Los Angeles on 8 Mar 2026 (US spring-forward)…
    expect(formatParis('2026-03-08T01:30:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-03-08 02:30',
    );
    // …nor in Auckland on 27 Sep 2026 (NZ spring-forward); Paris still reads 02:30.
    expect(formatParis('2026-09-27T00:30:00Z', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-09-27 02:30',
    );
  });

  it('reads explicit offsets and long fractions (.NET 7-digit ticks)', () => {
    expect(formatParis('2026-10-06T00:30:00+02:00', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
    expect(formatParis('2026-10-05T18:30:00-0400', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
    expect(formatParis('2026-10-05T22:30:00.1234567Z', 'HH:mm:ss.SSS')).toBe(
      '00:30:00.123',
    );
    expect(formatParis('2026-10-05 22:30:00Z', 'HH:mm')).toBe('00:30');
  });

  it('formats Date objects and epoch numbers (also as numeric strings) as instants', () => {
    const instant = Date.UTC(2026, 9, 5, 22, 30, 0);
    expect(formatParis(new Date(instant), 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
    expect(formatParis(instant, 'yyyy-MM-dd HH:mm')).toBe('2026-10-06 00:30');
    expect(formatParis(String(instant), 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-06 00:30',
    );
  });

  it('keeps the Angular named formats and en-US locale data', () => {
    expect(formatParis('2026-10-05T22:30:15Z', 'medium')).toBe(
      `Oct 6, 2026, 12:30:15${NNBSP}AM`,
    );
    expect(formatParis('2026-10-05T22:30:15Z', 'short')).toBe(
      `10/6/26, 12:30${NNBSP}AM`,
    );
    expect(formatParis('2026-10-05T22:30:15Z', 'mediumTime')).toBe(
      `12:30:15${NNBSP}AM`,
    );
    expect(formatParis('2026-10-05T22:30:15Z', 'MMM d, yyyy')).toBe(
      'Oct 6, 2026',
    );
    expect(formatParis('2026-10-05T22:30:15Z', 'EEE d MMM')).toBe('Tue 6 Oct');
    expect(formatParis('2026-10-05T22:30:15Z')).toBe('Oct 6, 2026');
  });
});

describe('formatParis — values without a zone are shown as written', () => {
  it('keeps a civil date (DateOnly) on its own day', () => {
    expect(formatParis('2026-10-05', 'yyyy-MM-dd')).toBe('2026-10-05');
    expect(formatParis('2026-10-05', 'mediumDate')).toBe('Oct 5, 2026');
    expect(formatParis('2026-03-29', 'EEE yyyy-MM-dd')).toBe('Sun 2026-03-29');
    expect(formatParis('2026-12-31', 'shortDate')).toBe('12/31/26');
  });

  it('keeps a zone-less timestamp at its written hour, also near midnight and in a DST gap', () => {
    expect(formatParis('2026-10-05T23:30:00', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-05 23:30',
    );
    expect(formatParis('2026-10-05T00:15:00', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-10-05 00:15',
    );
    expect(formatParis('2026-03-29T02:30:00', 'yyyy-MM-dd HH:mm')).toBe(
      '2026-03-29 02:30',
    );
    expect(formatParis('2026-10-25T02:30:00.5', 'HH:mm:ss.SSS')).toBe(
      '02:30:00.500',
    );
  });

  it('gives the Paris offset of a zone-less wall-clock (summer / winter)', () => {
    expect(formatParis('2026-07-01T12:00:00', 'HH:mm Z')).toBe('12:00 +0200');
    expect(formatParis('2026-01-01T12:00:00', 'HH:mm Z')).toBe('12:00 +0100');
  });
});

describe('formatParis — empty and invalid values (DatePipe behaviour)', () => {
  it('returns null for null, undefined, empty text and NaN', () => {
    expect(formatParis(null, 'yyyy-MM-dd')).toBeNull();
    expect(formatParis(undefined, 'yyyy-MM-dd')).toBeNull();
    expect(formatParis('', 'yyyy-MM-dd')).toBeNull();
    expect(formatParis('   ', 'yyyy-MM-dd')).toBeNull();
    expect(formatParis(Number.NaN, 'yyyy-MM-dd')).toBeNull();
  });

  it('parisWallClock throws on a value that is not a date (calendar checked)', () => {
    expect(() => parisWallClock('not a date')).toThrow(
      /unable to convert "not a date"/,
    );
    expect(() => parisWallClock('2026-02-30')).toThrow(/unable to convert/);
    expect(() => parisWallClock('2026-10-05T25:00:00Z')).toThrow(
      /unable to convert/,
    );
    expect(() => parisWallClock(new Date(Number.NaN))).toThrow(
      /unable to convert/,
    );
  });

  it('formatParis shows an unreadable value as received and reports it once (no crash, not silent)', () => {
    resetParisDateReports();
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      expect(formatParis('not a date', 'yyyy-MM-dd')).toBe('not a date');
      expect(formatParis('not a date', 'HH:mm')).toBe('not a date');
      expect(formatParis('2026-02-30', 'yyyy-MM-dd')).toBe('2026-02-30');
      expect(formatParis(new Date(Number.NaN), 'yyyy-MM-dd')).toBe(
        'Invalid Date',
      );
      expect(error).toHaveBeenCalledTimes(3);
      expect(String(error.mock.calls[0][0])).toBe(
        '[parisDate] value shown as received, not a date: "not a date"',
      );
      expect(String(error.mock.calls[1][0])).toContain('"2026-02-30"');
    } finally {
      error.mockRestore();
      resetParisDateReports();
    }
  });

  it('returns a Date (instanceof) for Angular formatDate, null for empty', () => {
    expect(parisWallClock('2026-10-05T22:30:00Z')).toBeInstanceOf(Date);
    expect(parisWallClock(null)).toBeNull();
  });
});

describe('parisChartTime / formatParisChartTime — ECharts time axis in UTC on the Paris clock', () => {
  it('writes the Paris wall-clock as a UTC epoch, so useUTC ticks fall on round Paris hours', () => {
    // 22:00 UTC on 5 Oct 2026 = midnight in Paris (summer): a UTC day boundary of the axis.
    expect(parisChartTime('2026-10-05T22:00:00Z')).toBe(
      Date.UTC(2026, 9, 6, 0, 0),
    );
    // winter: 23:00 UTC on 31 Dec = midnight on 1 Jan in Paris.
    expect(parisChartTime('2026-12-31T23:00:00Z')).toBe(
      Date.UTC(2027, 0, 1, 0, 0),
    );
    expect(parisChartTime('2026-10-05')).toBe(Date.UTC(2026, 9, 5));
    expect(parisChartTime(null)).toBeNull();
  });

  it('labels a chart value as written (Paris wall-clock), whatever the browser zone', () => {
    const v = parisChartTime('2026-03-29T01:00:00Z');
    expect(v).not.toBeNull();
    expect(formatParisChartTime(v as number, 'yyyy-MM-dd HH:mm')).toBe(
      '2026-03-29 03:00',
    );
    expect(
      formatParisChartTime(Date.UTC(2026, 9, 6, 0, 30), 'MMM d HH:mm'),
    ).toBe('Oct 6 00:30');
  });

  it('gives null for an unreadable value and reports it once', () => {
    resetParisDateReports();
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      expect(parisChartTime('n/a')).toBeNull();
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      resetParisDateReports();
    }
  });
});
