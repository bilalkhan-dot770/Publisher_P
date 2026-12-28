import {
  DailyPerformanceRow,
  FxRatesConfig,
  LinkedSheet,
  PublisherInsight,
} from '../types/affiliate';
import { getRateToUsd } from '../components/UsdSummaryView';

export type EventScopeMode = 'exact' | 'window' | 'month';
export type EventBreakdownMode = 'region' | 'network_region';

export interface SpecialEventDef {
  id: string;
  name: string;
  category: 'peak' | 'seasonal' | 'regional';
  hasRegionalDates: boolean;
  windowBeforeDays: number;
  windowAfterDays: number;
  description: string;
  isCustom?: boolean;
  /** Default date when shared or fallback for regions */
  getDateForYearRegion: (year: number, region: string) => string;
}

export interface CustomEventStored {
  id: string;
  name: string;
  hasRegionalDates: boolean;
  defaultDateByYear: Record<number, string>; // YYYY-MM-DD
  windowBeforeDays: number;
  windowAfterDays: number;
  description?: string;
}

export type EventDateOverrides = Record<
  string,
  Record<number, Record<string, string>>
>; // eventId -> year -> region ('__ALL__' or region code) -> YYYY-MM-DD

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function addDaysIso(iso: string, delta: number): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const dt = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta)
  );
  return formatIsoDate(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
}

export function getNthWeekdayOfMonth(
  year: number,
  month1to12: number,
  weekday0to6: number,
  nth: number
): string {
  const firstDay = new Date(Date.UTC(year, month1to12 - 1, 1)).getUTCDay();
  const offset = (weekday0to6 - firstDay + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return formatIsoDate(year, month1to12, day);
}

export function getLastWeekdayOfMonth(
  year: number,
  month1to12: number,
  weekday0to6: number
): string {
  const lastDate = new Date(Date.UTC(year, month1to12, 0));
  const lastDayNum = lastDate.getUTCDate();
  const lastWeekday = lastDate.getUTCDay();
  const back = (lastWeekday - weekday0to6 + 7) % 7;
  return formatIsoDate(year, month1to12, lastDayNum - back);
}

export function getEasterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatIsoDate(year, month, day);
}

function getBlackFridayDate(year: number): string {
  // 4th Thursday is US Thanksgiving; Black Friday is the day after (handles Nov 1 = Fri correctly)
  const thanksgiving = getNthWeekdayOfMonth(year, 11, 4, 4);
  return addDaysIso(thanksgiving, 1);
}

function normReg(region: string): string {
  return region.trim().toUpperCase();
}

export const BUILTIN_SPECIAL_EVENTS: SpecialEventDef[] = [
  {
    id: 'black_friday',
    name: 'Black Friday',
    category: 'peak',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 2,
    description: '4th Friday of November across all regions',
    getDateForYearRegion: (year) => getBlackFridayDate(year),
  },
  {
    id: 'cyber_monday',
    name: 'Cyber Monday',
    category: 'peak',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 0,
    description: 'Monday immediately following Black Friday',
    getDateForYearRegion: (year) => addDaysIso(getBlackFridayDate(year), 3),
  },
  {
    id: 'bfcm',
    name: 'BFCM 4-Day Weekend',
    category: 'peak',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 3,
    description: 'Black Friday through Cyber Monday (4-day peak)',
    getDateForYearRegion: (year) => getBlackFridayDate(year),
  },
  {
    id: 'christmas',
    name: 'Christmas',
    category: 'peak',
    hasRegionalDates: false,
    windowBeforeDays: 7,
    windowAfterDays: 0,
    description: 'December 25 (window captures Dec 18–25 rush)',
    getDateForYearRegion: (year) => formatIsoDate(year, 12, 25),
  },
  {
    id: 'boxing_day',
    name: 'Boxing Day / Post-Xmas',
    category: 'peak',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 2,
    description: 'December 26 clearance peak (UK, CA, EU)',
    getDateForYearRegion: (year) => formatIsoDate(year, 12, 26),
  },
  {
    id: 'new_year',
    name: "New Year's Day",
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 2,
    description: 'January 1 New Year kickoff & Jan 1–3 sales',
    getDateForYearRegion: (year) => formatIsoDate(year, 1, 1),
  },
  {
    id: 'valentines',
    name: "Valentine's Day",
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 6,
    windowAfterDays: 0,
    description: 'February 14 (7-day gifting window Feb 8–14)',
    getDateForYearRegion: (year) => formatIsoDate(year, 2, 14),
  },
  {
    id: 'mothers_day',
    name: "Mother's Day",
    category: 'regional',
    hasRegionalDates: true,
    windowBeforeDays: 5,
    windowAfterDays: 0,
    description:
      'Region-specific date (UK Mothering Sun, US/CA/DE 2nd Sun May, PL May 26, RO Mar 8)',
    getDateForYearRegion: (year, region) => {
      const r = normReg(region);
      if (r === 'UK' || r === 'GB') {
        return addDaysIso(getEasterSunday(year), -21);
      }
      if (r === 'PL') return formatIsoDate(year, 5, 26);
      if (r === 'RO') return formatIsoDate(year, 3, 8);
      if (r === 'FR') return getLastWeekdayOfMonth(year, 5, 0);
      // US, CA, DE, IT, Global -> 2nd Sunday of May
      return getNthWeekdayOfMonth(year, 5, 0, 2);
    },
  },
  {
    id: 'fathers_day',
    name: "Father's Day",
    category: 'regional',
    hasRegionalDates: true,
    windowBeforeDays: 5,
    windowAfterDays: 0,
    description:
      'Region-specific date (US/UK/CA/FR 3rd Sun Jun, DE Ascension Day, PL Jun 23)',
    getDateForYearRegion: (year, region) => {
      const r = normReg(region);
      if (r === 'DE') return addDaysIso(getEasterSunday(year), 39);
      if (r === 'PL') return formatIsoDate(year, 6, 23);
      if (r === 'RO') return getNthWeekdayOfMonth(year, 5, 0, 2);
      // US, UK, CA, FR, Global -> 3rd Sunday of June
      return getNthWeekdayOfMonth(year, 6, 0, 3);
    },
  },
  {
    id: 'easter',
    name: 'Easter Weekend',
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 3,
    windowAfterDays: 1,
    description: 'Good Friday through Easter Monday',
    getDateForYearRegion: (year) => getEasterSunday(year),
  },
  {
    id: 'memorial_day',
    name: 'Memorial / Spring Bank Holiday',
    category: 'regional',
    hasRegionalDates: true,
    windowBeforeDays: 2,
    windowAfterDays: 0,
    description: 'Last Monday of May (US Memorial Day & UK Spring Bank Holiday)',
    getDateForYearRegion: (year, region) => {
      const r = normReg(region);
      if (r === 'CA') {
        // Victoria Day: Monday preceding May 25
        const may24 = new Date(Date.UTC(year, 4, 24));
        const back = (may24.getUTCDay() - 1 + 7) % 7;
        return formatIsoDate(year, 5, 24 - back);
      }
      return getLastWeekdayOfMonth(year, 5, 1);
    },
  },
  {
    id: 'prime_day',
    name: 'Mid-Year / Prime Day Sale',
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 1,
    description: 'Mid-July retail event (adjust exact date via calendar picker)',
    getDateForYearRegion: (year) => formatIsoDate(year, 7, 15),
  },
  {
    id: 'back_to_school',
    name: 'Back to School',
    category: 'regional',
    hasRegionalDates: true,
    windowBeforeDays: 3,
    windowAfterDays: 7,
    description: 'Early Aug for US/CA, late Aug for UK & Europe',
    getDateForYearRegion: (year, region) => {
      const r = normReg(region);
      if (r === 'US' || r === 'CA') return formatIsoDate(year, 8, 1);
      return formatIsoDate(year, 8, 24);
    },
  },
  {
    id: 'halloween',
    name: 'Halloween',
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 5,
    windowAfterDays: 0,
    description: 'October 31 seasonal promos',
    getDateForYearRegion: (year) => formatIsoDate(year, 10, 31),
  },
  {
    id: 'singles_day',
    name: "Singles' Day (11.11)",
    category: 'seasonal',
    hasRegionalDates: false,
    windowBeforeDays: 0,
    windowAfterDays: 1,
    description: 'November 11 global shopping event',
    getDateForYearRegion: (year) => formatIsoDate(year, 11, 11),
  },
];

const CUSTOM_EVENTS_KEY = 'affiliatepulse_custom_events_v1';
const EVENT_OVERRIDES_KEY = 'affiliatepulse_event_date_overrides_v1';
const MANUAL_DAILY_KEY = 'affiliatepulse_manual_daily_rows_v1';

export function loadCustomEvents(): CustomEventStored[] {
  try {
    const raw = localStorage.getItem(CUSTOM_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomEvents(events: CustomEventStored[]): void {
  try {
    localStorage.setItem(CUSTOM_EVENTS_KEY, JSON.stringify(events));
  } catch {
    // ignore
  }
}

export function loadEventDateOverrides(): EventDateOverrides {
  try {
    const raw = localStorage.getItem(EVENT_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveEventDateOverrides(overrides: EventDateOverrides): void {
  try {
    localStorage.setItem(EVENT_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // ignore
  }
}

export function loadManualDailyRows(): DailyPerformanceRow[] {
  try {
    const raw = localStorage.getItem(MANUAL_DAILY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveManualDailyRows(rows: DailyPerformanceRow[]): void {
  try {
    localStorage.setItem(MANUAL_DAILY_KEY, JSON.stringify(rows));
  } catch {
    // ignore
  }
}

export function toEventDefFromCustom(c: CustomEventStored): SpecialEventDef {
  return {
    id: c.id,
    name: c.name,
    category: c.hasRegionalDates ? 'regional' : 'seasonal',
    hasRegionalDates: c.hasRegionalDates,
    windowBeforeDays: c.windowBeforeDays,
    windowAfterDays: c.windowAfterDays,
    description: c.description || 'Custom tracked event',
    isCustom: true,
    getDateForYearRegion: (year) => {
      if (c.defaultDateByYear[year]) return c.defaultDateByYear[year];
      const anyKey = Object.keys(c.defaultDateByYear)[0];
      if (anyKey) {
        const suffix = c.defaultDateByYear[Number(anyKey)].slice(4); // -MM-DD
        return `${year}${suffix}`;
      }
      return formatIsoDate(year, 11, 27);
    },
  };
}

export function resolveEventDateForRegion(
  eventDef: SpecialEventDef,
  year: number,
  region: string,
  overrides: EventDateOverrides
): string {
  const byEvent = overrides[eventDef.id]?.[year];
  if (byEvent) {
    const regionOverride = byEvent[region];
    if (regionOverride?.startsWith(`${year}-`)) return regionOverride;
    const allOverride = byEvent.__ALL__;
    if (!eventDef.hasRegionalDates && allOverride?.startsWith(`${year}-`)) return allOverride;
  }
  return eventDef.getDateForYearRegion(year, region);
}

export function getWindowDatesSet(
  centerIso: string,
  beforeDays: number,
  afterDays: number
): Set<string> {
  const set = new Set<string>();
  for (let d = -beforeDays; d <= afterDays; d++) {
    set.add(addDaysIso(centerIso, d));
  }
  return set;
}

export type EventDataSource =
  | 'exact_date'
  | 'event_window'
  | 'month_fallback'
  | 'no_data';

export function isMonthInProgress(monthKey: string, now: Date = new Date()): boolean {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]); // 1..12
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1; // 1..12
  const todayDay = now.getDate();
  if (year > todayYear || (year === todayYear && month > todayMonth)) {
    return true;
  }
  if (year === todayYear && month === todayMonth) {
    const lastDayOfMonth = new Date(year, month, 0).getDate();
    return todayDay < lastDayOfMonth;
  }
  return false;
}

export function getDataCheckReasons(metrics: {
  usdRevenue: number;
  usdCommission: number;
  clicks: number;
  orders: number;
}): string[] {
  const reasons: string[] = [];
  const cr = metrics.clicks > 0 ? (metrics.orders / metrics.clicks) * 100 : 0;
  if (metrics.clicks > 0 && cr > 100) {
    reasons.push('Conversion rate above 100% (orders > clicks)');
  } else if (metrics.orders > 0 && metrics.clicks === 0) {
    reasons.push('Orders recorded with 0 clicks');
  }
  if (
    (metrics.usdRevenue > 0 && metrics.usdCommission > metrics.usdRevenue) ||
    (metrics.usdRevenue === 0 && metrics.usdCommission > 0)
  ) {
    reasons.push('Commission higher than sales');
  }
  return reasons;
}

export interface EventRegionMetric {
  region: string;
  baseRegion: string;
  network?: string;
  currency: string;
  eventDate: string;
  prevYearEventDate: string;
  windowStart: string;
  windowEnd: string;
  dataSource: EventDataSource;
  prevDataSource: EventDataSource;
  sheetNames: string[];
  localRevenue: number;
  usdRevenue: number;
  usdCommission: number;
  clicks: number;
  orders: number;
  conversionRate: number;
  aovUsd: number;
  epcUsd: number;
  roas: number | null;
  sharePct: number;
  prevUsdRevenue: number;
  prevUsdCommission: number;
  yoyPct: number | null;
  prevOrders: number;
  prevClicks: number;
  dailyRowsCount: number;
  isCurrentInProgress: boolean;
  isPrevInProgress: boolean;
  isComparable: boolean;
  checkData: boolean;
  checkDataReasons: string[];
  prevCheckData: boolean;
  prevCheckDataReasons: string[];
}

export interface EventTopPublisher {
  uid: string;
  sheetId: string;
  sheetName: string;
  publisherName: string;
  publisherId?: string;
  region: string;
  network: string;
  currency: string;
  localRevenue: number;
  usdRevenue: number;
  usdCommission: number;
  clicks: number;
  orders: number;
  conversionRate: number;
  source: 'daily' | 'monthly';
  insight?: PublisherInsight;
  /** When the publisher joined (from the tracker's Join Date column). */
  joinDate?: string;
}

// One row per publisher with BOTH years side by side, for outreach:
// current is the event month this year, prev the same month last year.
// Either side is null when the publisher had no sales in that year
// (prev null = new this year; current null = dropped this year).
// salesChangePct is null only when there is no prior-year figure;
// a dropped publisher (current $0, prev > $0) reads -100%.
export interface EventTopPublisherYoY {
  uid: string;
  sheetId: string;
  sheetName: string;
  publisherName: string;
  publisherId?: string;
  region: string;
  network: string;
  currency: string;
  prevCurrency: string;
  /** Join date of the publisher (current year's if present, else last year's). */
  joinDate?: string;
  current: EventTopPublisher | null;
  prev: EventTopPublisher | null;
  salesChangePct: number | null;
}

interface AggBucket {
  localRevenue: number;
  usdRevenue: number;
  usdCommission: number;
  clicks: number;
  orders: number;
  dailyRowsCount: number;
  source: EventDataSource;
}

function aggregateSheetForDate(
  sheet: LinkedSheet,
  dailyRows: DailyPerformanceRow[],
  targetIso: string,
  scope: EventScopeMode,
  windowBefore: number,
  windowAfter: number,
  fxRates: FxRatesConfig,
  // Month key to use for the monthly fallback when it differs from the
  // target date's month (prior-year fallback: same calendar month as the
  // current event month in year - 1). Daily matching always uses targetIso.
  fallbackMonthKey?: string
): AggBucket {
  const rate = getRateToUsd(sheet.currency, fxRates);
  const monthKey = fallbackMonthKey ?? targetIso.slice(0, 7);

  if (scope !== 'month' && dailyRows.length > 0) {
    const allowedDates =
      scope === 'window'
        ? getWindowDatesSet(targetIso, windowBefore, windowAfter)
        : new Set([targetIso]);

    const matched = dailyRows.filter((d) => allowedDates.has(d.dateKey));
    if (matched.length > 0) {
      let localRev = 0;
      let comm = 0;
      let clicks = 0;
      let orders = 0;
      for (const r of matched) {
        localRev += r.revenue;
        comm += r.commission;
        clicks += r.clicks;
        orders += r.transactions;
      }
      return {
        localRevenue: localRev,
        usdRevenue: localRev * rate,
        usdCommission: comm * rate,
        clicks,
        orders,
        dailyRowsCount: matched.length,
        source: scope === 'window' ? 'event_window' : 'exact_date',
      };
    }
  }

  // Fallback to Monthly Summary / Publisher rows for that event month
  const summaryMatch = sheet.summaryRows.find((s) => s.monthKey === monthKey);
  if (
    summaryMatch &&
    (summaryMatch.totalRevenue > 0 ||
      summaryMatch.totalClicks > 0 ||
      summaryMatch.transactions > 0)
  ) {
    return {
      localRevenue: summaryMatch.totalRevenue,
      usdRevenue: summaryMatch.totalRevenue * rate,
      usdCommission: summaryMatch.totalCommission * rate,
      clicks: summaryMatch.totalClicks,
      orders: summaryMatch.transactions,
      dailyRowsCount: 0,
      source: 'month_fallback',
    };
  }

  // Check if publisherRows have data for that month even if summaryRows missed it
  const pubMonthRows = sheet.publisherRows.filter((p) => p.monthKey === monthKey);
  if (pubMonthRows.length > 0) {
    let localRev = 0;
    let comm = 0;
    let clicks = 0;
    let orders = 0;
    for (const p of pubMonthRows) {
      localRev += p.revenue;
      comm += p.commission;
      clicks += p.clicks;
      orders += p.transactions;
    }
    if (localRev > 0 || clicks > 0 || orders > 0) {
      return {
        localRevenue: localRev,
        usdRevenue: localRev * rate,
        usdCommission: comm * rate,
        clicks,
        orders,
        dailyRowsCount: 0,
        source: 'month_fallback',
      };
    }
  }

  return {
    localRevenue: 0,
    usdRevenue: 0,
    usdCommission: 0,
    clicks: 0,
    orders: 0,
    dailyRowsCount: 0,
    source: 'no_data',
  };
}

export function buildEventRegionComparison(params: {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  manualDailyRows: DailyPerformanceRow[];
  eventDef: SpecialEventDef;
  year: number;
  scope: EventScopeMode;
  overrides: EventDateOverrides;
  fxRates: FxRatesConfig;
  breakdown?: EventBreakdownMode;
}): {
  regions: EventRegionMetric[];
  topPublishers: EventTopPublisher[];
  prevTopPublishers: EventTopPublisher[];
  mergedTopPublishers: EventTopPublisherYoY[];
  totals: {
    usdRevenue: number;
    prevUsdRevenue: number;
    yoyPct: number | null;
    usdCommission: number;
    prevUsdCommission: number;
    prevClicks: number;
    prevOrders: number;
    clicks: number;
    orders: number;
    conversionRate: number;
    aovUsd: number;
    epcUsd: number;
    roas: number | null;
    exactDataRegions: number;
    monthFallbackRegions: number;
    isInProgress: boolean;
    comparableRegionsCount: number;
    missingPrevYearRegionsCount: number;
    missingPrevYearRegionNames: string[];
    likeForLikeUsdRevenue: number;
    likeForLikePrevUsdRevenue: number;
    likeForLikeSalesPct: number | null;
    likeForLikeOrders: number;
    likeForLikePrevOrders: number;
    likeForLikeOrdersPct: number | null;
    likeForLikeClicks: number;
    likeForLikePrevClicks: number;
    likeForLikeClicksPct: number | null;
    likeForLikeCommission: number;
    likeForLikePrevCommission: number;
    likeForLikeCommissionPct: number | null;
    dataWarningRegionsCount: number;
    dataWarningRegionNames: string[];
    ordersCheckData: boolean;
    commissionCheckData: boolean;
  };
} {
  const {
    sheets,
    insights,
    manualDailyRows,
    eventDef,
    year,
    scope,
    overrides,
    fxRates,
    breakdown = 'region',
  } = params;

  // Index daily rows by sheetId
  const dailyBySheet = new Map<string, DailyPerformanceRow[]>();
  for (const s of sheets) {
    dailyBySheet.set(s.id, [...(s.dailyRows || [])]);
  }
  for (const md of manualDailyRows) {
    const arr = dailyBySheet.get(md.sheetId);
    if (arr) {
      arr.push(md);
    } else {
      dailyBySheet.set(md.sheetId, [md]);
    }
  }

  // Group sheets either by Region (combined across networks) or by Network + Region (separate)
  const sheetsByGroup = new Map<
    string,
    { baseRegion: string; network?: string; groupSheets: LinkedSheet[] }
  >();
  for (const s of sheets) {
    const baseRegion = (s.region || 'Global').trim() || 'Global';
    const net = (s.network || 'Other').trim() || 'Other';
    const groupKey =
      breakdown === 'network_region' ? `${net} ${baseRegion}` : baseRegion;
    const existing = sheetsByGroup.get(groupKey);
    if (existing) {
      existing.groupSheets.push(s);
    } else {
      sheetsByGroup.set(groupKey, {
        baseRegion,
        network: breakdown === 'network_region' ? net : undefined,
        groupSheets: [s],
      });
    }
  }

  const rawRegions: Omit<EventRegionMetric, 'sharePct'>[] = [];

  for (const [groupKey, groupInfo] of sheetsByGroup.entries()) {
    const { baseRegion, network, groupSheets: regSheets } = groupInfo;
    const eventDate = resolveEventDateForRegion(
      eventDef,
      year,
      baseRegion,
      overrides
    );
    const prevYearEventDate = resolveEventDateForRegion(
      eventDef,
      year - 1,
      baseRegion,
      overrides
    );
    const windowStart =
      scope === 'window'
        ? addDaysIso(eventDate, -eventDef.windowBeforeDays)
        : eventDate;
    const windowEnd =
      scope === 'window'
        ? addDaysIso(eventDate, eventDef.windowAfterDays)
        : eventDate;

    // Prior-year month fallback: the prior-year event date can fall in a
    // different calendar month than the current event month (Cyber Monday
    // 2026 is 30 Nov 2026 but Cyber Monday 2025 was 1 Dec 2025). When there
    // are no daily rows for the exact prior-year date/window, the monthly
    // fallback must read the SAME calendar month as the current event month
    // in year - 1 (e.g. November 2025), never the prior-year event date's
    // month (December 2025 has no data). Exact-date/window aggregation with
    // real daily rows is unaffected — only the month fallback is redirected.
    const prevFallbackMonthKey = `${year - 1}-${eventDate.slice(5, 7)}`;

    let localRevenue = 0;
    let usdRevenue = 0;
    let usdCommission = 0;
    let clicks = 0;
    let orders = 0;
    let dailyRowsCount = 0;
    let curSource: EventDataSource = 'no_data';

    let prevUsdRevenue = 0;
    let prevUsdCommission = 0;
    let prevOrders = 0;
    let prevClicks = 0;
    let prevSource: EventDataSource = 'no_data';

    for (const s of regSheets) {
      const sDaily = dailyBySheet.get(s.id) || [];
      const cur = aggregateSheetForDate(
        s,
        sDaily,
        eventDate,
        scope,
        eventDef.windowBeforeDays,
        eventDef.windowAfterDays,
        fxRates
      );
      const prev = aggregateSheetForDate(
        s,
        sDaily,
        prevYearEventDate,
        scope,
        eventDef.windowBeforeDays,
        eventDef.windowAfterDays,
        fxRates,
        prevFallbackMonthKey
      );

      localRevenue += cur.localRevenue;
      usdRevenue += cur.usdRevenue;
      usdCommission += cur.usdCommission;
      clicks += cur.clicks;
      orders += cur.orders;
      dailyRowsCount += cur.dailyRowsCount;
      if (
        cur.source === 'exact_date' ||
        cur.source === 'event_window' ||
        (cur.source === 'month_fallback' && curSource === 'no_data')
      ) {
        curSource = cur.source;
      }

      prevUsdRevenue += prev.usdRevenue;
      prevUsdCommission += prev.usdCommission;
      prevOrders += prev.orders;
      prevClicks += prev.clicks;
      if (
        prev.source === 'exact_date' ||
        prev.source === 'event_window' ||
        (prev.source === 'month_fallback' && prevSource === 'no_data')
      ) {
        prevSource = prev.source;
      }
    }

    const conversionRate = clicks > 0 ? (orders / clicks) * 100 : 0;
    const aovUsd = orders > 0 ? usdRevenue / orders : 0;
    const epcUsd = clicks > 0 ? usdRevenue / clicks : 0;
    const roas = usdCommission > 0 ? usdRevenue / usdCommission : null;

    const isMonthBasisRow = scope === 'month' || curSource === 'month_fallback';
    const isPrevMonthBasisRow = scope === 'month' || prevSource === 'month_fallback';
    const isCurrentInProgress =
      isMonthBasisRow && isMonthInProgress(eventDate.slice(0, 7));
    const isPrevInProgress =
      isPrevMonthBasisRow && isMonthInProgress(prevFallbackMonthKey);
    const isComparable =
      curSource !== 'no_data' &&
      prevSource !== 'no_data' &&
      isCurrentInProgress === isPrevInProgress;

    const checkDataReasons = getDataCheckReasons({
      usdRevenue,
      usdCommission,
      clicks,
      orders,
    });
    const prevCheckDataReasons = getDataCheckReasons({
      usdRevenue: prevUsdRevenue,
      usdCommission: prevUsdCommission,
      clicks: prevClicks,
      orders: prevOrders,
    });

    const yoyPct =
      isComparable && prevUsdRevenue > 0
        ? ((usdRevenue - prevUsdRevenue) / prevUsdRevenue) * 100
        : null;

    rawRegions.push({
      region: groupKey,
      baseRegion,
      network,
      currency: regSheets[0]?.currency || '$',
      eventDate,
      prevYearEventDate,
      windowStart,
      windowEnd,
      dataSource: curSource,
      prevDataSource: prevSource,
      sheetNames: regSheets.map((s) =>
        breakdown === 'network_region' ? s.name : `${s.network} (${s.name})`
      ),
      localRevenue,
      usdRevenue,
      usdCommission,
      clicks,
      orders,
      conversionRate,
      aovUsd,
      epcUsd,
      roas,
      prevUsdRevenue,
      prevUsdCommission,
      yoyPct,
      prevOrders,
      prevClicks,
      dailyRowsCount,
      isCurrentInProgress,
      isPrevInProgress,
      isComparable,
      checkData: checkDataReasons.length > 0,
      checkDataReasons,
      prevCheckData: prevCheckDataReasons.length > 0,
      prevCheckDataReasons,
    });
  }

  const totalUsd = rawRegions.reduce((s, r) => s + r.usdRevenue, 0);
  const regions: EventRegionMetric[] = rawRegions
    .map((r) => ({
      ...r,
      sharePct: totalUsd > 0 ? (r.usdRevenue / totalUsd) * 100 : 0,
    }))
    .sort((a, b) => b.usdRevenue - a.usdRevenue || a.region.localeCompare(b.region));

  const prevTotalUsd = regions.reduce((s, r) => s + r.prevUsdRevenue, 0);
  const prevTotalCommission = regions.reduce((s, r) => s + r.prevUsdCommission, 0);
  const prevTotalClicks = regions.reduce((s, r) => s + r.prevClicks, 0);
  const prevTotalOrders = regions.reduce((s, r) => s + r.prevOrders, 0);
  const totalComm = regions.reduce((s, r) => s + r.usdCommission, 0);
  const totalClicks = regions.reduce((s, r) => s + r.clicks, 0);
  const totalOrders = regions.reduce((s, r) => s + r.orders, 0);

  // Top Publishers for the event across regions, built per period so the
  // prior-year tab can show that month's own publishers. The prior-year
  // period uses the same month the prior-year figures were aggregated
  // from: the exact prior-year event date for daily/window data,
  // otherwise the same calendar month as the current event month in
  // year - 1.
  const insightBySheetPub = new Map<string, PublisherInsight>();
  for (const ins of insights) {
    insightBySheetPub.set(`${ins.sheetId}::${ins.publisherName.toLowerCase().trim()}`, ins);
  }

  const buildTopPublishers = (
    period: 'current' | 'prev'
  ): EventTopPublisher[] => {
    const topPubMap = new Map<string, EventTopPublisher>();

    for (const regMetric of regions) {
      if (period === 'prev' && regMetric.prevDataSource === 'no_data') continue;
      const dateIso =
        period === 'current'
          ? regMetric.eventDate
          : regMetric.prevYearEventDate;
      const monthKey =
        period === 'current'
          ? regMetric.eventDate.slice(0, 7)
          : regMetric.prevDataSource === 'month_fallback'
            ? `${year - 1}-${regMetric.eventDate.slice(5, 7)}`
            : regMetric.prevYearEventDate.slice(0, 7);
      const regSheets = sheetsByGroup.get(regMetric.region)?.groupSheets || [];
      const allowedDates =
        scope === 'window'
          ? getWindowDatesSet(
              dateIso,
              eventDef.windowBeforeDays,
              eventDef.windowAfterDays
            )
          : new Set([dateIso]);

      for (const s of regSheets) {
        const rate = getRateToUsd(s.currency, fxRates);
        const dailyPubs =
          scope !== 'month'
            ? (dailyBySheet.get(s.id) || []).filter(
                (d) => d.publisherName && allowedDates.has(d.dateKey)
              )
            : [];

        if (dailyPubs.length > 0) {
          for (const d of dailyPubs) {
            const pName = d.publisherName!;
            const key = `${s.id}::${pName.toLowerCase().trim()}`;
            const ins = insightBySheetPub.get(key);
            const cur = topPubMap.get(key) || {
              uid: ins?.uid || `${s.id}::evt::${d.publisherId || pName}`,
              sheetId: s.id,
              sheetName: s.name,
              publisherName: pName,
              publisherId: d.publisherId || ins?.publisherId,
              region: regMetric.baseRegion,
              network: s.network,
              currency: s.currency,
              localRevenue: 0,
              usdRevenue: 0,
              usdCommission: 0,
              clicks: 0,
              orders: 0,
              conversionRate: 0,
              source: 'daily' as const,
              insight: ins,
              joinDate: ins?.joinDate,
            };
            cur.localRevenue += d.revenue;
            cur.usdRevenue += d.revenue * rate;
            cur.usdCommission += d.commission * rate;
            cur.clicks += d.clicks;
            cur.orders += d.transactions;
            cur.conversionRate =
              cur.clicks > 0 ? (cur.orders / cur.clicks) * 100 : 0;
            topPubMap.set(key, cur);
          }
        } else {
          // Fallback: publishers in that event month
          for (const p of s.publisherRows) {
            if (p.monthKey !== monthKey) continue;
            if (p.revenue <= 0 && p.clicks <= 0 && p.transactions <= 0) continue;
            const key = `${s.id}::${p.publisherName.toLowerCase().trim()}`;
            const ins = insightBySheetPub.get(key);
            const cur = topPubMap.get(key) || {
              uid: ins?.uid || `${s.id}::${p.publisherKey}`,
              sheetId: s.id,
              sheetName: s.name,
              publisherName: p.publisherName,
              publisherId: p.publisherId || ins?.publisherId,
              region: regMetric.baseRegion,
              network: s.network,
              currency: s.currency,
              localRevenue: 0,
              usdRevenue: 0,
              usdCommission: 0,
              clicks: 0,
              orders: 0,
              conversionRate: 0,
              source: 'monthly' as const,
              insight: ins,
              joinDate: p.joinDate || ins?.joinDate,
            };
            cur.localRevenue += p.revenue;
            cur.usdRevenue += p.revenue * rate;
            cur.usdCommission += p.commission * rate;
            cur.clicks += p.clicks;
            cur.orders += p.transactions;
            cur.conversionRate =
              cur.clicks > 0 ? (cur.orders / cur.clicks) * 100 : 0;
            topPubMap.set(key, cur);
          }
        }
      }
    }

    return Array.from(topPubMap.values()).sort(
      (a, b) => b.usdRevenue - a.usdRevenue || b.clicks - a.clicks
    );
  };

  const topPublishers = buildTopPublishers('current');
  const prevTopPublishers = buildTopPublishers('prev');

  // Merge both years into one row per publisher (matched by publisher id
  // — falling back to the name — within the same sheet), so the
  // Top Publishers table can show this year over last year in every row.
  // Default order is current-year sales descending; publishers that
  // dropped to $0 this year sink to the bottom, ordered by prior-year
  // sales descending.
  const yoyKey = (p: EventTopPublisher) =>
    `${p.sheetId}::${(p.publisherId || p.publisherName).toLowerCase().trim()}`;
  const mergedMap = new Map<string, EventTopPublisherYoY>();
  for (const p of topPublishers) {
    mergedMap.set(yoyKey(p), {
      uid: p.uid,
      sheetId: p.sheetId,
      sheetName: p.sheetName,
      publisherName: p.publisherName,
      publisherId: p.publisherId,
      region: p.region,
      network: p.network,
      currency: p.currency,
      prevCurrency: p.currency,
      joinDate: p.joinDate,
      current: p,
      prev: null,
      salesChangePct: null,
    });
  }
  for (const p of prevTopPublishers) {
    const key = yoyKey(p);
    const existing = mergedMap.get(key);
    if (existing) {
      existing.prev = p;
      existing.prevCurrency = p.currency;
      if (!existing.publisherId) existing.publisherId = p.publisherId;
      if (!existing.joinDate) existing.joinDate = p.joinDate;
      existing.salesChangePct =
        p.usdRevenue > 0 && existing.current
          ? ((existing.current.usdRevenue - p.usdRevenue) / p.usdRevenue) * 100
          : null;
    } else {
      mergedMap.set(key, {
        uid: p.uid,
        sheetId: p.sheetId,
        sheetName: p.sheetName,
        publisherName: p.publisherName,
        publisherId: p.publisherId,
        region: p.region,
        network: p.network,
        currency: p.currency,
        prevCurrency: p.currency,
        joinDate: p.joinDate,
        current: null,
        prev: p,
        salesChangePct: p.usdRevenue > 0 ? -100 : null,
      });
    }
  }
  const mergedTopPublishers = Array.from(mergedMap.values()).sort(
    (a, b) =>
      (b.current?.usdRevenue ?? 0) - (a.current?.usdRevenue ?? 0) ||
      (b.prev?.usdRevenue ?? 0) - (a.prev?.usdRevenue ?? 0)
  );

  const comparableRegions = regions.filter((r) => r.isComparable);
  const missingPrevRegions = regions.filter(
    (r) => r.dataSource !== 'no_data' && r.prevDataSource === 'no_data'
  );
  const warningRegions = regions.filter((r) => r.checkData);
  const isInProgress =
    regions.some((r) => r.isCurrentInProgress && r.dataSource !== 'no_data') ||
    (regions.length > 0 && regions.every((r) => r.isCurrentInProgress));

  const lflCurRev = comparableRegions.reduce((s, r) => s + r.usdRevenue, 0);
  const lflPrevRev = comparableRegions.reduce((s, r) => s + r.prevUsdRevenue, 0);
  const lflCurOrders = comparableRegions.reduce((s, r) => s + r.orders, 0);
  const lflPrevOrders = comparableRegions.reduce((s, r) => s + r.prevOrders, 0);
  const lflCurClicks = comparableRegions.reduce((s, r) => s + r.clicks, 0);
  const lflPrevClicks = comparableRegions.reduce((s, r) => s + r.prevClicks, 0);
  const lflCurComm = comparableRegions.reduce((s, r) => s + r.usdCommission, 0);
  const lflPrevComm = comparableRegions.reduce((s, r) => s + r.prevUsdCommission, 0);

  const lflPct = (cur: number, prev: number): number | null =>
    comparableRegions.length > 0 && prev > 0 ? ((cur - prev) / prev) * 100 : null;

  const ordersCheckData = regions.some(
    (r) =>
      r.checkDataReasons.some((reason) => reason.includes('Conversion rate') || reason.includes('0 clicks'))
  );
  const commissionCheckData = regions.some(
    (r) => r.checkDataReasons.some((reason) => reason.includes('Commission higher'))
  );

  return {
    regions,
    topPublishers,
    prevTopPublishers,
    mergedTopPublishers,
    totals: {
      usdRevenue: totalUsd,
      prevUsdRevenue: prevTotalUsd,
      yoyPct: lflPct(lflCurRev, lflPrevRev),
      usdCommission: totalComm,
      prevUsdCommission: prevTotalCommission,
      prevClicks: prevTotalClicks,
      prevOrders: prevTotalOrders,
      clicks: totalClicks,
      orders: totalOrders,
      conversionRate: totalClicks > 0 ? (totalOrders / totalClicks) * 100 : 0,
      aovUsd: totalOrders > 0 ? totalUsd / totalOrders : 0,
      epcUsd: totalClicks > 0 ? totalUsd / totalClicks : 0,
      roas: totalComm > 0 ? totalUsd / totalComm : null,
      exactDataRegions: regions.filter(
        (r) => r.dataSource === 'exact_date' || r.dataSource === 'event_window'
      ).length,
      monthFallbackRegions: regions.filter(
        (r) => r.dataSource === 'month_fallback'
      ).length,
      isInProgress,
      comparableRegionsCount: comparableRegions.length,
      missingPrevYearRegionsCount: missingPrevRegions.length,
      missingPrevYearRegionNames: missingPrevRegions.map((r) => r.region),
      likeForLikeUsdRevenue: lflCurRev,
      likeForLikePrevUsdRevenue: lflPrevRev,
      likeForLikeSalesPct: lflPct(lflCurRev, lflPrevRev),
      likeForLikeOrders: lflCurOrders,
      likeForLikePrevOrders: lflPrevOrders,
      likeForLikeOrdersPct: lflPct(lflCurOrders, lflPrevOrders),
      likeForLikeClicks: lflCurClicks,
      likeForLikePrevClicks: lflPrevClicks,
      likeForLikeClicksPct: lflPct(lflCurClicks, lflPrevClicks),
      likeForLikeCommission: lflCurComm,
      likeForLikePrevCommission: lflPrevComm,
      likeForLikeCommissionPct: lflPct(lflCurComm, lflPrevComm),
      dataWarningRegionsCount: warningRegions.length,
      dataWarningRegionNames: warningRegions.map((r) => r.region),
      ordersCheckData,
      commissionCheckData,
    },
  };
}


// ---- Best Region per Event ----
// One row per event with every region's figures for the selected year(s),
// so the Events tab can answer "which region runs best on which event".
// Each (event, year) pair reuses buildEventRegionComparison and keeps only
// its region metrics (sales in USD + native currency, YoY vs year - 1).
// The change BETWEEN two selected years is derived in the view from the
// two years' USD sales, so it compares exactly the years the user picked.
export interface BestRegionYearData {
  year: number;
  regions: EventRegionMetric[];
  totalUsd: number;
}

export interface BestRegionEventRow {
  eventId: string;
  eventName: string;
  category: string;
  years: BestRegionYearData[];
}

export function buildBestRegionPerEvent(params: {
  sheets: LinkedSheet[];
  manualDailyRows: DailyPerformanceRow[];
  events: SpecialEventDef[];
  years: number[];
  scope: EventScopeMode;
  overrides: EventDateOverrides;
  fxRates: FxRatesConfig;
  /** Only sheets of this network (e.g. 'CJ'); all networks when omitted. */
  network?: string;
  breakdown?: EventBreakdownMode;
}): BestRegionEventRow[] {
  const {
    sheets,
    manualDailyRows,
    events,
    years,
    scope,
    overrides,
    fxRates,
    network,
    breakdown = 'region',
  } = params;
  // A region can span several networks (US is on both Impact and CJ), so
  // the table can narrow to one network to compare them sheet by sheet.
  const filteredSheets =
    network && network !== 'all'
      ? sheets.filter((s) => s.network === network)
      : sheets;
  return events.map((eventDef) => ({
    eventId: eventDef.id,
    eventName: eventDef.name,
    category: eventDef.category,
    years: years.map((year) => {
      // Top publishers are discarded here (insights: []), only the region
      // metrics are kept.
      const comparison = buildEventRegionComparison({
        sheets: filteredSheets,
        insights: [],
        manualDailyRows,
        eventDef,
        year,
        scope,
        overrides,
        fxRates,
        breakdown,
      });
      return {
        year,
        regions: comparison.regions,
        totalUsd: comparison.totals.usdRevenue,
      };
    }),
  }));
}
