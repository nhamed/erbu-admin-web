import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

/**
 * Structure guard (DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001):
 * no date or hour of the admin web is read in the browser's timezone. Every
 * display goes through the Europe/Paris gate (`paris-time.ts`: `formatParis`,
 * `| parisDate`). Scans every `.ts` / `.html` of `apps/` and `libs/` except the
 * gate itself and the spec files (which quote the forbidden forms on purpose).
 */
function findRepoRoot(): string {
  // vitest runs from the workspace root (nx) or from the project root: climb to nx.json.
  let dir = process.cwd();
  while (!existsSync(join(dir, 'nx.json'))) {
    const parent = dirname(dir);
    if (parent === dir)
      throw new Error(`nx.json not found above ${process.cwd()}`);
    dir = parent;
  }
  return dir;
}
const REPO_ROOT = findRepoRoot();
const GATE_DIR = 'libs/shared/ui/src/lib/paris-time/';
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  '.angular',
  'coverage',
  'tmp',
]);

/**
 * `toLocaleString()` on a NUMBER (thousands separator of a count or an amount)
 * reads no clock: the only justified exception. Key = file, value = the exact
 * receivers (all typed `number`). A stale entry fails the guard too.
 */
const NUMBER_TO_LOCALE_STRING: Record<string, readonly string[]> = {
  'apps/erbu-admin-map/src/app/pages/auth-management/tabs/diagnostics.component.ts':
    [
      'd.totalUsers',
      'd.activeTokenCount',
      'd.activeBanCount',
      'd.failedLoginLast24h',
    ],
  'apps/erbu-admin-map/src/app/pages/geostudio/modules/collections/collections.component.html':
    ['detail.stats.documentCount', 'item.cardinality'],
  'apps/erbu-admin-map/src/app/pages/geostudio/modules/feature-store/feature-store.component.html':
    ['feature.rowCount'],
  'apps/erbu-admin-map/src/app/pages/geostudio/modules/feature-store/feature-store.component.ts':
    ['s.distinctCount', 's.nullCount', 's.totalCount'],
  // formatValue(value: number, …): currency and count branches.
  'apps/erbu-admin-map/src/app/pages/payment-monitor/payment-monitor.page.ts': [
    'value',
  ],
  'apps/erbu-admin-map/src/app/pages/pricing-management/pricing-management.page.html':
    ['test.totalTrips'],
  'apps/erbu-admin-map/src/app/pages/services-dashboard/services-dashboard.page.ts':
    ['p.totalRequests'],
  'apps/erbu-admin-map/src/app/pages/trip-management/trip-management.page.html':
    ['s.totalTrips', 's.completedTrips', 's.totalRevenue'],
  // formatValue(value: number, …): count branch.
  'apps/erbu-ops-cockpit/src/app/pages/trip-health-tab/trip-health-tab.page.ts':
    ['value'],
};

interface Rule {
  id: string;
  pattern: RegExp;
  why: string;
  htmlOnly?: boolean;
}

const RULES: readonly Rule[] = [
  {
    id: 'date-pipe',
    pattern: /\|\s*date\b(?=\s*(?::|\)|\}\}|\||$))/g,
    why: 'Angular `date` pipe reads the browser zone (an IANA `timezone` is ignored): use `| parisDate`',
  },
  {
    id: 'to-locale-date-time-string',
    pattern: /\.toLocale(?:Date|Time)String\s*\(/g,
    why: 'reads the browser zone: use `formatParis(value, pattern)`',
  },
  {
    id: 'intl-date-time-format',
    pattern: /\bIntl\s*\.\s*DateTimeFormat\b/g,
    why: 'a date formatter outside the gate: use `formatParis(value, pattern)`',
  },
  {
    id: 'angular-date-api',
    pattern:
      /\bDATE_PIPE_DEFAULT_OPTIONS\b|\bDatePipe\b|import\s*\{[^}]*\bformatDate\b[^}]*\}\s*from\s*'@angular\/common'/g,
    why: 'Angular date API with a browser or fixed-offset zone: use the Paris gate',
  },
  {
    id: 'local-calendar-field',
    pattern:
      /\.(?:get|set)(?:FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds)\s*\(|\.getDay\s*\(|\.getTimezoneOffset\s*\(/g,
    why: 'a calendar field in the browser zone: use `formatParis(value, pattern)`',
  },
  {
    id: 'utc-day-from-iso-string',
    pattern:
      /toISOString\s*\(\s*\)\s*\.\s*(?:slice|substring|substr|split)\s*\(/g,
    why: "the UTC day is not the Paris day: use `formatParis(value, 'yyyy-MM-dd')`",
  },
  {
    id: 'raw-timestamp-interpolation',
    pattern: /\{\{\s*[A-Za-z_][\w.!?()]*?(?:At|[tT]imestamp)(?:\(\))?\s*\}\}/g,
    why: 'a raw ISO instant shows the UTC wall-clock: pipe it through `| parisDate`',
    htmlOnly: true,
  },
];

const TO_LOCALE_STRING = /([\w.!?()[\]]+)\.toLocaleString\s*\(/g;

export interface Violation {
  file: string;
  line: number;
  rule: string;
  text: string;
}

/** The violations of one source file ([file] relative to the repository root, `/` separators). */
export function scanSource(
  file: string,
  content: string,
  usedAllowances?: Set<string>,
): Violation[] {
  const violations: Violation[] = [];
  const isHtml = file.endsWith('.html');
  const allowed = NUMBER_TO_LOCALE_STRING[file] ?? [];
  content.split(/\r?\n/).forEach((text, index) => {
    for (const rule of RULES) {
      if (rule.htmlOnly && !isHtml) continue;
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(text)) {
        violations.push({
          file,
          line: index + 1,
          rule: rule.id,
          text: text.trim(),
        });
      }
    }
    TO_LOCALE_STRING.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TO_LOCALE_STRING.exec(text)) !== null) {
      const receiver = m[1];
      if (allowed.includes(receiver)) {
        usedAllowances?.add(`${file}::${receiver}`);
      } else {
        violations.push({
          file,
          line: index + 1,
          rule: 'to-locale-string',
          text: text.trim(),
        });
      }
    }
  });
  return violations;
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...sourceFiles(full));
    } else if (/\.(ts|html)$/.test(entry) && !entry.endsWith('.spec.ts')) {
      found.push(full);
    }
  }
  return found;
}

function scanRepository(): {
  violations: Violation[];
  scanned: number;
  used: Set<string>;
} {
  const used = new Set<string>();
  const violations: Violation[] = [];
  let scanned = 0;
  for (const top of ['apps', 'libs']) {
    for (const full of sourceFiles(join(REPO_ROOT, top))) {
      const file = relative(REPO_ROOT, full).split(sep).join('/');
      if (file.startsWith(GATE_DIR)) continue;
      scanned++;
      violations.push(...scanSource(file, readFileSync(full, 'utf8'), used));
    }
  }
  return { violations, scanned, used };
}

describe('structure guard — no date read in the browser timezone (apps/ and libs/)', () => {
  it('finds the repository sources', () => {
    const { scanned } = scanRepository();
    expect(scanned).toBeGreaterThan(300);
  });

  it('has no `| date`, toLocale*String, Intl.DateTimeFormat, DatePipe, local calendar field or raw instant outside the Paris gate', () => {
    const { violations } = scanRepository();
    expect(
      violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.text}`),
    ).toEqual([]);
  });

  it('keeps the number allowlist exact (no stale entry)', () => {
    const { used } = scanRepository();
    const expected = Object.entries(NUMBER_TO_LOCALE_STRING).flatMap(
      ([file, receivers]) => receivers.map((r) => `${file}::${r}`),
    );
    expect(expected.filter((e) => !used.has(e))).toEqual([]);
  });
});

describe('structure guard — self-test (each rule catches its form, the gate forms pass)', () => {
  const html = 'apps/x/src/app/pages/p/p.page.html';
  const ts = 'apps/x/src/app/pages/p/p.page.ts';
  const rulesOf = (file: string, text: string) =>
    scanSource(file, text).map((v) => v.rule);

  it('catches the Angular date pipe in every spelling', () => {
    expect(
      rulesOf(html, "{{ row.createdAt | date: 'yyyy-MM-dd HH:mm' }}"),
    ).toEqual(['date-pipe']);
    expect(rulesOf(html, "{{ row.createdAt | date:'medium' }}")).toEqual([
      'date-pipe',
    ]);
    expect(rulesOf(html, '{{ row.createdAt | date }}')).toEqual(['date-pipe']);
    expect(rulesOf(html, "{{ a ? (a | date: 'HH:mm') : '--' }}")).toEqual([
      'date-pipe',
    ]);
    expect(rulesOf(ts, "template: `{{ d | date:'short' }}`")).toEqual([
      'date-pipe',
    ]);
  });

  it('catches toLocale*String on dates and on any receiver outside the number allowlist', () => {
    expect(rulesOf(ts, 'new Date().toLocaleTimeString()')).toEqual([
      'to-locale-date-time-string',
    ]);
    expect(rulesOf(ts, "d.toLocaleDateString('en-US')")).toEqual([
      'to-locale-date-time-string',
    ]);
    expect(rulesOf(ts, "new Date(iso).toLocaleString('en-GB')")).toEqual([
      'to-locale-string',
    ]);
    expect(
      rulesOf(
        'apps/erbu-admin-map/src/app/pages/auth-management/tabs/diagnostics.component.ts',
        'd.createdAt.toLocaleString()',
      ),
    ).toEqual(['to-locale-string']);
  });

  it('lets the justified number receivers through, in their own file only', () => {
    const file =
      'apps/erbu-admin-map/src/app/pages/auth-management/tabs/diagnostics.component.ts';
    expect(
      rulesOf(file, "value: d.totalUsers.toLocaleString(), icon: 'people'"),
    ).toEqual([]);
    expect(
      rulesOf(ts, "value: d.totalUsers.toLocaleString(), icon: 'people'"),
    ).toEqual(['to-locale-string']);
  });

  it('catches Intl.DateTimeFormat, DatePipe, DATE_PIPE_DEFAULT_OPTIONS and formatDate from @angular/common', () => {
    expect(
      rulesOf(ts, "new Intl.DateTimeFormat('fr-FR', { hour: '2-digit' })"),
    ).toEqual(['intl-date-time-format']);
    expect(
      rulesOf(ts, "import { CommonModule, DatePipe } from '@angular/common';"),
    ).toEqual(['angular-date-api']);
    expect(
      rulesOf(
        ts,
        "{ provide: DATE_PIPE_DEFAULT_OPTIONS, useValue: { timezone: 'Europe/Paris' } }",
      ),
    ).toEqual(['angular-date-api']);
    expect(
      rulesOf(ts, "import { formatDate } from '@angular/common';"),
    ).toEqual(['angular-date-api']);
  });

  it('catches local calendar fields and the UTC day cut from an ISO string', () => {
    expect(rulesOf(ts, 'const h = new Date().getHours();')).toEqual([
      'local-calendar-field',
    ]);
    expect(rulesOf(ts, 'now.setMinutes(now.getMinutes() + 30);')).toEqual([
      'local-calendar-field',
    ]);
    expect(rulesOf(ts, 'd.getDay() === 0')).toEqual(['local-calendar-field']);
    expect(rulesOf(ts, 'new Date().getTimezoneOffset()')).toEqual([
      'local-calendar-field',
    ]);
    expect(rulesOf(ts, "new Date().toISOString().split('T')[0]")).toEqual([
      'utc-day-from-iso-string',
    ]);
    expect(rulesOf(ts, 'new Date().toISOString().slice(0, 10)')).toEqual([
      'utc-day-from-iso-string',
    ]);
    expect(rulesOf(ts, 'getUTCHours(); toISOString()')).toEqual([]);
  });

  it('catches a raw instant interpolated in a template, not one piped through the gate', () => {
    expect(rulesOf(html, '<td>{{ trip.requestedAt }}</td>')).toEqual([
      'raw-timestamp-interpolation',
    ]);
    expect(rulesOf(html, '<span>{{ event.timestamp }}</span>')).toEqual([
      'raw-timestamp-interpolation',
    ]);
    expect(rulesOf(html, '<span>{{ stats().lastUpdatedAt() }}</span>')).toEqual(
      ['raw-timestamp-interpolation'],
    );
    expect(
      rulesOf(
        html,
        "<td>{{ trip.requestedAt | parisDate: 'yyyy-MM-dd HH:mm:ss' }}</td>",
      ),
    ).toEqual([]);
  });

  it('accepts the gate forms', () => {
    expect(
      rulesOf(html, "{{ row.createdAt | parisDate: 'yyyy-MM-dd HH:mm' }}"),
    ).toEqual([]);
    expect(
      rulesOf(html, "{{ c.lastAuditAt | parisDate:'mediumDate' }}"),
    ).toEqual([]);
    expect(
      rulesOf(ts, "this.lastUpdated.set(formatParis(new Date(), 'HH:mm:ss'));"),
    ).toEqual([]);
    expect(rulesOf(html, '{{ dateRange | json }}')).toEqual([]);
  });
});
