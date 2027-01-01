import {
  CURRENT_PARSER_VERSION,
  DailyPerformanceRow,
  DirectoryPublisher,
  LinkedSheet,
  MonthlySummaryRow,
  PublisherMonthlyRow,
  TabInspection,
} from '../types/affiliate';

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const IGNORED_WORKBOOK_TABS = [
  'how this workbook works',
  'instructions',
  'readme',
  'top 5 per month',
  'top 10 all-time',
  'top 10 all time',
  'watchlist',
  'watch list',
  'publisher trend',
  'trend',
];

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{20,80}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function hasToken(text: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
}

export function inferMetaFromTitle(title: string): {
  network?: string;
  region?: string;
  currency?: string;
} {
  const t = title.toLowerCase();
  let network: string | undefined;
  let region: string | undefined;
  let currency: string | undefined;

  if (t.includes('awin')) network = 'AWIN';
  else if (t.includes('impact')) network = 'Impact';
  else if (hasToken(t, 'cj') || t.includes('commission junction'))
    network = 'CJ Affiliate';
  else if (t.includes('rakuten')) network = 'Rakuten';
  else if (t.includes('shareasale')) network = 'ShareASale';
  else if (t.includes('partnerstack')) network = 'PartnerStack';

  if (hasToken(t, 'pl') || t.includes('poland') || hasToken(t, 'pln')) {
    region = 'PL';
    currency = 'PLN';
  } else if (hasToken(t, 'ro') || t.includes('romania')) {
    region = 'RO';
    currency = '€';
  } else if (
    hasToken(t, 'us') ||
    hasToken(t, 'usa') ||
    t.includes('united states') ||
    hasToken(t, 'usd')
  ) {
    region = 'US';
    currency = '$';
  } else if (
    hasToken(t, 'uk') ||
    hasToken(t, 'gb') ||
    t.includes('united kingdom') ||
    hasToken(t, 'gbp')
  ) {
    region = 'UK';
    currency = '£';
  } else if (
    hasToken(t, 'de') ||
    t.includes('germany') ||
    t.includes('dach') ||
    t.includes('11684')
  ) {
    region = 'DE';
    currency = '€';
  } else if (hasToken(t, 'it') || t.includes('italy')) {
    region = 'IT';
    currency = '€';
  } else if (hasToken(t, 'fr') || t.includes('france')) {
    region = 'FR';
    currency = '€';
  } else if (hasToken(t, 'ca') || t.includes('canada')) {
    region = 'CA';
    currency = 'C$';
  } else if (hasToken(t, 'eu') || t.includes('europe') || hasToken(t, 'eur')) {
    region = 'EU';
    currency = '€';
  }

  return { network, region, currency };
}

export function parseNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;
  let str = String(raw).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'n/a') {
    return 0;
  }

  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1);
  }
  if (str.startsWith('-')) {
    negative = true;
    str = str.slice(1);
  }

  let cleaned = str.replace(/[^0-9.,]/g, '');
  if (!cleaned) return 0;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // European format e.g. 1.234,56
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US format e.g. 1,234.56
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Only comma present: treat as decimal if exactly 1-2 trailing digits (e.g. 12,50), else thousands separator (e.g. 1,234)
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const val = parseFloat(cleaned);
  if (!Number.isFinite(val)) return 0;
  return negative ? -val : val;
}

export function parsePercentage(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str || str === '-' || str === '--') return null;
  const hasPercentSign = str.includes('%');
  const num = parseNumber(str);
  if (!hasPercentSign && typeof raw === 'number' && Math.abs(raw) <= 2 && raw !== 0) {
    return Number((raw * 100).toFixed(1));
  }
  if (!hasPercentSign && Math.abs(num) > 0 && Math.abs(num) <= 1.5 && str.includes('.')) {
    return Number((num * 100).toFixed(1));
  }
  return num;
}

export function parseMonthInfo(
  raw: string
): { monthKey: string; monthLabel: string } | null {
  const s = raw.trim().replace(/(?:T|\s+)\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i, '').trim();
  if (!s) return null;

  // Handle Google Sheets / Excel numeric serial dates (e.g. 45658 -> Jan 2025)
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 35000 && serial <= 65000) {
      const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      if (y >= 2015 && y <= 2040 && m >= 1 && m <= 12) {
        return {
          monthKey: `${y}-${String(m).padStart(2, '0')}`,
          monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
        };
      }
    }
  }

  // YYYY-MM, YYYY_MM, or YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})[-/_](\d{1,2})(?:[-/_]\d{1,2})?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    if (y >= 2015 && y <= 2040 && m >= 1 && m <= 12) {
      return {
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
  }

  // MM/YYYY or M-YYYY
  const mdyMatch = s.match(/^(\d{1,2})[-/_](\d{4})$/);
  if (mdyMatch) {
    const m = Number(mdyMatch[1]);
    const y = Number(mdyMatch[2]);
    if (y >= 2015 && y <= 2040 && m >= 1 && m <= 12) {
      return {
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
  }

  // M/YY or MM/YY (e.g. 01/26 -> Jan 2026)
  const myyMatch = s.match(/^(\d{1,2})[-/_](\d{2})$/);
  if (myyMatch) {
    const m = Number(myyMatch[1]);
    const y = 2000 + Number(myyMatch[2]);
    if (y >= 2020 && y <= 2035 && m >= 1 && m <= 12) {
      return {
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY (with 4-digit year): if first > 12 it's DD/MM, else MM/DD
  const fullSlashMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (fullSlashMatch) {
    const a = Number(fullSlashMatch[1]);
    const b = Number(fullSlashMatch[2]);
    const y = Number(fullSlashMatch[3]);
    const m = a > 12 ? b : a;
    if (y >= 2015 && y <= 2040 && m >= 1 && m <= 12) {
      return {
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
  }

  // Reject pure numbers or currencies that aren't structured dates
  if (/^[\d.,$€£\s-]+$/.test(s)) return null;

  // Explicit DD-MMM without a year (e.g. "24-Jun" or "24 Jun") -> NOT a year 2024; ignore ambiguous day-only strings
  if (/^\d{1,2}[-/\s_]+[a-zA-Z]{3,9}$/.test(s)) {
    return null;
  }

  // Split joined MonthYear tokens like "Jan2026" or "January2026"
  const expanded = s.replace(/([a-zA-Z])(\d{2,4})\b/g, '$1 $2').replace(/(\d{4})([a-zA-Z])/g, '$1 $2');
  const normalized = expanded.toLowerCase().replace(/,/g, ' ');
  const tokens = normalized
    .replace(/[-/_]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let foundMonth: number | null = null;
  let foundMonthIdx = -1;
  let foundYear: number | null = null;

  tokens.forEach((rawTok, idx) => {
    const cleanTok = rawTok.replace(/^['’]/, '');
    if (MONTH_MAP[cleanTok] && foundMonth === null) {
      foundMonth = MONTH_MAP[cleanTok];
      foundMonthIdx = idx;
    } else if (/^\d{4}$/.test(cleanTok)) {
      const y = Number(cleanTok);
      if (y >= 2015 && y <= 2040) foundYear = y;
    } else if (
      (/^['’]\d{2}$/.test(rawTok) ||
        (foundMonthIdx !== -1 && idx > foundMonthIdx && /^\d{2}$/.test(cleanTok)))
    ) {
      const y = 2000 + Number(cleanTok);
      if (y >= 2020 && y <= 2035) foundYear = y;
    }
  });

  if (foundMonth !== null) {
    const year = foundYear ?? new Date().getFullYear();
    return {
      monthKey: `${year}-${String(foundMonth).padStart(2, '0')}`,
      monthLabel: `${MONTH_NAMES[foundMonth - 1]} ${year}`,
    };
  }

  return null;
}

export function parseJoinDateMonth(
  raw?: string
): { monthKey: string; monthLabel: string } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // Handle Google Sheets / Excel numeric serial dates (e.g. 44927..50000 -> ~2023..2036)
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial >= 35000 && serial <= 65000) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86400000;
      const d = new Date(utcMs);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      if (y >= 2010 && y <= 2040 && m >= 1 && m <= 12) {
        return {
          monthKey: `${y}-${String(m).padStart(2, '0')}`,
          monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
        };
      }
    }
  }

  // DD/MM/YY or MM/DD/YY (2-digit year)
  const shortSlashMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})$/);
  if (shortSlashMatch) {
    const a = Number(shortSlashMatch[1]);
    const b = Number(shortSlashMatch[2]);
    const y = 2000 + Number(shortSlashMatch[3]);
    const m = a > 12 ? b : a;
    if (y >= 2015 && y <= 2040 && m >= 1 && m <= 12) {
      return {
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        monthLabel: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
  }

  return parseMonthInfo(s);
}

export function parseExactDateIso(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw)
    .trim()
    .replace(
      /(?:T|\s+)\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i,
      ''
    )
    .trim();
  if (!str) return null;

  const fmt = (y: number, m: number, d: number): string | null => {
    if (y < 2010 || y > 2040 || m < 1 || m > 12 || d < 1 || d > 31) {
      return null;
    }
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      return null;
    }
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  const expandYy = (rawYear: string): number => {
    const n = Number(rawYear);
    return rawYear.length === 2 ? (n >= 70 ? 1900 + n : 2000 + n) : n;
  };

  // Excel/Google Sheets numeric serial date
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    const serial = Math.floor(Number(str));
    if (serial >= 35000 && serial <= 65000) {
      const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return fmt(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    return fmt(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  // DD/MM/YYYY, MM/DD/YYYY, DD/MM/YY, or MM/DD/YY
  const slash = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = expandYy(slash[3]);
    // If first > 12 it is definitely DD/MM; otherwise assume MM/DD unless b > 12
    const m = a > 12 ? b : b > 12 ? a : a;
    const d = a > 12 ? a : b > 12 ? b : b;
    return fmt(y, m, d);
  }

  // DD-MMM-YYYY, DD MMM YYYY, or DD-MMM-YY (e.g. 27-Nov-2026, 12-Nov-26)
  const dmy = str.match(/^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s,/.-]+['’]?(\d{2}|\d{4})$/);
  if (dmy) {
    const m = MONTH_MAP[dmy[2].toLowerCase()];
    if (m) return fmt(expandYy(dmy[3]), m, Number(dmy[1]));
  }

  // MMM DD, YYYY or MMM DD, YY (e.g. Nov 27, 2026, Nov 12, 26)
  const mdy = str.match(/^([A-Za-z]+)[\s/.-]+(\d{1,2})[\s,/.-]+['’]?(\d{2}|\d{4})$/);
  if (mdy) {
    const m = MONTH_MAP[mdy[1].toLowerCase()];
    if (m) return fmt(expandYy(mdy[3]), m, Number(mdy[2]));
  }

  return null;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findHeaderRowIndex(rows: string[][], candidates: string[]): number {
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    const normalized = row.map((c) => normalizeHeader(String(c ?? '')));
    const nonEmptyCount = normalized.filter(Boolean).length;
    if (nonEmptyCount < 2) continue;

    const matchedCols = new Set<number>();
    for (let colIdx = 0; colIdx < normalized.length; colIdx++) {
      const cell = normalized[colIdx];
      if (!cell || cell.length > 55) continue;
      if (candidates.some((cand) => cell === cand || cell.includes(cand))) {
        matchedCols.add(colIdx);
      }
    }
    if (matchedCols.size >= 2) return i;
  }
  return -1;
}

function findColumnIndex(
  headers: string[],
  exactAliases: string[],
  partialAliases: string[] = [],
  excludeTerms: string[] = [],
  excludeIndices: Set<number> = new Set()
): number {
  const norm = headers.map((h) => normalizeHeader(h));
  const rawLower = headers.map((h) => String(h ?? '').toLowerCase());
  const isExcluded = (h: string, idx: number) => {
    if (excludeIndices.has(idx)) return true;
    const raw = rawLower[idx] || '';
    return excludeTerms.some((term) =>
      term === '%' ? raw.includes('%') : h.includes(term)
    );
  };

  for (const alias of exactAliases) {
    const idx = norm.findIndex((h, i) => !isExcluded(h, i) && h === alias);
    if (idx !== -1) return idx;
  }
  for (const alias of partialAliases) {
    const idx = norm.findIndex((h, i) => !isExcluded(h, i) && h.includes(alias));
    if (idx !== -1) return idx;
  }
  return -1;
}

function resolveSalesMetricsColumns(
  headers: string[],
  rows: string[][],
  startRowIdx: number
): {
  colRev: number;
  colComm: number;
  colClicks: number;
  colTx: number;
} {
  const used = new Set<number>();

  // 1. Commission column (prefer publisher commission over total/cj fee; Impact uses "Action Cost")
  const colComm = findColumnIndex(
    headers,
    [
      'pub commission',
      'publisher commission',
      'total commission',
      'commission',
      'action cost',
      'total cost',
      'payout',
    ],
    ['pub commission', 'publisher commission', 'commission', 'action cost', 'payout'],
    ['%', 'rate', 'share', 'change', 'pct', 'percent', 'epa', 'epc', 'cpc', 'aov', 'roas', 'roi', 'ratio'],
    used
  );
  if (colComm !== -1) used.add(colComm);

  // 2. Explicit Revenue / Sale Amount column (before checking ambiguous "sales")
  let colRev = findColumnIndex(
    headers,
    [
      'total revenue',
      'revenue',
      'total sale amount',
      'sale amount',
      'total sale amt',
      'sale amt',
      'total sales amount',
      'sales amount',
      'total sales amt',
      'sales amt',
      'total sales value',
      'sales value',
      'total sale value',
      'sale value',
      'total value',
      'confirmed value',
      'pending value',
      'total sales usd',
      'total sales eur',
      'total sales pln',
      'total sales gbp',
      'total sales cad',
      'total sales ron',
      'sales usd',
      'sales eur',
      'sales pln',
      'sales gbp',
      'sales cad',
      'sales ron',
      'gross sales',
      'net sales',
      'order amount',
      'order value',
      'gmv',
    ],
    [
      'total revenue',
      'revenue',
      'sale amount',
      'sales amount',
      'sale amt',
      'sales amt',
      'sale value',
      'sales value',
      'total value',
      'confirmed value',
      'sales usd',
      'sales eur',
      'sales pln',
      'sales gbp',
      'sales cad',
      'sales ron',
      'order amount',
      'order value',
      'gmv',
    ],
    [
      '%',
      'pct',
      'percent',
      'new',
      'old',
      'share',
      'change',
      'roas',
      'roi',
      'ratio',
      'commission',
      'payout',
      'cost',
      'fee',
      'click',
      'cpc',
      'epc',
      'aov',
      'id',
      'date',
      'status',
      'tracker',
    ],
    used
  );
  if (colRev !== -1) used.add(colRev);

  // 3. Explicit Transactions / Orders / Actions column
  let colTx = findColumnIndex(
    headers,
    [
      'transactions',
      'actions',
      'orders',
      'conversions',
      'total no of sales',
      'no of sales',
      'confirmed sales',
      'approved sales',
      'sales count',
      'total sales count',
      'total transactions',
      'total actions',
      'total orders',
      'qty',
    ],
    ['transaction', 'action', 'order', 'conversion', 'no of sales'],
    [
      '%',
      'pct',
      'percent',
      'cost',
      'rate',
      'amount',
      'value',
      'aov',
      'average',
      'earning',
      'revenue',
      'commission',
      'payout',
      'fee',
      'id',
      'date',
      'time',
      'status',
      'type',
      'tracker',
      'name',
      'click',
      'share',
      'change',
      'epc',
      'epa',
      'roas',
      'roi',
      'ratio',
    ],
    used
  );
  if (colTx !== -1) used.add(colTx);

  // 4. Resolve "Total Sales" vs "Sales" (in CJ, "Sales" = order count while "Sale Amount" or "Total Sales" = revenue!)
  const colExplicitTotalSales = findColumnIndex(
    headers,
    ['total sales'],
    [],
    ['%', 'pct', 'percent', 'new', 'old', 'with sales', 'commission', 'count', 'share', 'change'],
    used
  );
  const colBareSales = findColumnIndex(
    headers,
    ['sales'],
    [],
    ['%', 'pct', 'percent', 'new', 'old', 'with sales', 'commission', 'count', 'share', 'change', 'amount', 'value'],
    used
  );

  if (
    colExplicitTotalSales !== -1 &&
    colBareSales !== -1 &&
    colExplicitTotalSales !== colBareSales
  ) {
    if (colRev === -1) {
      colRev = colExplicitTotalSales;
      used.add(colRev);
    }
    if (colTx === -1) {
      colTx = colBareSales;
      used.add(colTx);
    }
  } else {
    const colAmbiguousSales =
      colExplicitTotalSales !== -1
        ? colExplicitTotalSales
        : colBareSales !== -1
          ? colBareSales
          : findColumnIndex(
              headers,
              [],
              ['total sales', 'sales'],
              ['%', 'pct', 'percent', 'new', 'old', 'with sales', 'commission', 'count', 'share', 'change', 'amount', 'value', 'click', 'id', 'date', 'status'],
              used
            );

    if (colAmbiguousSales !== -1) {
      if (colRev !== -1 && colTx === -1) {
        colTx = colAmbiguousSales;
        used.add(colTx);
      } else if (colRev === -1 && colTx !== -1) {
        colRev = colAmbiguousSales;
        used.add(colRev);
      } else if (colRev === -1 && colTx === -1) {
        let hasDecimals = false;
        let sumSalesCol = 0;
        let sumCommCol = 0;
        const sampleEnd = Math.min(rows.length, startRowIdx + 30);
        for (let r = startRowIdx; r < sampleEnd; r++) {
          const rawVal = String(rows[r]?.[colAmbiguousSales] ?? '').trim();
          if (rawVal && /\.\d*[1-9]/.test(rawVal)) {
            hasDecimals = true;
          }
          sumSalesCol += parseNumber(rows[r]?.[colAmbiguousSales]);
          if (colComm !== -1) {
            sumCommCol += parseNumber(rows[r]?.[colComm]);
          }
        }

        if (!hasDecimals && colComm !== -1 && sumSalesCol > 0 && sumCommCol > sumSalesCol) {
          colTx = colAmbiguousSales;
        } else {
          colRev = colAmbiguousSales;
        }
        used.add(colAmbiguousSales);
      }
    }
  }

  // 5. Clicks (prefer Clicks over Raw Clicks)
  let colClicks = findColumnIndex(
    headers,
    ['total clicks', 'clicks', 'click'],
    ['clicks', 'click'],
    ['%', 'pct', 'percent', 'share', 'change', 'raw', 'cost', 'cpc', 'epc', 'rate', 'ctr', 'conversion', 'id', 'date', 'status'],
    used
  );
  if (colClicks === -1) {
    colClicks = findColumnIndex(
      headers,
      ['raw clicks'],
      ['raw click'],
      ['%', 'pct', 'percent', 'cost', 'cpc', 'epc', 'id', 'date', 'status'],
      used
    );
  }

  return { colRev, colComm, colClicks, colTx };
}

export function parseSummaryRows(
  grid: string[][],
  tabTitleHint = ''
): {
  rows: MonthlySummaryRow[];
  columnMapping?: TabInspection['columnMapping'];
} {
  // Never treat a monthly publisher tab (e.g. "March 2026", "October 2026") as the multi-month Summary tab
  const lowerHint = tabTitleHint.toLowerCase();
  if (tabTitleHint && !lowerHint.includes('summary') && parseMonthInfo(tabTitleHint)) {
    return { rows: [] };
  }

  const headerIdx = findHeaderRowIndex(grid, [
    'total revenue',
    'sale amount',
    'total clicks',
    'publishers listed',
    'tab name',
    'month',
    'revenue',
    'commission',
  ]);
  if (headerIdx === -1) return { rows: [] };

  const headers = (grid[headerIdx] || []).map((h) => String(h ?? '').trim());

  // If the table contains a publisher/partner entity column, it is a publisher-level report, not a Summary tab
  const hasPublisherEntityCol =
    findColumnIndex(
      headers,
      ['publisher name', 'publisher', 'partner', 'partner name', 'partner id', 'affiliate', 'website'],
      [],
      ['listed', 'with sales', 'new', 'old', 'commission', 'revenue', 'share', 'change', 'payout']
    ) !== -1;
  if (hasPublisherEntityCol) {
    return { rows: [] };
  }

  const colTab = findColumnIndex(headers, ['tab name', 'tab'], ['tab']);
  const colMonth = findColumnIndex(
    headers,
    ['month', 'period', 'date'],
    ['month'],
    ['join', 'accepted', 'first', 'start']
  );

  const { colRev, colComm, colClicks, colTx } = resolveSalesMetricsColumns(
    headers,
    grid,
    headerIdx + 1
  );

  const colListed = findColumnIndex(
    headers,
    ['publishers listed', 'partners listed', 'total publishers'],
    ['listed']
  );
  const colWithSales = findColumnIndex(
    headers,
    ['publishers with sales', 'partners with sales', 'active publishers'],
    ['with sales']
  );
  const colNewRev = findColumnIndex(
    headers,
    ['new publishers revenue', 'new publisher revenue', 'new partners revenue'],
    ['new publishers rev', 'new publisher rev', 'new partners']
  );
  const colOldRev = findColumnIndex(
    headers,
    ['old publishers revenue', 'old publisher revenue', 'returning revenue'],
    ['old publishers rev', 'old publisher rev', 'old partners']
  );
  const colNewSalesCount = findColumnIndex(
    headers,
    ['new publishers with sales', 'new partners with sales'],
    ['new publishers with', 'new partners with']
  );
  const colOldSalesCount = findColumnIndex(
    headers,
    ['old publishers with sales', 'old partners with sales'],
    ['old publishers with', 'old partners with']
  );
  const colNewShare = findColumnIndex(
    headers,
    ['new share of revenue', 'new share'],
    ['new share']
  );
  const colRevChange = findColumnIndex(
    headers,
    ['revenue change vs prev month', 'mom change', 'revenue change'],
    ['change vs', 'revenue change']
  );

  if (colRev === -1 && colComm === -1 && colClicks === -1) {
    return { rows: [] };
  }

  const results: MonthlySummaryRow[] = [];

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.every((cell) => !String(cell ?? '').trim())) continue;

    const tabName = colTab !== -1 ? String(row[colTab] ?? '').trim() : '';
    const monthRaw = colMonth !== -1 ? String(row[colMonth] ?? '').trim() : tabName;

    if (
      tabName.toLowerCase() === 'total' ||
      monthRaw.toLowerCase() === 'total' ||
      tabName.toLowerCase().startsWith('grand total')
    ) {
      continue;
    }

    const parsedMonth = parseMonthInfo(monthRaw) || parseMonthInfo(tabName);
    if (!parsedMonth) continue;

    const totalRevenue = colRev !== -1 ? parseNumber(row[colRev]) : 0;
    const totalCommission = colComm !== -1 ? parseNumber(row[colComm]) : 0;
    const totalClicks = colClicks !== -1 ? parseNumber(row[colClicks]) : 0;
    const transactions = colTx !== -1 ? parseNumber(row[colTx]) : 0;
    const publishersListed = colListed !== -1 ? parseNumber(row[colListed]) : 0;
    const publishersWithSales = colWithSales !== -1 ? parseNumber(row[colWithSales]) : 0;
    const newPublishersRevenue = colNewRev !== -1 ? parseNumber(row[colNewRev]) : 0;
    const oldPublishersRevenue =
      colOldRev !== -1
        ? parseNumber(row[colOldRev])
        : Math.max(0, totalRevenue - newPublishersRevenue);
    const newPublishersWithSales =
      colNewSalesCount !== -1 ? parseNumber(row[colNewSalesCount]) : 0;
    const oldPublishersWithSales =
      colOldSalesCount !== -1 ? parseNumber(row[colOldSalesCount]) : 0;
    const newShareParsed = colNewShare !== -1 ? parsePercentage(row[colNewShare]) : null;
    const revChangeParsed =
      colRevChange !== -1 ? parsePercentage(row[colRevChange]) : null;

    // Skip empty placeholder months (e.g. pre-added future month rows with zero data)
    if (
      totalRevenue === 0 &&
      totalCommission === 0 &&
      totalClicks === 0 &&
      transactions === 0 &&
      publishersWithSales === 0
    ) {
      continue;
    }

    results.push({
      tabName: tabName || parsedMonth.monthLabel,
      monthLabel: parsedMonth.monthLabel,
      monthKey: parsedMonth.monthKey,
      totalRevenue,
      totalCommission,
      totalClicks,
      transactions,
      publishersListed,
      publishersWithSales,
      newPublishersRevenue,
      oldPublishersRevenue,
      newPublishersWithSales,
      oldPublishersWithSales,
      newShareOfRevenue:
        newShareParsed !== null
          ? newShareParsed
          : totalRevenue > 0
            ? Number(((newPublishersRevenue / totalRevenue) * 100).toFixed(1))
            : 0,
      revenueChangePct: revChangeParsed,
    });
  }

  return {
    rows: results.sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    columnMapping: {
      revenue: colRev !== -1 ? headers[colRev] : undefined,
      commission: colComm !== -1 ? headers[colComm] : undefined,
      clicks: colClicks !== -1 ? headers[colClicks] : undefined,
      transactions: colTx !== -1 ? headers[colTx] : undefined,
    },
  };
}

interface DirectoryEntry {
  publisherName: string;
  joinDate?: string;
  email?: string;
  country?: string;
  mediaType?: string;
  publisherId?: string;
}

interface DirectoryLookup {
  byName: Map<string, DirectoryEntry>;
  byId: Map<string, DirectoryEntry>;
  byCompact: Map<string, DirectoryEntry>;
}

function normalizePubId(raw?: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const stripped = s.replace(/^0+/, '');
  return (stripped || s).toLowerCase();
}

function compactPubName(raw?: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function mergeDirEntry(
  existing: DirectoryEntry | undefined,
  incoming: DirectoryEntry
): DirectoryEntry {
  if (!existing) return { ...incoming };
  return {
    publisherName:
      incoming.publisherName.length > existing.publisherName.length
        ? incoming.publisherName
        : existing.publisherName,
    joinDate: existing.joinDate || incoming.joinDate,
    email: existing.email || incoming.email,
    country: existing.country || incoming.country,
    mediaType: existing.mediaType || incoming.mediaType,
    publisherId: existing.publisherId || incoming.publisherId,
  };
}

function addDirectoryEntriesToLookup(
  lookup: DirectoryLookup,
  entries: Map<string, DirectoryEntry>
) {
  for (const [k, v] of entries.entries()) {
    lookup.byName.set(k, mergeDirEntry(lookup.byName.get(k), v));
    if (v.publisherId) {
      const idKey = normalizePubId(v.publisherId);
      if (idKey) {
        lookup.byId.set(idKey, mergeDirEntry(lookup.byId.get(idKey), v));
      }
    }
    const cmpKey = compactPubName(v.publisherName);
    if (cmpKey && cmpKey.length >= 3) {
      lookup.byCompact.set(
        cmpKey,
        mergeDirEntry(lookup.byCompact.get(cmpKey), v)
      );
    }
  }
}

function lookupDirectoryEntry(
  directory: Map<string, DirectoryEntry> | DirectoryLookup | undefined,
  rawName: string,
  rawId?: string
): DirectoryEntry | undefined {
  if (!directory) return undefined;
  const nameKey = rawName.toLowerCase().replace(/\s+/g, ' ').trim();
  if (directory instanceof Map) {
    return directory.get(nameKey);
  }
  const idKey = normalizePubId(rawId);
  if (idKey) {
    const byId = directory.byId.get(idKey);
    if (byId) return byId;
  }
  const byName = directory.byName.get(nameKey);
  if (byName) return byName;
  const cmpKey = compactPubName(rawName);
  if (cmpKey && cmpKey.length >= 3) {
    return directory.byCompact.get(cmpKey);
  }
  return undefined;
}

function parsePublisherDirectory(grid: string[][]): Map<string, DirectoryEntry> {
  const map = new Map<string, DirectoryEntry>();
  const headerIdx = findHeaderRowIndex(grid, [
    'publisher',
    'partner',
    'media partner',
    'account',
    'date accepted',
    'date of joining',
    'join date',
    'joining',
    'cid',
    'website',
    'email',
    'contactname',
    'contact name',
  ]);
  if (headerIdx === -1) return map;

  const headers = (grid[headerIdx] || []).map((h) => String(h ?? '').trim());
  const colName = findColumnIndex(
    headers,
    [
      'publisher name',
      'publisher',
      'partner name',
      'media partner name',
      'media partner',
      'partner',
      'account name',
      'account',
      'company name',
      'publishername',
      'partnername',
      'mediapartnername',
      'mediapartner',
      'accountname',
      'name',
    ],
    ['publisher', 'partner', 'company', 'account'],
    [
      'id',
      'cid',
      'commission',
      'revenue',
      'sales',
      'date',
      'join',
      'month',
      'email',
      'contact',
      'phone',
      'domain',
      'category',
      'categories',
      'status',
      'type',
      'group',
      'manager',
      'owner',
      'tier',
      'url',
      'website',
      'link',
      'country',
      'state',
      'city',
      'address',
      'currency',
      'tax',
    ]
  );
  const colId = findColumnIndex(
    headers,
    [
      'cid',
      'publisher cid',
      'publisher id',
      'partner id',
      'media partner id',
      'pub id',
      'affiliate id',
      'awin id',
      'pid',
      'account id',
      'publisherid',
      'partnerid',
      'mediapartnerid',
      'accountid',
      'id',
    ],
    [
      'cid',
      'publisher id',
      'partner id',
      'media partner id',
      'pub id',
      'affiliate id',
      'awin id',
      'account id',
    ],
    ['email', 'paid', 'moz', 'domain', 'authority']
  );
  const colJoin = findColumnIndex(
    headers,
    [
      'date of joining',
      'joining date',
      'date joined',
      'joined date',
      'date accepted',
      'join date',
      'date of join',
      'joining month',
      'join month',
      'joined month',
      'joined',
      'membership date',
      'approval date',
      'accepted date',
      'start date',
      'relationship start',
      'accepted',
    ],
    ['date of joining', 'joining', 'accepted', 'join', 'membership', 'approval date']
  );
  let colEmail = findColumnIndex(
    headers,
    [
      'email',
      'publisher email',
      'partner email',
      'contact email',
      'e mail',
      'email address',
    ],
    ['email']
  );
  if (colEmail === -1) {
    // Fallback: detect any column containing @ emails across first 15 rows
    const colCounts = new Map<number, number>();
    const scanEnd = Math.min(grid.length, headerIdx + 20);
    for (let r = headerIdx + 1; r < scanEnd; r++) {
      const row = grid[r] || [];
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] ?? '').trim();
        if (val.includes('@') && val.includes('.')) {
          colCounts.set(c, (colCounts.get(c) || 0) + 1);
        }
      }
    }
    let bestCol = -1;
    let bestCount = 1;
    for (const [c, cnt] of colCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestCol = c;
      }
    }
    colEmail = bestCol;
  }

  const colCountry = findColumnIndex(headers, ['country', 'primary region', 'region'], ['country']);
  const colType = findColumnIndex(
    headers,
    ['type', 'media type', 'category', 'promotional method', 'promotional type', 'primary sector', 'sector', 'channel'],
    ['media type', 'promotional method', 'promotional type', 'sector']
  );

  if (colName === -1 && colId === -1) return map;

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const rawName = colName !== -1 ? String(row[colName] ?? '').trim() : '';
    const publisherId = colId !== -1 ? String(row[colId] ?? '').trim() : undefined;
    const name = rawName || (publisherId ? `Publisher ${publisherId}` : '');
    if (!name || /^\d+\.\d+$/.test(name)) continue;
    const lowerN = name.toLowerCase();
    if (lowerN === 'total' || lowerN === 'totals' || lowerN === 'grand total') {
      continue;
    }
    const key =
      rawName
        ? rawName.toLowerCase().replace(/\s+/g, ' ').trim()
        : `__id__:${normalizePubId(publisherId)}`;
    const joinDate = colJoin !== -1 ? String(row[colJoin] ?? '').trim() : undefined;
    const emailRaw = colEmail !== -1 ? String(row[colEmail] ?? '').trim() : undefined;
    const email = emailRaw && emailRaw.includes('@') ? emailRaw : undefined;
    const country = colCountry !== -1 ? String(row[colCountry] ?? '').trim() : undefined;
    const mediaType = colType !== -1 ? String(row[colType] ?? '').trim() : undefined;

    const existing = map.get(key);
    const incoming: DirectoryEntry = {
      publisherName: rawName || name,
      joinDate: joinDate || undefined,
      email,
      country: country || undefined,
      mediaType: mediaType || undefined,
      publisherId: publisherId || undefined,
    };
    map.set(key, mergeDirEntry(existing, incoming));
  }
  return map;
}

export function parsePublisherTabRows(
  grid: string[][],
  sheetId: string,
  tabName: string,
  fallbackMonth?: { monthKey: string; monthLabel: string },
  directory?: Map<string, DirectoryEntry> | DirectoryLookup
): {
  rows: PublisherMonthlyRow[];
  headers: string[];
  detectedType: 'monthly_publishers' | 'master_publishers' | 'other';
  columnMapping?: TabInspection['columnMapping'];
} {
  const headerIdx = findHeaderRowIndex(grid, [
    'publisher',
    'publisher name',
    'partner',
    'partner id',
    'affiliate',
    'website',
    'revenue',
    'sale amount',
    'commission',
    'pub commission',
    'action cost',
    'clicks',
    'actions',
    'transactions',
    'sales',
    'orders',
  ]);
  if (headerIdx === -1) {
    return { rows: [], headers: [], detectedType: 'other' };
  }

  const headers = (grid[headerIdx] || []).map((h) => String(h ?? '').trim());

  const colPubName = findColumnIndex(
    headers,
    [
      'publisher name',
      'publisher',
      'media partner name',
      'media partner',
      'partner',
      'partner name',
      'affiliate name',
      'affiliate',
      'website name',
      'website',
      'company name',
      'account name',
      'site name',
      'site',
      'publishername',
      'partnername',
      'mediapartnername',
      'mediapartner',
    ],
    ['publisher', 'partner', 'affiliate', 'website'],
    [
      'id',
      'cid',
      'commission',
      'revenue',
      'sale',
      'click',
      'action',
      'transaction',
      'order',
      'listed',
      'count',
      'share',
      'change',
      'payout',
      'cost',
      'rate',
      'status',
      'date',
      'join',
      'type',
      'country',
      'email',
    ]
  );

  const colPubId = findColumnIndex(
    headers,
    [
      'partner id',
      'media partner id',
      'publisher id',
      'pub id',
      'affiliate id',
      'cid',
      'sid',
      'pid',
      'awin id',
      'account id',
      'publisherid',
      'partnerid',
      'mediapartnerid',
      'accountid',
      'affiliateid',
      'id',
    ],
    ['partner id', 'media partner id', 'publisher id', 'pub id', 'affiliate id', 'awin id', 'account id'],
    ['email', 'paid']
  );

  const colEmail = findColumnIndex(
    headers,
    ['email', 'publisher email', 'contact email', 'e mail'],
    ['email']
  );
  const colCountry = findColumnIndex(headers, ['country', 'primary region'], ['country']);
  const colMediaType = findColumnIndex(
    headers,
    ['type', 'media type', 'promotional method', 'promotional type', 'primary sector', 'sector', 'channel'],
    ['media type', 'promotional method', 'promotional type', 'sector']
  );
  const colJoinDate = findColumnIndex(
    headers,
    [
      'date of joining',
      'joining date',
      'date joined',
      'joined date',
      'join date',
      'date accepted',
      'date of join',
      'joining month',
      'join month',
      'joined month',
      'joined',
      'membership date',
      'approval date',
      'accepted date',
      'start date',
    ],
    ['date of joining', 'join date', 'date joined', 'date accepted', 'joining', 'join month', 'joined', 'membership']
  );
  const colMonth = findColumnIndex(
    headers,
    ['month', 'period', 'date'],
    ['month'],
    ['join', 'accepted']
  );

  const { colRev, colComm, colClicks, colTx } = resolveSalesMetricsColumns(
    headers,
    grid,
    headerIdx + 1
  );

  const colStatus = findColumnIndex(
    headers,
    ['new old', 'new or old', 'publisher type', 'status', 'segment', 'tier'],
    ['new old', 'new or old', 'status']
  );

  if (colPubName === -1 && colPubId === -1) {
    return { rows: [], headers, detectedType: 'other' };
  }
  if (colRev === -1 && colClicks === -1 && colTx === -1 && colComm === -1) {
    return { rows: [], headers, detectedType: 'other' };
  }

  const tabMonth = fallbackMonth || parseMonthInfo(tabName);
  const isMaster = colMonth !== -1 && !tabMonth;
  if (!tabMonth && !isMaster) {
    return { rows: [], headers, detectedType: 'other' };
  }

  const parsedRows: PublisherMonthlyRow[] = [];

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const rawName =
      colPubName !== -1
        ? String(row[colPubName] ?? '').trim()
        : String(row[colPubId] ?? '').trim();
    const rawId = colPubId !== -1 ? String(row[colPubId] ?? '').trim() : undefined;

    if (!rawName && !rawId) continue;

    // Skip stray float/currency numbers mistakenly appearing in name column
    if (colPubName !== -1 && /^\d+\.\d+$/.test(rawName)) {
      continue;
    }

    const lowerName = rawName.toLowerCase();
    if (
      lowerName === 'total' ||
      lowerName === 'totals' ||
      lowerName === 'grand total' ||
      lowerName === 'summary' ||
      lowerName.startsWith('total ')
    ) {
      continue;
    }

    let rowMonth = tabMonth;
    if (colMonth !== -1) {
      const m = parseMonthInfo(String(row[colMonth] ?? ''));
      if (m) rowMonth = m;
    }
    if (!rowMonth) continue;

    const dirEntry = lookupDirectoryEntry(directory, rawName, rawId);

    const email =
      (colEmail !== -1 ? String(row[colEmail] ?? '').trim() : '') ||
      dirEntry?.email;
    const country =
      (colCountry !== -1 ? String(row[colCountry] ?? '').trim() : '') ||
      dirEntry?.country;
    const mediaType =
      (colMediaType !== -1 ? String(row[colMediaType] ?? '').trim() : '') ||
      dirEntry?.mediaType;
    const joinDate =
      (colJoinDate !== -1 ? String(row[colJoinDate] ?? '').trim() : '') ||
      dirEntry?.joinDate;

    const revenue = colRev !== -1 ? parseNumber(row[colRev]) : 0;
    const commission = colComm !== -1 ? parseNumber(row[colComm]) : 0;
    const clicks = colClicks !== -1 ? parseNumber(row[colClicks]) : 0;
    const transactions = colTx !== -1 ? parseNumber(row[colTx]) : 0;
    const rawStatus = colStatus !== -1 ? String(row[colStatus] ?? '').trim() : undefined;

    let isNew: boolean | undefined =
      rawStatus !== undefined
        ? rawStatus.toLowerCase().includes('new')
        : undefined;

    if (isNew === undefined && joinDate) {
      const joinMonth = parseJoinDateMonth(joinDate);
      if (joinMonth && joinMonth.monthKey === rowMonth.monthKey) {
        isNew = true;
      }
    }

    const effectiveId = rawId || dirEntry?.publisherId;
    const publisherName = rawName || `Publisher ${effectiveId}`;
    const publisherKey = (
      effectiveId && effectiveId !== publisherName
        ? `${effectiveId}::${publisherName}`
        : publisherName
    )
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

    parsedRows.push({
      sheetId,
      tabName,
      monthLabel: rowMonth.monthLabel,
      monthKey: rowMonth.monthKey,
      publisherKey,
      publisherName,
      publisherId: effectiveId || undefined,
      email: email && email.includes('@') ? email : undefined,
      country: country || undefined,
      mediaType: mediaType || undefined,
      joinDate: joinDate || undefined,
      revenue,
      commission,
      clicks,
      transactions,
      isNew,
      rawStatus,
    });
  }

  return {
    rows: parsedRows,
    headers,
    detectedType: isMaster ? 'master_publishers' : 'monthly_publishers',
    columnMapping: {
      publisher: colPubName !== -1 ? headers[colPubName] : undefined,
      revenue: colRev !== -1 ? headers[colRev] : undefined,
      commission: colComm !== -1 ? headers[colComm] : undefined,
      clicks: colClicks !== -1 ? headers[colClicks] : undefined,
      transactions: colTx !== -1 ? headers[colTx] : undefined,
    },
  };
}

export function parseDailyTabRows(
  grid: string[][],
  sheetId: string,
  tabName: string,
  requireMultipleDaysInMonth = true
): DailyPerformanceRow[] {
  const headerIdx = findHeaderRowIndex(grid, [
    'date',
    'day',
    'transaction date',
    'event date',
    'revenue',
    'sale amount',
    'sales',
    'total sales',
    'commission',
    'clicks',
  ]);
  if (headerIdx === -1) return [];

  const headers = (grid[headerIdx] || []).map((h) => String(h ?? '').trim());
  const colDate = findColumnIndex(
    headers,
    [
      'date',
      'day',
      'event date',
      'transaction date',
      'click date',
      'conversion date',
      'report date',
    ],
    ['date', 'day'],
    ['join', 'joining', 'joined', 'accepted', 'start', 'approval', 'membership', 'updated']
  );
  if (colDate === -1) return [];

  const { colRev, colComm, colClicks, colTx } = resolveSalesMetricsColumns(
    headers,
    grid,
    headerIdx + 1
  );
  if (colRev === -1 && colClicks === -1 && colTx === -1 && colComm === -1) {
    return [];
  }

  const colPubName = findColumnIndex(
    headers,
    ['publisher name', 'publisher', 'partner name', 'partner', 'media partner', 'affiliate'],
    ['publisher', 'partner', 'affiliate'],
    ['id', 'cid', 'commission', 'revenue', 'sales', 'click', 'date', 'email']
  );
  const colPubId = findColumnIndex(
    headers,
    ['publisher id', 'partner id', 'media partner id', 'pub id', 'cid', 'pid'],
    ['publisher id', 'partner id', 'pub id'],
    ['email']
  );

  const rows: DailyPerformanceRow[] = [];
  const daysPerMonth = new Map<string, Set<string>>();

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const dateKey = parseExactDateIso(row[colDate]);
    if (!dateKey) continue;

    const monthKey = dateKey.slice(0, 7);
    const daySet = daysPerMonth.get(monthKey) || new Set<string>();
    daySet.add(dateKey);
    daysPerMonth.set(monthKey, daySet);

    const publisherName =
      colPubName !== -1 ? String(row[colPubName] ?? '').trim() : '';
    if (
      publisherName &&
      ['total', 'totals', 'grand total', 'summary'].includes(
        publisherName.toLowerCase()
      )
    ) {
      continue;
    }
    const publisherId =
      colPubId !== -1 ? String(row[colPubId] ?? '').trim() : '';

    rows.push({
      sheetId,
      tabName,
      dateKey,
      monthKey,
      publisherName: publisherName || undefined,
      publisherId: publisherId || undefined,
      revenue: colRev !== -1 ? parseNumber(row[colRev]) : 0,
      commission: colComm !== -1 ? parseNumber(row[colComm]) : 0,
      clicks: colClicks !== -1 ? parseNumber(row[colClicks]) : 0,
      transactions: colTx !== -1 ? parseNumber(row[colTx]) : 0,
    });
  }

  if (rows.length === 0) return [];

  if (requireMultipleDaysInMonth) {
    const hasMultiDayMonth = Array.from(daysPerMonth.values()).some(
      (s) => s.size >= 2
    );
    if (!hasMultiDayMonth) return [];
  }

  return rows;
}

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',' || ch === '\t') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

interface GoogleSheetMetadataResponse {
  spreadsheetId: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
    };
  }>;
  error?: { code?: number; message?: string; status?: string };
}

interface GoogleSheetBatchGetResponse {
  spreadsheetId: string;
  valueRanges?: Array<{
    range: string;
    values?: string[][];
  }>;
  error?: { code?: number; message?: string; status?: string };
}

export async function syncGoogleSpreadsheet(
  sheet: LinkedSheet,
  accessToken: string
): Promise<LinkedSheet> {
  if (!sheet.spreadsheetId) {
    throw new Error('Missing Google Spreadsheet ID.');
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      sheet.spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const metaData = (await metaRes.json()) as GoogleSheetMetadataResponse;
  if (!metaRes.ok || metaData.error) {
    const msg =
      metaData.error?.message ||
      `Google Sheets returned HTTP ${metaRes.status}`;
    if (metaRes.status === 401) {
      throw new Error('Google session expired. Please sign in again.');
    }
    if (metaRes.status === 403 || metaRes.status === 404) {
      throw new Error(
        `Access denied or spreadsheet not found (${msg}). Make sure your Google account has access to this sheet.`
      );
    }
    throw new Error(msg);
  }

  const sheetTitle = metaData.properties?.title || sheet.name;
  const inferred = inferMetaFromTitle(sheetTitle);
  const tabTitles = (metaData.sheets || [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  if (tabTitles.length === 0) {
    throw new Error('No tabs found inside this spreadsheet.');
  }

  const allGrids: Record<string, string[][]> = {};
  const chunkSize = 20;
  for (let i = 0; i < tabTitles.length; i += chunkSize) {
    const chunk = tabTitles.slice(i, i + chunkSize);
    const params = new URLSearchParams();
    for (const title of chunk) {
      const escaped = title.replace(/'/g, "''");
      params.append('ranges', `'${escaped}'!A1:AZ10000`);
    }
    params.append('valueRenderOption', 'UNFORMATTED_VALUE');
    params.append('dateTimeRenderOption', 'FORMATTED_STRING');

    const valRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        sheet.spreadsheetId
      )}/values:batchGet?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    const valData = (await valRes.json()) as GoogleSheetBatchGetResponse;
    if (!valRes.ok || valData.error) {
      throw new Error(
        valData.error?.message ||
          `Failed to read tab values (HTTP ${valRes.status})`
      );
    }

    (valData.valueRanges || []).forEach((vr, idx) => {
      const tabTitle = chunk[idx];
      allGrids[tabTitle] = (vr.values || []).map((r) =>
        r.map((c) => String(c ?? ''))
      );
    });
  }

  let summaryRows: MonthlySummaryRow[] = [];
  let dailyRows: DailyPerformanceRow[] = [];
  const tabToMonthFromSummary = new Map<
    string,
    { monthKey: string; monthLabel: string }
  >();
  const tabsInspection: TabInspection[] = [];
  const handledTabs = new Set<string>();
  const directory = new Map<string, DirectoryEntry>();
  const directoryLookup: DirectoryLookup = {
    byName: directory,
    byId: new Map<string, DirectoryEntry>(),
    byCompact: new Map<string, DirectoryEntry>(),
  };

  for (const title of tabTitles) {
    const lower = title.toLowerCase().trim();
    const grid = allGrids[title] || [];

    // Extract directory metadata (IDs, Join Dates, Emails) even from ignored analysis tabs like Publisher Trend
    if (lower.includes('publisher trend')) {
      const trendDir = parsePublisherDirectory(grid);
      addDirectoryEntriesToLookup(directoryLookup, trendDir);
    }

    if (IGNORED_WORKBOOK_TABS.some((ignored) => lower.includes(ignored))) {
      handledTabs.add(title);
      tabsInspection.push({
        title,
        rowCount: grid.length,
        detectedType: 'other',
        headers: grid[0] || [],
        parsedRows: 0,
      });
      continue;
    }

    const isDirectoryTab =
      lower === 'publishers' ||
      lower === 'publisher list' ||
      lower === 'publishers list' ||
      lower === 'all publishers' ||
      lower === 'joined publishers' ||
      lower === 'publisher directory' ||
      lower === 'partners' ||
      lower === 'all partners' ||
      lower === 'partner details' ||
      lower === 'partners details' ||
      lower === 'partner list' ||
      lower === 'partners list' ||
      lower === 'media partners' ||
      lower === 'cj_report' ||
      lower.includes('publisher list') ||
      lower.includes('joined publisher') ||
      lower.includes('publisher roster') ||
      lower.includes('partner detail') ||
      lower.includes('all partner') ||
      lower.includes('partner list') ||
      lower.includes('partner roster') ||
      lower.includes('media partner') ||
      lower.includes('directory');

    if (isDirectoryTab) {
      handledTabs.add(title);
      const dir = parsePublisherDirectory(grid);
      addDirectoryEntriesToLookup(directoryLookup, dir);
      tabsInspection.push({
        title,
        rowCount: grid.length,
        detectedType: 'publisher_directory',
        headers: grid[0] || [],
        parsedRows: dir.size,
      });
      continue;
    }

    const isExplicitDailyTab =
      lower.includes('daily') ||
      lower.includes('day by day') ||
      lower.includes('day-by-day') ||
      lower.includes('event') ||
      lower.includes('black friday') ||
      lower.includes('bfcm');

    const dailyProbe = parseDailyTabRows(
      grid,
      sheet.id,
      title,
      !isExplicitDailyTab
    );
    if (dailyProbe.length > 0 && (isExplicitDailyTab || !lower.includes('summary'))) {
      handledTabs.add(title);
      dailyRows = [...dailyRows, ...dailyProbe];
      tabsInspection.push({
        title,
        rowCount: grid.length,
        detectedType: 'other',
        headers: grid[0] || [],
        parsedRows: dailyProbe.length,
      });
      continue;
    }

    const parsedSummary = parseSummaryRows(grid, title);
    if (parsedSummary.rows.length > 0) {
      handledTabs.add(title);
      summaryRows = [...summaryRows, ...parsedSummary.rows];
      for (const s of parsedSummary.rows) {
        tabToMonthFromSummary.set(s.tabName.trim().toLowerCase(), {
          monthKey: s.monthKey,
          monthLabel: s.monthLabel,
        });
      }
      tabsInspection.push({
        title,
        rowCount: grid.length,
        detectedType: 'summary',
        headers: grid[0] || [],
        parsedRows: parsedSummary.rows.length,
        columnMapping: parsedSummary.columnMapping,
      });
    }
  }

  // Pass 1.5: Pre-index any non-month tab that has no monthly sales metrics (e.g. "All Partners", "Partner Details", "Contacts")
  // BEFORE running Pass 2 on monthly tabs, regardless of tab order in the workbook!
  for (const title of tabTitles) {
    if (handledTabs.has(title)) continue;
    if (tabToMonthFromSummary.has(title.toLowerCase()) || parseMonthInfo(title)) {
      continue;
    }
    const grid = allGrids[title] || [];
    const probe = parsePublisherTabRows(grid, sheet.id, title, undefined);
    if (probe.rows.length === 0) {
      const dir = parsePublisherDirectory(grid);
      if (dir.size > 0) {
        handledTabs.add(title);
        addDirectoryEntriesToLookup(directoryLookup, dir);
        tabsInspection.push({
          title,
          rowCount: grid.length,
          detectedType: 'publisher_directory',
          headers: grid[0] || [],
          parsedRows: dir.size,
        });
      }
    }
  }

  let publisherRows: PublisherMonthlyRow[] = [];

  for (const title of tabTitles) {
    if (handledTabs.has(title)) continue;
    const grid = allGrids[title] || [];
    const fallbackMonth =
      tabToMonthFromSummary.get(title.trim().toLowerCase()) ||
      parseMonthInfo(title) ||
      undefined;

    const parsed = parsePublisherTabRows(
      grid,
      sheet.id,
      title,
      fallbackMonth,
      directoryLookup
    );
    if (parsed.rows.length > 0) {
      publisherRows = [...publisherRows, ...parsed.rows];
    } else if (!fallbackMonth) {
      // Fallback: non-month tab that didn't match sales columns may still be a Publisher Roster with Date of Joining
      const fallbackDir = parsePublisherDirectory(grid);
      if (fallbackDir.size > 0) {
        addDirectoryEntriesToLookup(directoryLookup, fallbackDir);
      }
    }
    tabsInspection.push({
      title,
      rowCount: grid.length,
      detectedType: parsed.detectedType,
      monthLabel: fallbackMonth?.monthLabel,
      headers: parsed.headers,
      parsedRows: parsed.rows.length,
      columnMapping: parsed.columnMapping,
    });
  }

  // Build deduplicated directoryPublishers list (including publishers with Date of Joining who may have 0 sales yet)
  const dirPubMap = new Map<string, DirectoryPublisher>();
  for (const [k, d] of directory.entries()) {
    if (k.startsWith('__id__:')) continue;
    const parsedJoin = parseJoinDateMonth(d.joinDate);
    dirPubMap.set(k, {
      publisherKey: k,
      publisherName: d.publisherName,
      publisherId: d.publisherId,
      joinDate: d.joinDate,
      joiningMonthKey: parsedJoin?.monthKey,
      joiningMonthLabel: parsedJoin?.monthLabel,
      email: d.email,
      country: d.country,
      mediaType: d.mediaType,
    });
  }
  for (const r of publisherRows) {
    const nameKey = r.publisherName.toLowerCase().replace(/\s+/g, ' ').trim();
    const existing = dirPubMap.get(nameKey);
    const parsedJoin = parseJoinDateMonth(r.joinDate);
    if (!existing) {
      if (r.joinDate || r.publisherId) {
        dirPubMap.set(nameKey, {
          publisherKey: r.publisherKey,
          publisherName: r.publisherName,
          publisherId: r.publisherId,
          joinDate: r.joinDate,
          joiningMonthKey: parsedJoin?.monthKey,
          joiningMonthLabel: parsedJoin?.monthLabel,
          email: r.email,
          country: r.country,
          mediaType: r.mediaType,
        });
      }
    } else {
      dirPubMap.set(nameKey, {
        ...existing,
        publisherId: existing.publisherId || r.publisherId,
        joinDate: existing.joinDate || r.joinDate,
        joiningMonthKey: existing.joiningMonthKey || parsedJoin?.monthKey,
        joiningMonthLabel: existing.joiningMonthLabel || parsedJoin?.monthLabel,
        email: existing.email || r.email,
        country: existing.country || r.country,
        mediaType: existing.mediaType || r.mediaType,
      });
    }
  }
  const directoryPublishers = Array.from(dirPubMap.values());

  const synthesizedSummary =
    publisherRows.length > 0
      ? synthesizeSummaryFromPublishers(publisherRows)
      : [];

  if (summaryRows.length === 0 && synthesizedSummary.length > 0) {
    summaryRows = synthesizedSummary;
  } else if (summaryRows.length > 0 && synthesizedSummary.length > 0) {
    // If Summary missed revenue (e.g. sum(summary.totalRevenue) < sum(synthesized.totalRevenue) * 0.25)
    // or missed transactions/publishersWithSales while publisher tabs have complete metrics, enrich from monthly tabs!
    const synthMap = new Map(synthesizedSummary.map((s) => [s.monthKey, s]));
    const sumSummaryRev = summaryRows.reduce((a, r) => a + r.totalRevenue, 0);
    const sumSynthRev = synthesizedSummary.reduce(
      (a, r) => a + r.totalRevenue,
      0
    );
    const summaryMissingRev = sumSynthRev > 0 && sumSummaryRev < sumSynthRev * 0.25;

    const existingSummaryKeys = new Set(summaryRows.map((r) => r.monthKey));
    summaryRows = summaryRows.map((row) => {
      const synth = synthMap.get(row.monthKey);
      if (!synth) return row;
      return {
        ...row,
        totalRevenue:
          summaryMissingRev || (row.totalRevenue === 0 && synth.totalRevenue > 0)
            ? synth.totalRevenue
            : row.totalRevenue,
        totalCommission:
          row.totalCommission === 0 && synth.totalCommission > 0
            ? synth.totalCommission
            : row.totalCommission,
        totalClicks:
          row.totalClicks === 0 && synth.totalClicks > 0
            ? synth.totalClicks
            : row.totalClicks,
        transactions:
          row.transactions === 0 && synth.transactions > 0
            ? synth.transactions
            : row.transactions,
        publishersListed:
          row.publishersListed === 0 && synth.publishersListed > 0
            ? synth.publishersListed
            : row.publishersListed,
        publishersWithSales:
          row.publishersWithSales === 0 && synth.publishersWithSales > 0
            ? synth.publishersWithSales
            : row.publishersWithSales,
      };
    });

    // Never drop valid monthly tabs whose Summary row was missing, blank, or errored out
    for (const synth of synthesizedSummary) {
      if (!existingSummaryKeys.has(synth.monthKey)) {
        summaryRows.push(synth);
      }
    }
  }

  const summaryMap = new Map<string, MonthlySummaryRow>();
  for (const row of summaryRows) {
    const existing = summaryMap.get(row.monthKey);
    if (!existing || row.totalRevenue >= existing.totalRevenue) {
      summaryMap.set(row.monthKey, row);
    }
  }
  const dedupedSummary = Array.from(summaryMap.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  for (let i = 0; i < dedupedSummary.length; i++) {
    if (dedupedSummary[i].revenueChangePct === null && i > 0) {
      const prev = dedupedSummary[i - 1].totalRevenue;
      const curr = dedupedSummary[i].totalRevenue;
      if (prev > 0) {
        dedupedSummary[i].revenueChangePct = Number(
          (((curr - prev) / prev) * 100).toFixed(1)
        );
      }
    }
  }

  let resolvedNetwork =
    sheet.network === 'Auto-detect'
      ? inferred.network || 'Custom'
      : sheet.network;

  let resolvedRegion =
    sheet.region === 'Auto-detect' || sheet.region === 'Global'
      ? inferred.region || sheet.region
      : sheet.region;

  // Detect AWIN DE (e.g. Advertiser 11684 or German publisher roster) when sheet title is generic like "AWIN_Publisher_Tracker"
  if (
    resolvedNetwork === 'AWIN' &&
    (resolvedRegion === 'Global' || resolvedRegion === 'Auto-detect')
  ) {
    const bannerText = tabTitles
      .flatMap((t) => (allGrids[t] || []).slice(0, 4).flat())
      .join(' ')
      .toLowerCase();
    const hasDeBanner =
      bannerText.includes('11684') ||
      hasToken(bannerText, 'de') ||
      bannerText.includes('germany');
    const dePubCount = publisherRows.filter(
      (r) =>
        /\bgmbh\b|\-\s*de\b|atolls\s*de|alleaktionscode/i.test(r.publisherName) ||
        r.country === 'DE' ||
        r.country === 'Germany'
    ).length;
    if (hasDeBanner || dePubCount >= 2) {
      resolvedRegion = 'DE';
    }
  }

  let resolvedCurrency =
    sheet.currency === 'Auto' ||
    (sheet.region === 'Global' && inferred.currency)
      ? inferred.currency || '$'
      : sheet.currency;

  if (resolvedNetwork === 'AWIN' && resolvedRegion === 'DE') {
    resolvedCurrency = '€';
  }

  return {
    ...sheet,
    name: sheet.name === 'Untitled Sheet' ? sheetTitle : sheet.name,
    network: resolvedNetwork,
    region: resolvedRegion === 'Auto-detect' ? 'Global' : resolvedRegion,
    currency: resolvedCurrency === 'Auto' ? '$' : resolvedCurrency,
    lastSyncedAt: new Date().toISOString(),
    syncStatus: 'synced',
    syncError: undefined,
    parserVersion: CURRENT_PARSER_VERSION,
    needsResync: false,
    summaryRows: dedupedSummary,
    publisherRows,
    dailyRows,
    directoryPublishers,
    tabs: tabsInspection,
  };
}

export function synthesizeSummaryFromPublishers(
  publisherRows: PublisherMonthlyRow[]
): MonthlySummaryRow[] {
  const byMonth = new Map<string, PublisherMonthlyRow[]>();
  for (const row of publisherRows) {
    const list = byMonth.get(row.monthKey) || [];
    list.push(row);
    byMonth.set(row.monthKey, list);
  }

  const seenPublishers = new Set<string>();
  const sortedMonths = Array.from(byMonth.keys()).sort();
  const summaries: MonthlySummaryRow[] = [];

  for (const monthKey of sortedMonths) {
    const rows = byMonth.get(monthKey) || [];
    let totalRevenue = 0;
    let totalCommission = 0;
    let totalClicks = 0;
    let transactions = 0;
    let publishersWithSales = 0;
    let newPublishersRevenue = 0;
    let oldPublishersRevenue = 0;
    let newPublishersWithSales = 0;
    let oldPublishersWithSales = 0;

    for (const r of rows) {
      totalRevenue += r.revenue;
      totalCommission += r.commission;
      totalClicks += r.clicks;
      transactions += r.transactions;
      const hasSale = r.revenue > 0 || r.transactions > 0;
      if (hasSale) publishersWithSales++;

      const isNew =
        r.isNew !== undefined ? r.isNew : !seenPublishers.has(r.publisherKey);
      if (isNew) {
        newPublishersRevenue += r.revenue;
        if (hasSale) newPublishersWithSales++;
      } else {
        oldPublishersRevenue += r.revenue;
        if (hasSale) oldPublishersWithSales++;
      }
      seenPublishers.add(r.publisherKey);
    }

    const prevRev =
      summaries.length > 0 ? summaries[summaries.length - 1].totalRevenue : 0;
    const revChangePct =
      prevRev > 0
        ? Number((((totalRevenue - prevRev) / prevRev) * 100).toFixed(1))
        : null;

    summaries.push({
      tabName: rows[0]?.tabName || monthKey,
      monthLabel: rows[0]?.monthLabel || monthKey,
      monthKey,
      totalRevenue,
      totalCommission,
      totalClicks,
      transactions,
      publishersListed: rows.length,
      publishersWithSales,
      newPublishersRevenue,
      oldPublishersRevenue,
      newPublishersWithSales,
      oldPublishersWithSales,
      newShareOfRevenue:
        totalRevenue > 0
          ? Number(((newPublishersRevenue / totalRevenue) * 100).toFixed(1))
          : 0,
      revenueChangePct: revChangePct,
    });
  }

  return summaries;
}
