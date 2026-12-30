import { parseJoinDateMonth } from '../services/sheetsApi';

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function expandTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

function isValidUtcDate(year: number, monthIdx: number, day: number): boolean {
  if (year < 2000 || year > 2050 || monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, monthIdx, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === monthIdx &&
    dt.getUTCDate() === day
  );
}

function toIsoDate(year: number, monthIdx: number, day: number): string | null {
  if (!isValidUtcDate(year, monthIdx, day)) return null;
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parse almost any spreadsheet/tracker date format into a canonical ISO date
 * string (`YYYY-MM-DD`) in pure UTC without timezone-dependent `Date.parse`.
 * Handles Excel serials, ISO, timestamps, DD-MMM-YYYY, DD-MMM-YY (e.g. "12-Nov-26"),
 * MMM DD YYYY/YY, MMM YYYY, MM/DD/YYYY, DD/MM/YYYY, MM/DD/YY, and DD/MM/YY.
 */
export function parseDateToIso(raw?: string | number | null): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(
      /(?:T|\s+)\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i,
      ''
    )
    .trim();
  if (!cleaned || cleaned === '—' || cleaned === '-' || cleaned === '--') {
    return null;
  }

  // Excel / Google Sheets numeric serial date (e.g. 44927..65000 -> ~2023..2077)
  if (/^\d{5}(?:\.\d+)?$/.test(cleaned)) {
    const serial = Math.floor(Number(cleaned));
    if (serial >= 35000 && serial <= 65000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const isoFull = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoFull) {
    return toIsoDate(
      Number(isoFull[1]),
      Number(isoFull[2]) - 1,
      Number(isoFull[3])
    );
  }

  // YYYY-MM or YYYY/MM
  const isoMonth = cleaned.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (isoMonth) {
    return toIsoDate(Number(isoMonth[1]), Number(isoMonth[2]) - 1, 1);
  }

  // DD-MMM-YYYY, DD MMM YYYY, DD-MMM-YY, DD/MMM/YY (e.g. "27-Nov-2023", "12-Nov-26")
  const dmyText = cleaned.match(
    /^(\d{1,2})[\s/.-]+([A-Za-z]+)[\s,/.-]+['’]?(\d{2}|\d{4})$/
  );
  if (dmyText) {
    const mIdx = MONTH_INDEX_MAP[dmyText[2].toLowerCase()];
    if (mIdx !== undefined) {
      const rawYear = Number(dmyText[3]);
      const year = dmyText[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
      return toIsoDate(year, mIdx, Number(dmyText[1]));
    }
  }

  // MMM DD, YYYY or MMM DD, YY (e.g. "Nov 12, 2026", "Nov 12, 26")
  const mdyText = cleaned.match(
    /^([A-Za-z]+)[\s/.-]+(\d{1,2})[\s,/.-]+['’]?(\d{2}|\d{4})$/
  );
  if (mdyText) {
    const mIdx = MONTH_INDEX_MAP[mdyText[1].toLowerCase()];
    if (mIdx !== undefined) {
      const rawYear = Number(mdyText[3]);
      const year = mdyText[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
      return toIsoDate(year, mIdx, Number(mdyText[2]));
    }
  }

  // MMM YYYY, MMMM YYYY, MMM '26 (e.g. "November 2026", "Nov-26")
  const myText = cleaned.match(
    /^([A-Za-z]+)[\s/.-]+['’]?(\d{2}|\d{4})$/
  );
  if (myText) {
    const mIdx = MONTH_INDEX_MAP[myText[1].toLowerCase()];
    if (mIdx !== undefined) {
      const rawYear = Number(myText[2]);
      const year = myText[2].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
      return toIsoDate(year, mIdx, 1);
    }
  }

  // Numeric DD/MM/YYYY, MM/DD/YYYY, DD/MM/YY, MM/DD/YY
  const slashMatch = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const rawYear = Number(slashMatch[3]);
    const year = slashMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    const month = a > 12 ? b : b > 12 ? a : a;
    const day = a > 12 ? a : b > 12 ? b : b;
    return toIsoDate(year, month - 1, day);
  }

  // MM/YYYY or MM-YYYY
  const monthYearSlash = cleaned.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (monthYearSlash) {
    return toIsoDate(Number(monthYearSlash[2]), Number(monthYearSlash[1]) - 1, 1);
  }

  return null;
}

/**
 * Parse a date (plus optional YYYY-MM fallback) into a UTC epoch timestamp in ms.
 * Returns `null` when missing/invalid so sorters can always push empty dates last.
 */
export function parseDateToTimestamp(
  raw?: string | number | null,
  fallbackMonthKey?: string | null
): number | null {
  const iso = parseDateToIso(raw);
  if (iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  if (fallbackMonthKey) {
    const km = String(fallbackMonthKey).trim().match(/^(\d{4})-(\d{2})$/);
    if (km) {
      return Date.UTC(Number(km[1]), Number(km[2]) - 1, 1);
    }
  }
  return null;
}

/**
 * Extract a canonical `YYYY-MM` month key from any date or month string.
 */
export function parseMonthToKey(raw?: string | number | null): string | null {
  const iso = parseDateToIso(raw);
  return iso ? iso.slice(0, 7) : null;
}

/**
 * Compare two nullable numeric values while ALWAYS placing null/undefined/NaN
 * values at the bottom regardless of ascending or descending direction.
 */
export function compareNullableNumber(
  a: number | null | undefined,
  b: number | null | undefined,
  dir: 'asc' | 'desc'
): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  if (a === b) return 0;
  return dir === 'asc' ? a - b : b - a;
}

/**
 * Compare two nullable strings (case-insensitive, natural numeric order) while
 * ALWAYS placing empty/null/undefined values at the bottom regardless of direction.
 */
export function compareNullableString(
  a?: string | null,
  b?: string | null,
  dir: 'asc' | 'desc' = 'asc'
): number {
  const sa = (a ?? '').trim();
  const sb = (b ?? '').trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  const cmp = sa.localeCompare(sb, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  return dir === 'asc' ? cmp : -cmp;
}

/**
 * Display a date string uniformly (e.g. "12 Nov 2026") while keeping month-only
 * values as "Nov 2026". Falls back to the trimmed raw string when unparseable.
 */
export function formatDisplayDate(
  raw?: string | number | null,
  fallback?: string
): string {
  const s = raw !== null && raw !== undefined ? String(raw).trim() : '';
  const iso = parseDateToIso(s);
  if (iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const hasExplicitDay =
      /^\d{5}(?:\.\d+)?$/.test(s) ||
      /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s) ||
      /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(s) ||
      /^\d{1,2}[\s/.-]+[A-Za-z]+/.test(s) ||
      /^[A-Za-z]+[\s/.-]+\d{1,2}[\s,/.-]+/.test(s);
    const monthShort = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(
      'en-US',
      { month: 'short', timeZone: 'UTC' }
    );
    return hasExplicitDay ? `${String(d).padStart(2, '0')} ${monthShort} ${y}` : `${monthShort} ${y}`;
  }
  return s || fallback || '—';
}

// Join date as a short "Mon YYYY" label (e.g. "Jan 2024") from the tracker's
// Join Date column. The sheet stores it in many shapes (Excel serial,
// DD/MM/YY, "Jan 2024", ISO); parseJoinDateMonth normalises the month, but
// it defaults a missing year to the current year, so only trust its label
// when the raw value actually carries a year (or is a serial). Otherwise
// show the stored value as-is. Never invent a date — empty stays "—".
export function formatJoinDate(raw?: string): string {
  if (!raw) return '—';
  const s = raw.trim();
  if (!s) return '—';
  const iso = parseDateToIso(s);
  if (iso) {
    const [y, m] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const hasYear =
    /\b(19|20)\d{2}\b/.test(s) ||
    /\d{1,2}[-/]\d{1,2}[-/]\d{2}\b/.test(s) ||
    /^\d{5}(?:\.\d+)?$/.test(s) ||
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/-]+['’]?\d{2}\b/i.test(
      s
    );
  const parsed = parseJoinDateMonth(s);
  if (parsed && hasYear) return parsed.monthLabel;
  return s.length > 14 ? `${s.slice(0, 14)}…` : s;
}
