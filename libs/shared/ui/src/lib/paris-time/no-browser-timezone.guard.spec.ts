import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import {
  NUMBER_TO_LOCALE_STRING,
  scanSource,
  Violation,
} from './no-browser-timezone.guard';

/**
 * Structure guard (DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001), rules in
 * `no-browser-timezone.guard.ts`. Scans every `.ts` / `.html` of `apps/` and `libs/`
 * except the gate folder and the spec files (which quote the forbidden forms on purpose).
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

  it('has no date shown in the browser zone or raw (ISO / UTC) outside the Paris gate', () => {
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

  it('catches the Angular date pipe in every spelling, also split over lines', () => {
    expect(
      rulesOf(html, "{{ row.createdAt | date: 'yyyy-MM-dd HH:mm' }}"),
    ).toEqual(['date-pipe', 'raw-date-display']);
    expect(rulesOf(html, "{{ row.createdAt | date:'medium' }}")).toContain(
      'date-pipe',
    );
    expect(rulesOf(html, '{{ row.createdAt | date }}')).toContain('date-pipe');
    expect(rulesOf(html, "{{ a ? (a | date: 'HH:mm') : '--' }}")).toEqual([
      'date-pipe',
    ]);
    expect(rulesOf(ts, "template: `{{ d | date:'short' }}`")).toEqual([
      'date-pipe',
    ]);
    expect(rulesOf(html, "{{ row.createdAt\n   | date:'short' }}")).toContain(
      'date-pipe',
    );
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

  it('no generic receiver in the number allowlist: `value` reused for a Date is caught', () => {
    expect(
      rulesOf(
        'apps/erbu-admin-map/src/app/pages/payment-monitor/payment-monitor.page.ts',
        'const value = new Date(iso); return value.toLocaleString();',
      ),
    ).toEqual(['to-locale-string']);
    const receivers = Object.values(NUMBER_TO_LOCALE_STRING).flat();
    expect(receivers.filter((r) => !r.includes('.'))).toEqual([]);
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

  it('catches a Date turned into text: toString, toDateString, toTimeString, toUTCString, ${…}, String(…), concatenation, Date()', () => {
    expect(rulesOf(ts, 'label = new Date(iso).toString();')).toEqual([
      'date-as-text',
    ]);
    expect(
      rulesOf(ts, 'label = new Date(Number(n) / 1e6).toString();'),
    ).toEqual(['date-as-text']);
    expect(rulesOf(ts, 'label = d.toTimeString();')).toEqual(['date-as-text']);
    expect(rulesOf(ts, 'label = d.toDateString();')).toEqual(['date-as-text']);
    expect(rulesOf(ts, 'label = d.toUTCString();')).toEqual(['date-as-text']);
    expect(rulesOf(ts, 'label = `${new Date()}`;')).toEqual(['date-as-text']);
    expect(rulesOf(ts, 'label = String(new Date(ms));')).toEqual([
      'date-as-text',
    ]);
    expect(rulesOf(ts, "label = 'at ' + new Date();")).toEqual([
      'date-as-text',
    ]);
    expect(rulesOf(ts, 'label = Date();')).toEqual(['date-as-text']);
    expect(
      rulesOf(ts, 'const t = new Date(); const n = Date.now(); x.toString();'),
    ).toEqual([]);
  });

  it('catches Intl.DateTimeFormat and the Angular date API, multi-line and namespace imports included', () => {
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
    expect(
      rulesOf(
        ts,
        "import {\n  CommonModule,\n  formatDate,\n} from '@angular/common';",
      ),
    ).toEqual(['angular-date-api']);
    expect(
      rulesOf(
        ts,
        "import * as ng from '@angular/common';\nconst s = ng.formatDate(d, 'short', 'en-US');",
      ),
    ).toEqual(['angular-date-api', 'angular-date-api']);
    expect(rulesOf(ts, 'return this.formatDate(row.createdAt);')).toEqual([]);
    expect(
      rulesOf(
        ts,
        "import { CommonModule, formatNumber } from '@angular/common';",
      ),
    ).toEqual([]);
  });

  it('catches calendar fields (local and UTC) and the UTC day cut from an ISO string', () => {
    expect(rulesOf(ts, 'const h = new Date().getHours();')).toEqual([
      'calendar-field',
    ]);
    expect(rulesOf(ts, 'now.setMinutes(now.getMinutes() + 30);')).toEqual([
      'calendar-field',
      'calendar-field',
    ]);
    expect(rulesOf(ts, 'd.getDay() === 0')).toEqual(['calendar-field']);
    expect(rulesOf(ts, 'new Date().getTimezoneOffset()')).toEqual([
      'calendar-field',
    ]);
    expect(rulesOf(ts, 'const h = d.getUTCHours();')).toEqual([
      'calendar-field',
    ]);
    expect(rulesOf(ts, "new Date().toISOString().split('T')[0]")).toEqual([
      'utc-day-from-iso-string',
    ]);
    expect(rulesOf(ts, 'new Date().toISOString().slice(0, 10)')).toEqual([
      'utc-day-from-iso-string',
    ]);
    expect(
      rulesOf(ts, 'body.at = new Date().toISOString(); d.getTime();'),
    ).toEqual([]);
  });

  it('catches an instant displayed raw: alone, behind ?? or ||, in a ternary branch, concatenated, piped elsewhere', () => {
    expect(rulesOf(html, '<td>{{ trip.requestedAt }}</td>')).toEqual([
      'raw-date-display',
    ]);
    expect(
      rulesOf(html, "<td>{{ ban.expiresAt ?? 'Permanent' }}</td>"),
    ).toEqual(['raw-date-display']);
    expect(rulesOf(html, "<td>{{ user.lastLoginAt || '--' }}</td>")).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, "<td>{{ ok ? row.startedAt : '--' }}</td>")).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, "<td>{{ ok ? '--' : row.startedAt }}</td>")).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, "<p>{{ 'Since ' + user.createdAt }}</p>")).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, '<td>{{ row.createdAt | slice:0:10 }}</td>')).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, '<span>{{ event.timestamp }}</span>')).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, '<span>{{ stats().lastUpdatedAt() }}</span>')).toEqual(
      ['raw-date-display'],
    );
    expect(
      rulesOf(html, '<span>{{ svc.selectedJob()!.createdAt }}</span>'),
    ).toEqual(['raw-date-display']);
    expect(rulesOf(html, '<span>{{ node.lastSeen }}</span>')).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, 'locked until {{ user.lockedUntil }}')).toEqual([
      'raw-date-display',
    ]);
    expect(rulesOf(html, '{{ rule.validFrom }}')).toEqual(['raw-date-display']);
    expect(rulesOf(html, '{{ row.createdAt\n }}')).toEqual([
      'raw-date-display',
    ]);
  });

  it('catches an instant displayed raw in an inline template of a .ts component', () => {
    expect(rulesOf(ts, 'template: `<td>{{ row.createdAt }}</td>`')).toEqual([
      'raw-date-display',
    ]);
    expect(
      rulesOf(ts, "template: `<td>{{ row.createdAt ?? '--' }}</td>`"),
    ).toEqual(['raw-date-display']);
  });

  it('accepts the gate forms and the non-display uses of an instant', () => {
    expect(
      rulesOf(html, "{{ row.createdAt | parisDate: 'yyyy-MM-dd HH:mm' }}"),
    ).toEqual([]);
    expect(
      rulesOf(html, "{{ c.lastAuditAt | parisDate:'mediumDate' }}"),
    ).toEqual([]);
    expect(
      rulesOf(
        html,
        "{{ (ban.expiresAt | parisDate: 'yyyy-MM-dd HH:mm:ss') ?? 'Permanent' }}",
      ),
    ).toEqual([]);
    expect(
      rulesOf(
        html,
        "{{ x.lastRunAt ? (x.lastRunAt | parisDate: 'HH:mm') : 'Never' }}",
      ),
    ).toEqual([]);
    expect(rulesOf(html, '{{ formatDate(backup.createdAt) }}')).toEqual([]);
    expect(
      rulesOf(html, "{{ sortBy === 'createdAt' ? 'asc' : 'desc' }}"),
    ).toEqual([]);
    expect(rulesOf(html, '{{ timestamps.length }} points')).toEqual([]);
    expect(
      rulesOf(ts, "this.lastUpdated.set(formatParis(new Date(), 'HH:mm:ss'));"),
    ).toEqual([]);
    expect(rulesOf(html, '{{ dateRange | json }}')).toEqual([]);
  });

  it('catches an ECharts time axis left in the browser zone, accepts it in UTC fed by parisChartTime', () => {
    expect(rulesOf(ts, "xAxis: { type: 'time' },")).toEqual([
      'echarts-time-axis-browser-zone',
    ]);
    expect(rulesOf(ts, "useUTC: true,\nxAxis: { type: 'time' },")).toEqual([]);
    expect(rulesOf(ts, "xAxis: { type: 'category' },")).toEqual([]);
  });
});
