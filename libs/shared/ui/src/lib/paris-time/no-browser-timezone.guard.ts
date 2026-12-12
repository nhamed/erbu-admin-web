/**
 * Rules of the structure guard (DEV-DEFECT-20261204-ADMINWEB-DATES-BROWSER-TIMEZONE-001):
 * no date or hour of the admin web is read in the browser's timezone, and no
 * instant is shown raw (ISO text = the UTC clock). Every display goes through the
 * Europe/Paris gate (`paris-time.ts`: `formatParis`, `| parisDate`,
 * `parisChartTime`). Pure text scanning, used by
 * `no-browser-timezone.guard.spec.ts` over every `.ts` / `.html` of `apps/` and
 * `libs/` (this folder excepted: it holds the gate and quotes the forbidden forms).
 * Not exported by the library index: test tooling only.
 *
 * Limits (relecture, N3): a `Date` variable stringified by name (`d.toString()`,
 * `` `${d}` ``) and a category chart axis fed with raw ISO text are not
 * recognisable without types; reviewers refuse them.
 */

/**
 * `toLocaleString()` on a NUMBER (thousands separator of a count or an amount)
 * reads no clock: the only justified exception. Key = file, value = the exact
 * receivers, each a property typed `number` in its model (no generic name such
 * as `value`, which could hold a `Date` in the same file). A stale entry fails
 * the guard too.
 */
export const NUMBER_TO_LOCALE_STRING: Readonly<
  Record<string, readonly string[]>
> = {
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
  'apps/erbu-admin-map/src/app/pages/pricing-management/pricing-management.page.html':
    ['test.totalTrips'],
  'apps/erbu-admin-map/src/app/pages/services-dashboard/services-dashboard.page.ts':
    ['p.totalRequests'],
  'apps/erbu-admin-map/src/app/pages/trip-management/trip-management.page.html':
    ['s.totalTrips', 's.completedTrips', 's.totalRevenue'],
};

export interface Violation {
  file: string;
  line: number;
  rule: string;
  text: string;
}

interface Rule {
  id: string;
  pattern: RegExp; // global; matched against the WHOLE file (multi-line forms included)
  why: string;
}

const RULES: readonly Rule[] = [
  {
    id: 'date-pipe',
    pattern: /\|\s*date\b(?=\s*(?::|\)|\}\}|\||$))/gm,
    why: 'Angular `date` pipe reads the browser zone (an IANA `timezone` is ignored): use `| parisDate`',
  },
  {
    id: 'to-locale-date-time-string',
    pattern: /\.toLocale(?:Date|Time)String\s*\(/g,
    why: 'reads the browser zone: use `formatParis(value, pattern)`',
  },
  {
    id: 'date-as-text',
    pattern: new RegExp(
      [
        /\.to(?:Date|Time|UTC|GMT)String\s*\(/.source, // browser zone or UTC text
        /\bnew\s+Date\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*\.\s*toString\s*\(/
          .source,
        /\$\{\s*new\s+Date\b/.source, // `${new Date(…)}`
        /\bString\s*\(\s*new\s+Date\b/.source,
        /['"`]\s*\+\s*new\s+Date\b/.source, // 'text' + new Date()
        /(?<![\w$.]|new\s)Date\s*\(\s*\)/.source, // Date() called without new = local text
      ].join('|'),
      'g',
    ),
    why: 'a Date turned into text reads the browser zone (or UTC): use `formatParis(value, pattern)`',
  },
  {
    id: 'intl-date-time-format',
    pattern: /\bIntl\s*\.\s*DateTimeFormat\b/g,
    why: 'a date formatter outside the gate: use `formatParis(value, pattern)`',
  },
  {
    id: 'angular-date-api',
    pattern: new RegExp(
      [
        /\bDATE_PIPE_DEFAULT_OPTIONS\b/.source,
        /\bDatePipe\b/.source,
        /import\s*(?:type\s*)?\{[^}]*\bformatDate\b[^}]*\}\s*from\s*['"]@angular\/common['"]/
          .source, // multi-line too
        /import\s*\*\s*as\s+[\w$]+\s+from\s*['"]@angular\/common['"]/.source, // ng.formatDate(…)
        /(?<![\w$.])(?!this\b)[A-Za-z_$][\w$]*\s*\.\s*formatDate\s*\(/.source,
      ].join('|'),
      'g',
    ),
    why: 'Angular date API with a browser or fixed-offset zone: use the Paris gate',
  },
  {
    id: 'calendar-field',
    pattern:
      /\.(?:get|set)(?:UTC)?(?:FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds)\s*\(|\.get(?:UTC)?Day\s*\(|\.getTimezoneOffset\s*\(/g,
    why: 'a calendar field in the browser zone (or UTC): use `formatParis(value, pattern)`',
  },
  {
    id: 'utc-day-from-iso-string',
    pattern:
      /toISOString\s*\(\s*\)\s*\.\s*(?:slice|substring|substr|split)\s*\(/g,
    why: "the UTC day is not the Paris day: use `formatParis(value, 'yyyy-MM-dd')`",
  },
];

/** A field that holds an instant, by its name (models of the admin web). */
const DATE_NAME =
  /(?<![\w$'"`])(?:[A-Za-z_$][\w$]*?(?:At|Timestamp|Until|[a-z]From|LastSeen|Heartbeat)|timestamp|lastSeen|mtime)(?![\w$'"`])/g;
const INTERPOLATION = /\{\{([\s\S]*?)\}\}/g;
const TO_LOCALE_STRING = /([\w.!?()[\]]+)\.toLocaleString\s*\(/g;

function lineOf(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (content.charCodeAt(i) === 10) line++;
  return line;
}

function lineText(content: string, index: number): string {
  const start = content.lastIndexOf('\n', index - 1) + 1;
  const end = content.indexOf('\n', index);
  return content.slice(start, end === -1 ? content.length : end).trim();
}

/**
 * True when the date token ending at [end] in the interpolation [expr] is
 * DISPLAYED as it is: alone, behind a fallback (`??`, `||`), in a ternary
 * branch, concatenated, or through another pipe than `parisDate`. A token used
 * as a condition (`x.at ? … : …`), a call argument or a comparison is not.
 */
function isDisplayedRaw(expr: string, start: number, end: number): boolean {
  let after = expr.slice(end);
  after = after.replace(/^(?:\s*\(\s*\)|\s*!(?!=))*/, '').trimStart();
  if (after === '' || after.startsWith('??') || after.startsWith('||'))
    return true;
  if (after.startsWith(':') || after.startsWith('+')) return true;
  if (after.startsWith('|')) return !/^\|\s*parisDate\b/.test(after);
  // the path in front of the token (`svc.selected()!.`, `row?.`) then what precedes it
  const before = expr
    .slice(0, start)
    .replace(/(?:[\w$]+(?:\s*\(\s*\))?\s*!?\s*\??\.)*$/, '')
    .trimEnd();
  return before.endsWith('+');
}

/** The violations of one source file ([file] relative to the repository root, `/` separators). */
export function scanSource(
  file: string,
  content: string,
  usedAllowances?: Set<string>,
): Violation[] {
  const violations: Violation[] = [];
  const push = (rule: string, index: number) =>
    violations.push({
      file,
      line: lineOf(content, index),
      rule,
      text: lineText(content, index),
    });

  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(content)) !== null) {
      push(rule.id, m.index);
      if (m[0].length === 0) rule.pattern.lastIndex++;
    }
  }

  // Instants shown raw in a template ({{ … }} of an .html or of an inline .ts template).
  INTERPOLATION.lastIndex = 0;
  let interp: RegExpExecArray | null;
  while ((interp = INTERPOLATION.exec(content)) !== null) {
    const expr = interp[1];
    const exprStart = interp.index + 2;
    DATE_NAME.lastIndex = 0;
    let token: RegExpExecArray | null;
    while ((token = DATE_NAME.exec(expr)) !== null) {
      if (isDisplayedRaw(expr, token.index, token.index + token[0].length)) {
        push('raw-date-display', exprStart + token.index);
      }
    }
  }

  // ECharts time axis: ticks follow the browser zone unless the chart is in UTC
  // and fed with the Paris wall-clock (`parisChartTime`).
  const timeAxis = /type\s*:\s*['"]time['"]/.exec(content);
  if (timeAxis && !/useUTC\s*:\s*true/.test(content))
    push('echarts-time-axis-browser-zone', timeAxis.index);

  const allowed = NUMBER_TO_LOCALE_STRING[file] ?? [];
  TO_LOCALE_STRING.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TO_LOCALE_STRING.exec(content)) !== null) {
    const receiver = m[1];
    if (allowed.includes(receiver)) usedAllowances?.add(`${file}::${receiver}`);
    else push('to-locale-string', m.index);
  }
  return violations;
}
