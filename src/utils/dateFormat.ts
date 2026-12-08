import { parseJoinDateMonth } from '../services/sheetsApi';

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
  const iso = s.match(/^(\d{4})-(\d{2})-\d{2}/);
  if (iso) {
    return new Date(`${iso[1]}-${iso[2]}-01T12:00:00`).toLocaleDateString(
      'en-US',
      { month: 'short', year: 'numeric' }
    );
  }
  const hasYear =
    /\b(19|20)\d{2}\b/.test(s) ||
    /\d{1,2}[-/]\d{1,2}[-/]\d{2}\b/.test(s) ||
    /^\d{5}(?:\.\d+)?$/.test(s) ||
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+['’]?\d{2}\b/i.test(
      s
    );
  const parsed = parseJoinDateMonth(s);
  if (parsed && hasYear) return parsed.monthLabel;
  return s.length > 14 ? `${s.slice(0, 14)}…` : s;
}
