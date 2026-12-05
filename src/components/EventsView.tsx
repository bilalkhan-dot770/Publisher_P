import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Download,
  Mail,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DailyPerformanceRow,
  FxRatesConfig,
  LinkedSheet,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import { EventsPlannerPanel } from './EventsPlannerPanel';
import { parseCsvText, parseDailyTabRows, parseJoinDateMonth } from '../services/sheetsApi';
import {
  BUILTIN_SPECIAL_EVENTS,
  BestRegionEventRow,
  buildBestRegionPerEvent,
  buildEventRegionComparison,
  CustomEventStored,
  EventDateOverrides,
  EventRegionMetric,
  EventScopeMode,
  EventTopPublisherYoY,
  loadCustomEvents,
  loadEventDateOverrides,
  loadManualDailyRows,
  resolveEventDateForRegion,
  saveCustomEvents,
  saveEventDateOverrides,
  saveManualDailyRows,
  SpecialEventDef,
  toEventDefFromCustom,
} from '../utils/eventsCalendar';

interface EventsViewProps {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  fxRates: FxRatesConfig;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
  globalFilters: { network: string; region: string; sheetId: string; year: string; months: string[]; sheetNames: LinkedSheet[] };
  onClearGlobalFilters: () => void;
}

type RegionSortKey =
  | 'usdRevenue'
  | 'prevUsdRevenue'
  | 'yoyPct'
  | 'orders'
  | 'clicks'
  | 'conversionRate'
  | 'aovUsd'
  | 'epcUsd'
  | 'roas';

// Persisted Events view state (selected event / year / comparison scope) so
// leaving the tab and coming back restores the view instead of resetting to
// the defaults. Separate from the date-overrides key.
const EVENTS_VIEW_STORAGE_KEY = 'affiliatepulse_events_view_v1';

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// Join date as a short "Mon YYYY" label (e.g. "Jan 2024") from the tracker's
// Join Date column. The sheet stores it in many shapes (Excel serial,
// DD/MM/YY, "Jan 2024", ISO); parseJoinDateMonth normalises the month, but
// it defaults a missing year to the current year, so only trust its label
// when the raw value actually carries a year (or is a serial). Otherwise
// show the stored value as-is. Never invent a date — empty stays "—".
function formatJoinDate(raw?: string): string {
  if (!raw) return '—';
  const s = raw.trim();
  if (!s) return '—';
  const iso = s.match(/^(\d{4})-(\d{2})-\d{2}/);
  if (iso) {
    return new Date(`${iso[1]}-${iso[2]}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }
  const hasYear =
    /\b(19|20)\d{2}\b/.test(s) ||
    /\d{1,2}[-/]\d{1,2}[-/]\d{2}\b/.test(s) ||
    /^\d{5}(?:\.\d+)?$/.test(s) ||
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+['’]?\d{2}\b/i.test(s);
  const parsed = parseJoinDateMonth(s);
  if (parsed && hasYear) return parsed.monthLabel;
  return s.length > 14 ? `${s.slice(0, 14)}…` : s;
}

function getNearestEventId(events: SpecialEventDef[], year: number): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  let bestId = events[0]?.id || 'black_friday';
  let bestDiff = Infinity;
  for (const ev of events) {
    const dt = ev.getDateForYearRegion(year, 'US');
    const diff = Math.abs(Date.parse(dt) - Date.parse(todayIso));
    if (diff < bestDiff) {
      bestDiff = diff;
      bestId = ev.id;
    }
  }
  return bestId;
}

function getEventProximityText(eventIso: string): {
  text: string;
  tone: 'live' | 'upcoming' | 'past';
} {
  const todayIso = new Date().toISOString().slice(0, 10);
  const diffDays = Math.round(
    (Date.parse(eventIso) - Date.parse(todayIso)) / 86400000
  );
  if (diffDays === 0) return { text: 'Live Today', tone: 'live' };
  if (diffDays > 0 && diffDays <= 14) {
    return { text: `In ${diffDays} day${diffDays === 1 ? '' : 's'}`, tone: 'upcoming' };
  }
  if (diffDays > 14) {
    return { text: `In ${diffDays} days`, tone: 'upcoming' };
  }
  const ago = Math.abs(diffDays);
  return { text: `${ago} day${ago === 1 ? '' : 's'} ago`, tone: 'past' };
}

export const EventsView: React.FC<EventsViewProps> = ({
  sheets,
  insights,
  fxRates,
  onInspectPublisher,
  onOpenOutreach,
  globalFilters,
  onClearGlobalFilters,
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const y = Number((JSON.parse(raw) as { year?: unknown }).year);
        if (
          [currentYear + 1, currentYear, currentYear - 1, currentYear - 2].includes(y)
        ) {
          return y;
        }
      }
    } catch {
      // ignore corrupt storage
    }
    return currentYear;
  });
  const [customEvents, setCustomEvents] = useState<CustomEventStored[]>(() =>
    loadCustomEvents()
  );
  const [dateOverrides, setDateOverrides] = useState<EventDateOverrides>(() =>
    loadEventDateOverrides()
  );
  const [manualDailyRows, setManualDailyRows] = useState<DailyPerformanceRow[]>(
    () => loadManualDailyRows()
  );

  const allEvents = useMemo<SpecialEventDef[]>(() => {
    return [
      ...BUILTIN_SPECIAL_EVENTS,
      ...customEvents.map(toEventDefFromCustom),
    ];
  }, [customEvents]);

  const [selectedEventId, setSelectedEventId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const id = String(
          (JSON.parse(raw) as { eventId?: unknown }).eventId || ''
        );
        const known = [
          ...BUILTIN_SPECIAL_EVENTS,
          ...loadCustomEvents().map(toEventDefFromCustom),
        ];
        if (id && known.some((e) => e.id === id)) return id;
      }
    } catch {
      // ignore corrupt storage
    }
    return getNearestEventId(BUILTIN_SPECIAL_EVENTS, currentYear);
  });
  const [scope, setScope] = useState<EventScopeMode>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const s = String((JSON.parse(raw) as { scope?: unknown }).scope || '');
        if (s === 'exact' || s === 'window' || s === 'month') return s;
      }
    } catch {
      // ignore corrupt storage
    }
    return 'exact';
  });

  // Best Region per Event table: which region runs best on each event.
  // Year A is the main year, Year B (optional) is the comparison year.
  const [bestYearA, setBestYearA] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const y = Number((JSON.parse(raw) as { bestYearA?: unknown }).bestYearA);
        if (
          [currentYear + 1, currentYear, currentYear - 1, currentYear - 2].includes(y)
        ) {
          return y;
        }
      }
    } catch {
      // ignore corrupt storage
    }
    return currentYear;
  });
  const [bestYearB, setBestYearB] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { bestYearB?: unknown };
        if (parsed.bestYearB === null || parsed.bestYearB === 'none') return null;
        const y = Number(parsed.bestYearB);
        if (
          [currentYear + 1, currentYear, currentYear - 1, currentYear - 2].includes(y)
        ) {
          return y;
        }
      }
    } catch {
      // ignore corrupt storage
    }
    const fallback = bestYearA - 1;
    return [currentYear + 1, currentYear, currentYear - 1, currentYear - 2].includes(fallback)
      ? fallback
      : null;
  });
  const [bestRegionFilter, setBestRegionFilter] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const r = String(
          (JSON.parse(raw) as { bestRegionFilter?: unknown }).bestRegionFilter || 'all'
        );
        if (r) return r;
      }
    } catch {
      // ignore corrupt storage
    }
    return 'all';
  });

  // Same table, one network at a time: a region can span several
  // networks (US is on both Impact and CJ), so this narrows the figures
  // to a single network to compare them sheet by sheet.
  const [bestNetworkFilter, setBestNetworkFilter] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const n = String(
          (JSON.parse(raw) as { bestNetworkFilter?: unknown }).bestNetworkFilter || 'all'
        );
        if (n) return n;
      }
    } catch {
      // ignore corrupt storage
    }
    return 'all';
  });

  // Persist the view selection so it survives leaving the tab.
  useEffect(() => {
    try {
      localStorage.setItem(
        EVENTS_VIEW_STORAGE_KEY,
        JSON.stringify({
          eventId: selectedEventId,
          year: selectedYear,
          scope,
          bestYearA,
          bestYearB,
          bestRegionFilter,
          bestNetworkFilter,
        })
      );
    } catch {
      // ignore storage failures
    }
  }, [selectedEventId, selectedYear, scope, bestYearA, bestYearB, bestRegionFilter, bestNetworkFilter]);
  const [pubRegionFilter, setPubRegionFilter] = useState<string>('all');
  // Top Publishers YoY view: 'all' = every publisher (current-year sales
  // first, dropped publishers at the bottom), 'both' = sales in both
  // years, 'dropped' = had sales last year, $0 this year.
  const [pubYoYFilter, setPubYoYFilter] = useState<'all' | 'both' | 'dropped'>('all');
  const [sortKey, setSortKey] = useState<RegionSortKey>('usdRevenue');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [dateWarning, setDateWarning] = useState<string | null>(null);
  const [publisherLimit, setPublisherLimit] = useState(50);
  // Which month the region table + top publishers show: the event month
  // ('current') or the same month last year ('prev').
  const [periodTab, setPeriodTab] = useState<'current' | 'prev'>('current');

  // Add Event modal state
  const [isAddEventOpen, setIsAddEventOpen] = useState(false);
  const [newEventName, setNewEventName] = useState('');
  const [newEventDate, setNewEventDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [newEventRegional, setNewEventRegional] = useState(false);
  const [newEventWindowAfter, setNewEventWindowAfter] = useState(2);

  // Upload Daily CSV modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadSheetId, setUploadSheetId] = useState<string>(
    () => sheets[0]?.id || ''
  );
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const selectedEvent =
    allEvents.find((e) => e.id === selectedEventId) || allEvents[0];

  const comparison = useMemo(() => {
    return buildEventRegionComparison({
      sheets,
      insights,
      manualDailyRows,
      eventDef: selectedEvent,
      year: selectedYear,
      scope,
      overrides: dateOverrides,
      fxRates,
    });
  }, [
    sheets,
    insights,
    manualDailyRows,
    selectedEvent,
    selectedYear,
    scope,
    dateOverrides,
    fxRates,
  ]);

  const sortedRegions = useMemo(() => {
    const mult = sortDesc ? -1 : 1;
    return [...comparison.regions].sort((a, b) => {
      const va =
        sortKey === 'yoyPct'
          ? a.yoyPct ?? -999999
          : sortKey === 'roas'
            ? a.roas ?? -999999
            : a[sortKey];
      const vb =
        sortKey === 'yoyPct'
          ? b.yoyPct ?? -999999
          : sortKey === 'roas'
            ? b.roas ?? -999999
            : b[sortKey];
      if (va !== vb) return (va - vb) * mult;
      return a.region.localeCompare(b.region);
    });
  }, [comparison.regions, sortKey, sortDesc]);

  const masterEventDate = useMemo(() => {
    return resolveEventDateForRegion(
      selectedEvent,
      selectedYear,
      'US',
      dateOverrides
    );
  }, [selectedEvent, selectedYear, dateOverrides]);

  const proximity = getEventProximityText(masterEventDate);
  const bestRegion: EventRegionMetric | null = comparison.regions[0] || null;

  // Top Publishers always show BOTH years side by side (one merged row
  // per publisher), whatever period tab the region table is on.
  const filteredMergedPublishers = useMemo(() => {
    let list = comparison.mergedTopPublishers;
    if (pubRegionFilter !== 'all') {
      list = list.filter((p) => p.region === pubRegionFilter);
    }
    // Same Network filter as the Best Region per Event table: a region can
    // span several networks (US is on both Impact and CJ), so the Top
    // Publishers table — and its Export, which uses this same list — follow
    // the selected network too. (bestNetworkFilter state is defined above;
    // effectiveBestNetwork is defined later, so the known-network check is
    // done inline here.)
    if (bestNetworkFilter !== 'all') {
      const knownNetworks = new Set(sheets.map((s) => s.network));
      if (knownNetworks.has(bestNetworkFilter)) {
        list = list.filter((p) => p.network === bestNetworkFilter);
      }
    }
    return list;
  }, [comparison.mergedTopPublishers, pubRegionFilter, bestNetworkFilter, sheets]);
  const regionsWithBothYears = comparison.regions.filter((r) => r.dataSource !== 'no_data' && r.prevDataSource !== 'no_data');
  const likeForLikeCurrent = regionsWithBothYears.reduce((sum, r) => sum + r.usdRevenue, 0);
  const likeForLikePrevious = regionsWithBothYears.reduce((sum, r) => sum + r.prevUsdRevenue, 0);
  const likeForLikeChange = likeForLikePrevious > 0 ? ((likeForLikeCurrent - likeForLikePrevious) / likeForLikePrevious) * 100 : null;
  const activeGlobalFilters = [globalFilters.network !== 'all', globalFilters.region !== 'all', globalFilters.sheetId !== 'all', globalFilters.year !== 'all', globalFilters.months.length > 0].some(Boolean);
  const selectedTracker = globalFilters.sheetNames.find((s) => s.id === globalFilters.sheetId);
  const regionFilterLabel = globalFilters.region !== 'all' ? `${globalFilters.region} only (${globalFilters.sheetNames.filter((s) => s.region === globalFilters.region).map((s) => s.network).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'selected tracker'})` : selectedTracker ? `${selectedTracker.region} only (${selectedTracker.network} ${selectedTracker.name})` : globalFilters.network !== 'all' ? `all regions (${globalFilters.network} only)` : 'all regions';
  const globalFilterDetails = [globalFilters.network !== 'all' ? `${globalFilters.network} network` : '', globalFilters.sheetId !== 'all' ? `tracker: ${globalFilters.sheetNames.find((s) => s.id === globalFilters.sheetId)?.name || 'selected sheet'}` : '', globalFilters.year !== 'all' ? `global year: ${globalFilters.year}` : '', globalFilters.months.length > 0 ? `months: ${globalFilters.months.join(', ')}` : ''].filter(Boolean);
  const eventMonthLabel = new Date(`${masterEventDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  // Name the month the prior-year figures were actually compared against.
  // When the comparison fell back to month totals (no daily rows for the
  // exact prior-year date), the engine aggregates the SAME calendar month
  // as the current event month in year - 1 — so the label must say that
  // month (e.g. November 2025), not the prior-year event date's month
  // (Cyber Monday 2025 fell on 1 Dec 2025, which has no data). Only when
  // real daily rows exist for the exact prior-year date does the label use
  // that date's month.
  const prevHasExactData = comparison.regions.some(
    (r) => r.prevDataSource === 'exact_date' || r.prevDataSource === 'event_window'
  );
  const previousMonthKey = prevHasExactData
    ? resolveEventDateForRegion(selectedEvent, selectedYear - 1, 'US', dateOverrides).slice(0, 7)
    : `${selectedYear - 1}-${masterEventDate.slice(5, 7)}`;
  const previousMonthLabel = new Date(`${previousMonthKey}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const isMonthBasis = scope === 'month' || comparison.regions.some((r) => r.dataSource === 'month_fallback');
  const basisHeadline = isMonthBasis ? `${eventMonthLabel} month total` : `${masterEventDate} (single day)`;
  const invalidSavedOverride = Object.entries(dateOverrides[selectedEvent.id]?.[selectedYear] || {}).find(([, date]) => !date.startsWith(`${selectedYear}-`));
  const persistedDateWarning = invalidSavedOverride
    ? `A saved event date is outside ${selectedYear}. It has been ignored so your valid ${selectedYear} figures remain visible. Click Reset dates to restore the event's default date.`
    : null;
  const publisherPeriodLabel = (pub: (typeof comparison.topPublishers)[number]) => { const regionDate = comparison.regions.find((r) => r.region === pub.region)?.eventDate || masterEventDate; return pub.source === 'daily' ? new Date(`${regionDate}T12:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : new Date(`${regionDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); };

  // ---- Prior-year period (the "last year" tab) ----
  const currentPeriodLabel = new Date(`${masterEventDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const prevPeriodLabel = new Date(`${previousMonthKey}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const prevBestRegion = [...comparison.regions].sort((a, b) => b.prevUsdRevenue - a.prevUsdRevenue || a.region.localeCompare(b.region))[0] || null;
  const prevSharePct = (reg: EventRegionMetric) => comparison.totals.prevUsdRevenue > 0 ? (reg.prevUsdRevenue / comparison.totals.prevUsdRevenue) * 100 : 0;
  const prevRegionMonthKey = (reg: EventRegionMetric) => reg.prevDataSource === 'month_fallback' ? `${selectedYear - 1}-${reg.eventDate.slice(5, 7)}` : reg.prevYearEventDate.slice(0, 7);
  const prevPublisherPeriodLabel = (pub: (typeof comparison.prevTopPublishers)[number]) => {
    const reg = comparison.regions.find((r) => r.region === pub.region);
    const prevMonth = reg ? prevRegionMonthKey(reg) : previousMonthKey;
    return pub.source === 'daily'
      ? new Date(`${reg?.prevYearEventDate || masterEventDate}T12:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : new Date(`${prevMonth}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  };
  const mergedBothYearsCount = filteredMergedPublishers.filter((p) => p.current && p.prev).length;
  const mergedDroppedCount = filteredMergedPublishers.filter((p) => !p.current && p.prev).length;
  const shownTopPublishers = useMemo(() => {
    if (pubYoYFilter === 'both') return filteredMergedPublishers.filter((p) => p.current && p.prev);
    if (pubYoYFilter === 'dropped') return filteredMergedPublishers.filter((p) => !p.current && p.prev);
    return filteredMergedPublishers;
  }, [filteredMergedPublishers, pubYoYFilter]);
  // Totals over the FULL currently filtered publisher set (not just the
  // visible 50 rows) — so they update with the region filter and the YoY
  // filter. Sales are summed in USD because regions use different native
  // currencies, so a single native-currency total is impossible. Clicks
  // and orders are currency-free and sum directly.
  const publisherTotals = useMemo(() => {
    let curUsd = 0;
    let prevUsd = 0;
    let curClicks = 0;
    let prevClicks = 0;
    let curOrders = 0;
    let prevOrders = 0;
    for (const row of shownTopPublishers) {
      curUsd += row.current?.usdRevenue ?? 0;
      prevUsd += row.prev?.usdRevenue ?? 0;
      curClicks += row.current?.clicks ?? 0;
      prevClicks += row.prev?.clicks ?? 0;
      curOrders += row.current?.orders ?? 0;
      prevOrders += row.prev?.orders ?? 0;
    }
    return {
      curUsd,
      prevUsd,
      curClicks,
      prevClicks,
      curOrders,
      prevOrders,
      changePct: prevUsd > 0 ? ((curUsd - prevUsd) / prevUsd) * 100 : null,
      curCr: curClicks > 0 ? (curOrders / curClicks) * 100 : null,
      prevCr: prevClicks > 0 ? (prevOrders / prevClicks) * 100 : null,
    };
  }, [shownTopPublishers]);
  const prevSortValue = (reg: EventRegionMetric, key: RegionSortKey): number => {
    switch (key) {
      case 'usdRevenue':
      case 'prevUsdRevenue':
      case 'yoyPct':
        return reg.prevUsdRevenue;
      case 'orders':
        return reg.prevOrders;
      case 'clicks':
        return reg.prevClicks;
      case 'conversionRate':
        return reg.prevClicks > 0 ? (reg.prevOrders / reg.prevClicks) * 100 : 0;
      case 'aovUsd':
        return reg.prevOrders > 0 ? reg.prevUsdRevenue / reg.prevOrders : 0;
      case 'epcUsd':
        return reg.prevClicks > 0 ? reg.prevUsdRevenue / reg.prevClicks : 0;
      case 'roas':
        return reg.prevUsdCommission > 0 ? reg.prevUsdRevenue / reg.prevUsdCommission : -999999;
    }
  };
  const sortedPrevRegions = useMemo(() => {
    const mult = sortDesc ? -1 : 1;
    return [...comparison.regions].sort((a, b) => {
      const va = prevSortValue(a, sortKey);
      const vb = prevSortValue(b, sortKey);
      if (va !== vb) return (va - vb) * mult;
      return a.region.localeCompare(b.region);
    });
  }, [comparison.regions, sortKey, sortDesc]);
  const displayRegions = periodTab === 'current' ? sortedRegions : sortedPrevRegions;

  // Values for the active period tab. In the "last year" tab every figure
  // comes from the prior-year aggregation (prev* fields); the current-year
  // tab returns the region unchanged.
  const displayReg = (origReg: EventRegionMetric): EventRegionMetric => {
    if (periodTab === 'current') return origReg;
    return {
      ...origReg,
      usdRevenue: origReg.prevUsdRevenue,
      clicks: origReg.prevClicks,
      orders: origReg.prevOrders,
      conversionRate:
        origReg.prevClicks > 0
          ? (origReg.prevOrders / origReg.prevClicks) * 100
          : 0,
      aovUsd:
        origReg.prevOrders > 0
          ? origReg.prevUsdRevenue / origReg.prevOrders
          : 0,
      epcUsd:
        origReg.prevClicks > 0
          ? origReg.prevUsdRevenue / origReg.prevClicks
          : 0,
      usdCommission: origReg.prevUsdCommission,
      roas:
        origReg.prevUsdCommission > 0
          ? origReg.prevUsdRevenue / origReg.prevUsdCommission
          : null,
      sharePct: prevSharePct(origReg),
      dataSource: origReg.prevDataSource,
      eventDate: origReg.prevYearEventDate,
    };
  };
  const prevExactRegions = comparison.regions.filter((r) => r.prevDataSource === 'exact_date' || r.prevDataSource === 'event_window').length;
  const prevMonthRegions = comparison.regions.filter((r) => r.prevDataSource === 'month_fallback').length;
  const shownBestRegion = periodTab === 'current' ? bestRegion : prevBestRegion;
  // Best-region line must show the best region's OWN figures, not the
  // all-regions overall (the old code showed the overall CR/AOV/EPC/ROAS
  // next to the best region's name). displayReg maps the raw region to
  // the active period tab (current vs last year), so this is correct in
  // both tabs.
  const shownBestRegionMetrics = shownBestRegion ? displayReg(shownBestRegion) : null;
  const shownConversionRate = shownBestRegionMetrics?.conversionRate ?? 0;
  const shownAovUsd = shownBestRegionMetrics?.aovUsd ?? 0;
  const shownEpcUsd = shownBestRegionMetrics?.epcUsd ?? 0;
  const shownRoas = shownBestRegionMetrics?.roas ?? null;

  // ---- Best Region per Event table ----
  // Years the table shows: Year A plus Year B when one is picked (and it
  // differs from Year A). Later year first, so years[0] is the main year.
  const bestYears = useMemo(() => {
    if (bestYearB !== null && bestYearB !== bestYearA) {
      return [bestYearA, bestYearB].sort((a, b) => b - a);
    }
    return [bestYearA];
  }, [bestYearA, bestYearB]);

  // Keep Year A the later (display-first) year: the table, its heading
  // and every cell lead with bestYears[0], so the "Year" dropdown must
  // hold that year and "Compare with" the earlier one. Without this the
  // two dropdowns can read backwards (Year 2025, Compare 2026) while the
  // table leads with 2026.
  const setBestYearPair = (a: number, b: number | null) => {
    if (b !== null && b > a) {
      setBestYearA(b);
      setBestYearB(a);
    } else {
      setBestYearA(a);
      setBestYearB(b);
    }
  };

  // One-time: pairs stored before this fix can read backwards (Year 2025,
  // Compare 2026); swap once so Year is always the later year.
  useEffect(() => {
    if (bestYearB !== null && bestYearB > bestYearA) {
      setBestYearA(bestYearB);
      setBestYearB(bestYearA);
    }
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bestNetworksList = useMemo(() => {
    const set = new Set<string>();
    for (const s of sheets) {
      if (s.network) set.add(s.network.trim());
    }
    return [...set].sort();
  }, [sheets]);

  // A stored network filter can go stale; fall back to all.
  const effectiveBestNetwork =
    bestNetworkFilter === 'all' || bestNetworksList.includes(bestNetworkFilter)
      ? bestNetworkFilter
      : 'all';

  const filteredBestSheets = useMemo(() => {
    if (effectiveBestNetwork === 'all') return sheets;
    return sheets.filter((s) => s.network === effectiveBestNetwork);
  }, [sheets, effectiveBestNetwork]);

  const bestPerEvent = useMemo(() => {
    return buildBestRegionPerEvent({
      sheets: filteredBestSheets,
      manualDailyRows,
      events: allEvents,
      years: bestYears,
      scope,
      overrides: dateOverrides,
      fxRates,
      network: effectiveBestNetwork,
    });
  }, [filteredBestSheets, manualDailyRows, allEvents, bestYears, scope, dateOverrides, fxRates, effectiveBestNetwork]);

  const bestRegionsList = useMemo(() => {
    const set = new Set<string>();
    for (const s of filteredBestSheets) {
      if (s.region) set.add(s.region.trim());
    }
    return [...set].sort();
  }, [filteredBestSheets]);

  // A stored region filter can go stale (region renamed); fall back to all.
  const effectiveBestRegion =
    bestRegionFilter === 'all' || bestRegionsList.includes(bestRegionFilter)
      ? bestRegionFilter
      : 'all';

  // Best region for one event row. With two years selected it is the
  // region whose sales grew most between those two years (regions with no
  // sales in the earlier year cannot have a growth %); with one year it is
  // the highest-selling region, compared in USD so different currencies
  // rank fairly. Returns null when no region has sales at all.
  const bestForEvent = (row: BestRegionEventRow): {
    region: string;
    changePct: number | null;
    usdRevenue: number;
  } | null => {
    const y1 = row.years[0];
    const y2 = row.years[1];
    if (!y1) return null;
    const regs =
      effectiveBestRegion === 'all'
        ? y1.regions
        : y1.regions.filter((r) => r.region === effectiveBestRegion);
    const withData = regs.filter((r) => r.usdRevenue > 0);
    if (withData.length === 0) return null;
    if (y2) {
      let best: { region: string; changePct: number; usdRevenue: number } | null = null;
      for (const r of withData) {
        const prevUsd =
          y2.regions.find((p) => p.region === r.region)?.usdRevenue ?? 0;
        if (prevUsd <= 0) continue;
        const changePct = ((r.usdRevenue - prevUsd) / prevUsd) * 100;
        if (!best || changePct > best.changePct) {
          best = { region: r.region, changePct, usdRevenue: r.usdRevenue };
        }
      }
      if (best) return best;
    }
    const top = [...withData].sort((a, b) => b.usdRevenue - a.usdRevenue)[0];
    return { region: top.region, changePct: null, usdRevenue: top.usdRevenue };
  };

  const toggleSort = (key: RegionSortKey) => {
    if (sortKey === key) {
      setSortDesc(!sortDesc);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const renderSortIcon = (key: RegionSortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return sortDesc ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const setOverrideDate = (regionOrAll: string, isoDate: string) => {
    if (!isoDate) return;
    if (!isoDate.startsWith(`${selectedYear}-`)) { setDateWarning(`Event dates must stay within ${selectedYear}. The year selector controls the comparison year.`); return; }
    const targetMonth = isoDate.slice(0, 7);
    const targetSheets = regionOrAll === '__ALL__' ? sheets : sheets.filter((s) => s.region === regionOrAll);
    const hasMonthData = targetSheets.some((s) => s.summaryRows.some((r) => r.monthKey === targetMonth) || s.publisherRows.some((r) => r.monthKey === targetMonth) || (s.dailyRows || []).some((r) => r.dateKey.startsWith(`${targetMonth}-`))) || manualDailyRows.some((r) => targetSheets.some((s) => s.id === r.sheetId) && r.dateKey.startsWith(`${targetMonth}-`));
    if (!hasMonthData) { const monthLabel = new Date(`${targetMonth}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); setDateWarning(`No data for ${monthLabel} — change the date or sync data for that month. Your last valid figures are still shown.`); return; }
    setDateWarning(null);
    const next: EventDateOverrides = {
      ...dateOverrides,
      [selectedEvent.id]: {
        ...(dateOverrides[selectedEvent.id] || {}),
        [selectedYear]: {
          ...(dateOverrides[selectedEvent.id]?.[selectedYear] || {}),
          [regionOrAll]: isoDate,
        },
      },
    };
    if (regionOrAll === '__ALL__') {
      // Clear per-region overrides for this event+year so __ALL__ applies cleanly
      const cleanedYear = { __ALL__: isoDate };
      next[selectedEvent.id][selectedYear] = cleanedYear;
    }
    setDateOverrides(next);
    saveEventDateOverrides(next);
  };

  const resetEventDates = () => {
    setDateWarning(null);
    const next = { ...dateOverrides };
    if (next[selectedEvent.id]) {
      const byYr = { ...next[selectedEvent.id] };
      delete byYr[selectedYear];
      next[selectedEvent.id] = byYr;
    }
    setDateOverrides(next);
    saveEventDateOverrides(next);
  };

  const handleCreateCustomEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newEventName.trim();
    if (!trimmed || !newEventDate) return;
    const yr = Number(newEventDate.slice(0, 4)) || selectedYear;
    const newEvt: CustomEventStored = {
      id: `custom_${Date.now()}`,
      name: trimmed,
      hasRegionalDates: newEventRegional,
      defaultDateByYear: { [yr]: newEventDate },
      windowBeforeDays: 0,
      windowAfterDays: Math.max(0, Math.min(14, newEventWindowAfter)),
      description: 'Custom campaign / special event',
    };
    const next = [...customEvents, newEvt];
    setCustomEvents(next);
    saveCustomEvents(next);
    setSelectedYear(yr);
    setSelectedEventId(newEvt.id);
    setIsAddEventOpen(false);
    setNewEventName('');
  };

  const handleDeleteCustomEvent = (id: string) => {
    const next = customEvents.filter((c) => c.id !== id);
    setCustomEvents(next);
    saveCustomEvents(next);
    if (selectedEventId === id) {
      setSelectedEventId(BUILTIN_SPECIAL_EVENTS[0].id);
    }
  };

  const handleDailyCsvUpload = async (file: File) => {
    setUploadError(null);
    setUploadStatus(null);
    const targetSheet =
      sheets.find((s) => s.id === uploadSheetId) || sheets[0];
    if (!targetSheet) {
      setUploadError('Please link at least one sheet first.');
      return;
    }
    try {
      const text = await file.text();
      const grid = parseCsvText(text);
      const parsed = parseDailyTabRows(
        grid,
        targetSheet.id,
        file.name,
        false
      );
      if (parsed.length === 0) {
        setUploadError(
          'Could not find a Date column (e.g. 2026-11-27) + Sales/Revenue/Clicks columns in this CSV.'
        );
        return;
      }
      // Replace overlapping dateKeys for that sheet while keeping other dates
      const incomingKeys = new Set(
        parsed.map(
          (r) =>
            `${r.sheetId}::${r.dateKey}::${r.publisherName || '__AGG__'}`
        )
      );
      const merged = [
        ...manualDailyRows.filter(
          (r) =>
            !incomingKeys.has(
              `${r.sheetId}::${r.dateKey}::${r.publisherName || '__AGG__'}`
            )
        ),
        ...parsed,
      ];
      setManualDailyRows(merged);
      saveManualDailyRows(merged);
      const uniqueDates = new Set(parsed.map((p) => p.dateKey)).size;
      setUploadStatus(
        `Imported ${parsed.length} daily row(s) across ${uniqueDates} date(s) for ${targetSheet.network} ${targetSheet.region}.`
      );
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to parse CSV file.'
      );
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Event',
      'Year',
      'Scope',
      'Region',
      'Event Date',
      'Data Source',
      'Sales (Local)',
      'Currency',
      'Sales (USD)',
      'Prev Year Sales (USD)',
      'YoY %',
      'Share %',
      'Clicks',
      'Orders',
      'CR %',
      'AOV (USD)',
      'EPC (USD)',
      'Commission (USD)',
      'ROAS',
    ];
    const rows = displayRegions.map((orig) => {
      const r = displayReg(orig);
      return [
      selectedEvent.name,
      String(periodTab === 'current' ? selectedYear : selectedYear - 1),
      scope,
      r.region,
      r.eventDate,
      r.dataSource,
      periodTab === 'current' ? r.localRevenue.toFixed(2) : '',
      periodTab === 'current' ? r.currency : '',
      r.usdRevenue.toFixed(2),
      periodTab === 'current' ? r.prevUsdRevenue.toFixed(2) : '',
      periodTab === 'current' && r.yoyPct !== null ? `${r.yoyPct.toFixed(1)}%` : '',
      `${r.sharePct.toFixed(1)}%`,
      String(Math.round(r.clicks)),
      String(Math.round(r.orders)),
      `${r.conversionRate.toFixed(2)}%`,
      r.aovUsd.toFixed(2),
      r.epcUsd.toFixed(3),
      r.usdCommission.toFixed(2),
      r.roas !== null ? `${r.roas.toFixed(1)}x` : '',
      ];
    });
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `event-${selectedEvent.id}-${selectedYear}-region-comparison.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Top Publishers export: one row per publisher with BOTH years side by
  // side, matching the on-screen table (and the active region / YoY view).
  const handleExportPublishersCsv = () => {
    const headers = [
      'Event',
      'Publisher',
      'Publisher ID',
      'Region',
      'Network',
      `Period (${selectedYear})`,
      `Sales ${selectedYear} (USD)`,
      `Sales ${selectedYear} (Local)`,
      'Currency',
      `Clicks ${selectedYear}`,
      `Orders ${selectedYear}`,
      `CR ${selectedYear} %`,
      `Period (${selectedYear - 1})`,
      `Sales ${selectedYear - 1} (USD)`,
      `Sales ${selectedYear - 1} (Local)`,
      'Prev Currency',
      `Clicks ${selectedYear - 1}`,
      `Orders ${selectedYear - 1}`,
      `CR ${selectedYear - 1} %`,
      'Join Date',
      'Sales Change %',
    ];
    const dataRows = shownTopPublishers.map((row) => [
      selectedEvent.name,
      row.publisherName,
      row.publisherId || '',
      row.region,
      row.network,
      row.current ? publisherPeriodLabel(row.current) : '',
      row.current ? row.current.usdRevenue.toFixed(2) : '',
      row.current ? row.current.localRevenue.toFixed(2) : '',
      row.current ? row.current.currency : '',
      row.current ? String(Math.round(row.current.clicks)) : '',
      row.current ? String(Math.round(row.current.orders)) : '',
      row.current ? row.current.conversionRate.toFixed(2) : '',
      row.prev ? prevPublisherPeriodLabel(row.prev) : '',
      row.prev ? row.prev.usdRevenue.toFixed(2) : '',
      row.prev ? row.prev.localRevenue.toFixed(2) : '',
      row.prev ? row.prev.currency : '',
      row.prev ? String(Math.round(row.prev.clicks)) : '',
      row.prev ? String(Math.round(row.prev.orders)) : '',
      row.prev ? row.prev.conversionRate.toFixed(2) : '',
      formatJoinDate(row.joinDate),
      row.salesChangePct !== null ? `${row.salesChangePct.toFixed(1)}%` : '',
    ]);
    // Totals row first (same totals as the on-screen row, over the full
    // filtered set). Sales totals are USD — regions use different currencies.
    const totalRow = [
      selectedEvent.name,
      `TOTAL (${shownTopPublishers.length} publishers)`,
      '',
      pubRegionFilter === 'all' ? 'All' : pubRegionFilter,
      effectiveBestNetwork === 'all' ? '' : effectiveBestNetwork,
      currentPeriodLabel,
      publisherTotals.curUsd.toFixed(2),
      '',
      'USD',
      String(Math.round(publisherTotals.curClicks)),
      String(Math.round(publisherTotals.curOrders)),
      publisherTotals.curCr !== null ? publisherTotals.curCr.toFixed(2) : '',
      prevPeriodLabel,
      publisherTotals.prevUsd.toFixed(2),
      '',
      'USD',
      String(Math.round(publisherTotals.prevClicks)),
      String(Math.round(publisherTotals.prevOrders)),
      publisherTotals.prevCr !== null ? publisherTotals.prevCr.toFixed(2) : '',
      '',
      publisherTotals.changePct !== null ? `${publisherTotals.changePct.toFixed(1)}%` : '',
    ];
    const rows = [totalRow, ...dataRows];
    const csv = [headers, ...rows]
      .map((r) =>
        r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `event-${selectedEvent.id}-${selectedYear}-publishers-yoy.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBestCsv = () => {
    const y1 = bestYears[0];
    const y2 = bestYears[1];
    const headers =
      effectiveBestRegion === 'all'
        ? [
            'Event',
            'Best Region',
            y2 ? `Best Change % (${y1} vs ${y2})` : `Best Sales ${y1} (USD)`,
            ...bestRegionsList.flatMap((r) => [
              `${r} Sales ${y1} (Local)`,
              `${r} Currency`,
              ...(y2 ? [`${r} Sales ${y2} (Local)`, `${r} Change %`] : []),
            ]),
          ]
        : [
            'Event',
            'Region',
            `Sales ${y1} (Local)`,
            'Currency',
            ...(y2
              ? [
                  `Sales ${y2} (Local)`,
                  'Change %',
                  `Orders ${y1}`,
                  `Orders ${y2}`,
                  `Clicks ${y1}`,
                  `Clicks ${y2}`,
                ]
              : [`Orders ${y1}`, `Clicks ${y1}`]),
          ];
    const rows = bestPerEvent.map((row) => {
      const best = bestForEvent(row);
      if (effectiveBestRegion === 'all') {
        const cells: string[] = [
          row.eventName,
          best?.region ?? '',
          best
            ? best.changePct !== null
              ? `${best.changePct.toFixed(1)}%`
              : best.usdRevenue.toFixed(2)
            : '',
        ];
        for (const region of bestRegionsList) {
          const m1 = row.years[0].regions.find((r) => r.region === region);
          const m2 = y2
            ? row.years[1].regions.find((r) => r.region === region)
            : undefined;
          cells.push(
            m1 && m1.usdRevenue > 0 ? m1.localRevenue.toFixed(2) : '',
            m1 ? m1.currency : ''
          );
          if (y2) {
            const change =
              m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
                ? ((m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue) * 100
                : null;
            cells.push(
              m2 && m2.usdRevenue > 0 ? m2.localRevenue.toFixed(2) : '',
              change !== null ? `${change.toFixed(1)}%` : ''
            );
          }
        }
        return cells;
      }
      const m1 = row.years[0].regions.find(
        (r) => r.region === effectiveBestRegion
      );
      const m2 = y2
        ? row.years[1].regions.find((r) => r.region === effectiveBestRegion)
        : undefined;
      const change =
        m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
          ? ((m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue) * 100
          : null;
      return [
        row.eventName,
        effectiveBestRegion,
        m1 && m1.usdRevenue > 0 ? m1.localRevenue.toFixed(2) : '',
        m1 ? m1.currency : '',
        ...(y2
          ? [
              m2 && m2.usdRevenue > 0 ? m2.localRevenue.toFixed(2) : '',
              change !== null ? `${change.toFixed(1)}%` : '',
              String(m1 ? Math.round(m1.orders) : 0),
              String(m2 ? Math.round(m2.orders) : 0),
              String(m1 ? Math.round(m1.clicks) : 0),
              String(m2 ? Math.round(m2.clicks) : 0),
            ]
          : [
              String(m1 ? Math.round(m1.orders) : 0),
              String(m1 ? Math.round(m1.clicks) : 0),
            ]),
      ];
    });
    const csv = [headers, ...rows]
      .map((r) =>
        r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `event-best-region-per-event-${y1}${y2 ? `-vs-${y2}` : ''}${effectiveBestNetwork !== 'all' ? `-${effectiveBestNetwork}` : ''}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dataSourceBadge = (src: EventRegionMetric['dataSource']) => {
    if (src === 'exact_date') {
      return (
        <span className="text-emerald-700 font-medium whitespace-nowrap">
          Exact Date
        </span>
      );
    }
    if (src === 'event_window') {
      return (
        <span className="text-blue-700 font-medium whitespace-nowrap">
          Event Window
        </span>
      );
    }
    if (src === 'month_fallback') {
      return (
        <span
          title="No daily date rows found yet — showing that region's full event month total"
          className="text-amber-700 font-medium whitespace-nowrap"
        >
          Month Total
        </span>
      );
    }
    return <span className="text-slate-400 whitespace-nowrap">No Data Yet</span>;
  };

  const yearOptions = Array.from(
    new Set([currentYear + 1, currentYear, currentYear - 1, currentYear - 2])
  ).sort((a, b) => b - a);

  const manualDailyCount = manualDailyRows.length;
  const sheetDailyCount = sheets.reduce(
    (s, sh) => s + (sh.dailyRows?.length || 0),
    0
  );

  return (
    <div className="space-y-6">
      <EventsPlannerPanel
        events={allEvents}
        sheets={sheets}
        dateOverrides={dateOverrides}
        selectedEventId={selectedEvent.id}
        onSelectEvent={(eventId, year) => {
          setSelectedEventId(eventId);
          setSelectedYear(year);
          setPubRegionFilter('all');
        }}
      />

      {/* Event Filter & Calendar Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-slate-900">
                Events &amp; Campaigns
              </h2>
              <span
                className={`text-xs font-medium ${
                  proximity.tone === 'live'
                    ? 'text-emerald-700'
                    : proximity.tone === 'upcoming'
                      ? 'text-blue-700'
                      : 'text-slate-500'
                }`}
              >
                {selectedEvent.name} {selectedYear} · {proximity.text}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Plan upcoming campaigns and compare past event performance across regions and publishers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setUploadStatus(null);
                setUploadError(null);
                if (!uploadSheetId && sheets[0]) setUploadSheetId(sheets[0].id);
                setIsUploadOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Daily Data
            </button>
            <button
              type="button"
              onClick={() => setIsAddEventOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom Event
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={displayRegions.length === 0}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Report
            </button>
          </div>
        </div>

        {/* Event Selection + Year + Scope + Master Calendar Date */}
        <div className="flex flex-wrap items-end gap-3 pt-1 border-t border-slate-100 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 block font-medium">
              Event
            </span>
            <select
              aria-label="Select special event"
              value={selectedEvent.id}
              onChange={(e) => {
                setSelectedEventId(e.target.value);
                setPubRegionFilter('all');
              }}
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium min-w-[220px] cursor-pointer"
            >
              <optgroup label="Major Global Peaks">
                {allEvents
                  .filter((e) => e.category === 'peak')
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Regional Calendar Events (Per-Region Dates)">
                {allEvents
                  .filter((e) => e.category === 'regional')
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Seasonal & Global Shopping Days">
                {allEvents
                  .filter((e) => e.category === 'seasonal')
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-600 block font-medium">Year</span>
            <select
              aria-label="Select event year"
              value={selectedYear}
              onChange={(e) => { setSelectedYear(Number(e.target.value)); setDateWarning(null); }}
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono font-medium cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y} (vs {y - 1})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-600 block font-medium">
              Data comparison
            </span>
            <select
              aria-label="Comparison window mode"
              value={scope}
              onChange={(e) => setScope(e.target.value as EventScopeMode)}
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
            >
              <option value="exact">
                Exact Event Date (Month fallback if no daily data)
              </option>
              <option value="window">
                Event Window ({selectedEvent.windowBeforeDays > 0 ? `-${selectedEvent.windowBeforeDays}d` : 'Day 0'} to +{selectedEvent.windowAfterDays}d)
              </option>
              <option value="month">
                Full Event Month (Compare whole month)
              </option>
            </select>
          </label>

          {!selectedEvent.hasRegionalDates && (
            <label className="space-y-1">
              <span className="text-slate-600 block font-medium">
                Event Date (All Regions)
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  min={`${selectedYear}-01-01`}
                  max={`${selectedYear}-12-31`}
                  value={masterEventDate}
                  onChange={(e) => setOverrideDate('__ALL__', e.target.value)}
                  className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 cursor-pointer"
                />
              </div>
            </label>
          )}

          {dateOverrides[selectedEvent.id]?.[selectedYear] && (
            <button
              type="button"
              onClick={resetEventDates}
              className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset dates
            </button>
          )}

          {selectedEvent.isCustom && (
            <button
              type="button"
              onClick={() => handleDeleteCustomEvent(selectedEvent.id)}
              className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Event
            </button>
          )}
        </div>

      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-blue-950"><strong>Showing: {regionFilterLabel}</strong>{globalFilters.region !== 'all' ? ' — other regions hidden by your filter.' : ''}{globalFilterDetails.length > 0 ? ` · ${globalFilterDetails.join(' · ')}` : ''}</div>
        {activeGlobalFilters && <button type="button" onClick={onClearGlobalFilters} className="font-semibold text-blue-700 hover:underline">Clear filter</button>}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
        <strong>{selectedEvent.name}:</strong> <strong>{globalFilters.region === 'all' && globalFilters.network === 'all' && globalFilters.sheetId === 'all' ? 'All regions:' : 'Filtered view:'}</strong> {eventMonthLabel} sales {formatUsd(comparison.totals.usdRevenue)} vs {previousMonthLabel} {formatUsd(comparison.totals.prevUsdRevenue)} ({comparison.totals.yoyPct === null ? 'YoY unavailable' : `${comparison.totals.yoyPct >= 0 ? '+' : ''}${comparison.totals.yoyPct.toFixed(1)}%`}).
        {regionsWithBothYears.length > 0 && <> <strong>Like-for-like ({regionsWithBothYears.length === 1 ? `only ${regionsWithBothYears[0].region} has both years` : `${regionsWithBothYears.length} regions with both years`}):</strong> {likeForLikeChange === null ? 'not calculable' : `${likeForLikeChange >= 0 ? '+' : ''}${likeForLikeChange.toFixed(1)}%`}.</>}
        {comparison.regions.filter((r) => r.usdRevenue > 0 && r.prevDataSource === 'no_data').length > 0 && <> {comparison.regions.filter((r) => r.usdRevenue > 0 && r.prevDataSource === 'no_data').map((r) => r.region).join(' and ')} have no {selectedYear - 1} data yet.</>}
        {' '}Figures are {basisHeadline}{isMonthBasis ? ', not event-day only' : ''}.
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { title: 'Sales (USD)', current: formatUsd(comparison.totals.usdRevenue), previous: formatUsd(comparison.totals.prevUsdRevenue), change: comparison.totals.yoyPct },
          { title: 'Orders', current: formatInt(comparison.totals.orders), previous: formatInt(comparison.totals.prevOrders), change: comparison.totals.prevOrders > 0 ? ((comparison.totals.orders - comparison.totals.prevOrders) / comparison.totals.prevOrders) * 100 : null },
          { title: 'Clicks', current: formatInt(comparison.totals.clicks), previous: formatInt(comparison.totals.prevClicks), change: comparison.totals.prevClicks > 0 ? ((comparison.totals.clicks - comparison.totals.prevClicks) / comparison.totals.prevClicks) * 100 : null },
          { title: 'Commission (USD)', current: formatUsd(comparison.totals.usdCommission), previous: formatUsd(comparison.totals.prevUsdCommission), change: comparison.totals.prevUsdCommission > 0 ? ((comparison.totals.usdCommission - comparison.totals.prevUsdCommission) / comparison.totals.prevUsdCommission) * 100 : null },
        ].map((kpi) => <div key={kpi.title} className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">{selectedEvent.name} — {basisHeadline}: {kpi.title}</div>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <div><div className="text-[11px] text-slate-500">{selectedYear}</div><div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">{kpi.current}</div></div>
            <div><div className="text-[11px] text-slate-500">{selectedYear - 1}</div><div className="text-xl font-semibold text-slate-900 font-mono tabular-nums">{kpi.previous}</div></div>
          </div>
          <div className={`mt-2 text-xs font-semibold ${kpi.change === null ? 'text-slate-500' : kpi.change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>Change: {kpi.change === null ? 'No prior-year baseline' : `${kpi.change >= 0 ? '+' : ''}${kpi.change.toFixed(1)}%`}</div>
        </div>)}
      </div>
      <div className="text-xs text-slate-600">Best region ({periodTab === 'current' ? currentPeriodLabel : prevPeriodLabel}): <strong>{shownBestRegion?.region || '—'}</strong> · CR {shownConversionRate.toFixed(2)}% · AOV {formatUsd(shownAovUsd)} · EPC {formatUsd(shownEpcUsd)} · ROAS {shownRoas === null ? '—' : `${shownRoas.toFixed(1)}x`}</div>

      {/* Period tabs: this event month vs the same month last year. Each tab
          shows that month in full — regions, publishers, orders, clicks and
          ROAS. The KPI cards and summary above stay as the comparison view. */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Event period">
        <button
          type="button"
          role="tab"
          aria-selected={periodTab === 'current'}
          onClick={() => setPeriodTab('current')}
          className={`h-8 px-3.5 text-xs font-semibold rounded-lg cursor-pointer ${periodTab === 'current' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}
        >
          {currentPeriodLabel} (this year)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={periodTab === 'prev'}
          onClick={() => setPeriodTab('prev')}
          className={`h-8 px-3.5 text-xs font-semibold rounded-lg cursor-pointer ${periodTab === 'prev' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}
        >
          {prevPeriodLabel} (last year)
        </button>
        <span className="text-xs text-slate-500">Each tab shows that month in full.</span>
      </div>

      {/* Data Mode Hint Banner */}
      {(dateWarning || persistedDateWarning) && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{dateWarning || persistedDateWarning}</div>}
      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-slate-800">How Event Tracking Reads Your Data:</strong>{' '}
          If a Google Sheet has a <strong>Daily</strong> tab (or you upload a{' '}
          <strong>Daily Event CSV</strong>), exact single-day numbers appear as{' '}
          <span className="text-emerald-700 font-medium">Exact Date</span>. When
          only monthly tabs exist (e.g. Nov 2025 / Dec 2025 / Jan–Feb 2026),
          regions automatically show{' '}
          <span className="text-amber-700 font-medium">Month Total</span> so you
          can still compare regions &amp; YoY immediately.
        </span>
        <span className="font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
          Daily rows loaded: {formatInt(sheetDailyCount + manualDailyCount)}
        </span>
      </div>

      {/* Region-Wise Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Region-Wise Comparison — {selectedEvent.name} ({periodTab === 'current' ? `${selectedYear} vs ${selectedYear - 1}` : `${selectedYear - 1} month`})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All currencies converted to USD for fair region ranking. Adjust
              any region&apos;s calendar date directly in the Event Date column.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {periodTab === 'current' ? comparison.totals.exactDataRegions : prevExactRegions} exact-date ·{' '}
            {periodTab === 'current' ? comparison.totals.monthFallbackRegions : prevMonthRegions} month-total regions
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Region</th>
                {periodTab === 'current' && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap"><button type="button" onClick={() => toggleSort('usdRevenue')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer">Sales {selectedYear} (USD) {renderSortIcon('usdRevenue')}</button></th>
                )}
                <th className="py-2.5 px-3 text-right whitespace-nowrap">{periodTab === 'current' ? (
                  <>Sales {selectedYear - 1} (USD)</>
                ) : (
                  <button type="button" onClick={() => toggleSort('usdRevenue')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer">Sales {selectedYear - 1} (USD) {renderSortIcon('usdRevenue')}</button>
                )}</th>
                {periodTab === 'current' && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap"><button type="button" onClick={() => toggleSort('yoyPct')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer">Change % {renderSortIcon('yoyPct')}</button></th>
                )}
                <th className="py-2.5 px-3 whitespace-nowrap w-28">Share %</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('clicks')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Clicks
                    {renderSortIcon('clicks')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('orders')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Orders
                    {renderSortIcon('orders')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('conversionRate')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    CR %
                    {renderSortIcon('conversionRate')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('aovUsd')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    AOV
                    {renderSortIcon('aovUsd')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('epcUsd')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    EPC
                    {renderSortIcon('epcUsd')}
                  </button>
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('roas')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Comm · ROAS
                    {renderSortIcon('roas')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {displayRegions.length === 0 ? (
                <tr>
                  <td
                    colSpan={periodTab === 'current' ? 11 : 9}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No sheets connected yet. Link a Google Sheet or upload CSVs
                    to compare event performance across regions.
                  </td>
                </tr>
              ) : (
                displayRegions.map((origReg, idx) => { const reg = displayReg(origReg); const isPrev = periodTab === 'prev'; return (
                  <tr
                    key={reg.region}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="flex items-center gap-2"><span className="font-mono text-[11px] text-slate-400 w-5">#{idx + 1}</span><span className="font-semibold text-slate-900 text-[13px]">{reg.region}</span></div>
                      <div className="text-[11px] text-slate-500 truncate pl-7" title={reg.sheetNames.join(', ')}>{reg.sheetNames.join(' · ')}</div>
                      <div className="mt-1 pl-7">{isPrev ? (<span className="h-7 inline-flex items-center px-1.5 text-[10px] font-mono text-slate-800">{reg.eventDate}</span>) : (<input type="date" aria-label={`Event date for ${reg.region}`} min={`${selectedYear}-01-01`} max={`${selectedYear}-12-31`} value={reg.eventDate} onChange={(e) => setOverrideDate(reg.region, e.target.value)} className="h-7 px-1.5 text-[10px] bg-slate-50 border border-slate-200 rounded-md font-mono text-slate-800 cursor-pointer" />)} <span className="text-[10px] text-slate-500">{dataSourceBadge(reg.dataSource)}</span></div>
                    </td>
                    {!isPrev && (
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums font-semibold text-slate-900 text-[13px]">
                        {formatUsd(reg.usdRevenue)}
                      </div>
                      {reg.currency !== '$' && reg.localRevenue > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatCurrency(reg.localRevenue, reg.currency)}
                        </div>
                      )}
                    </td>
                    )}

                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-700">{reg.prevDataSource === 'no_data' ? <span className="text-slate-500 text-[11px]">No {selectedYear - 1} data</span> : formatUsd(reg.prevUsdRevenue)}</td>
                    {!isPrev && (
                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">{reg.prevDataSource === 'no_data' ? <span className="text-slate-500 text-[11px]">No {selectedYear - 1} data</span> : reg.yoyPct !== null ? <span className={`font-semibold ${reg.yoyPct >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{reg.yoyPct >= 0 ? '+' : ''}{reg.yoyPct.toFixed(1)}%</span> : '—'}</td>
                    )}

                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(reg.sharePct)
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 w-9 text-right">
                          {reg.sharePct.toFixed(0)}%
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatInt(reg.clicks)}
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 font-medium whitespace-nowrap">
                      {formatInt(reg.orders)}
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {reg.conversionRate.toFixed(2)}%
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {reg.orders > 0 ? formatUsd(reg.aovUsd) : '—'}
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {reg.clicks > 0 ? `$${reg.epcUsd.toFixed(2)}` : '—'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">
                        {formatUsd(reg.usdCommission)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {reg.roas !== null ? `${reg.roas.toFixed(1)}x ROAS` : '—'}
                      </div>
                    </td>
                  </tr>
                ); })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Best Region per Event — which region runs best on each event */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Best Region per Event — {bestYears[0]}{bestYears[1] ? ` vs ${bestYears[1]}` : ''}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Every event, every region. Pick one year or two — and one region or all.
              {bestYears[1]
                ? ` Each region cell shows ${bestYears[0]} sales on top, ${bestYears[1]} below, then the change between them. The best region is the one whose sales grew most between the two years.`
                : ' The best region is the highest-selling region for that event. Sales are shown in native currency per region.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium">Year</span>
              <select
                aria-label="Best table first year"
                value={bestYearA}
                onChange={(e) => setBestYearPair(Number(e.target.value), bestYearB)}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono font-medium cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium">Compare with</span>
              <select
                aria-label="Best table second year"
                value={bestYearB === null ? 'none' : bestYearB}
                onChange={(e) => setBestYearPair(bestYearA, e.target.value === 'none' ? null : Number(e.target.value))}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono font-medium cursor-pointer"
              >
                <option value="none">Single year</option>
                {yearOptions.filter((y) => y !== bestYearA).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium">Region</span>
              <select
                aria-label="Best table region filter"
                value={effectiveBestRegion}
                onChange={(e) => setBestRegionFilter(e.target.value)}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
              >
                <option value="all">All regions</option>
                {bestRegionsList.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="font-medium">Network</span>
              <select
                aria-label="Best table network filter"
                value={effectiveBestNetwork}
                onChange={(e) => setBestNetworkFilter(e.target.value)}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
              >
                <option value="all">All networks</option>
                {bestNetworksList.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleExportBestCsv}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Event</th>
                {effectiveBestRegion === 'all' && (
                  <th className="py-2.5 px-3 whitespace-nowrap">Best region</th>
                )}
                {effectiveBestRegion === 'all' ? (
                  bestRegionsList.map((region) => (
                    <th key={region} className="py-2.5 px-3 text-right whitespace-nowrap">{region} · Sales</th>
                  ))
                ) : (
                  <>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Sales</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Change %</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Orders</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Clicks</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {bestPerEvent.map((row) => {
                const best = bestForEvent(row);
                const y1 = row.years[0];
                const y2 = row.years[1];
                const single = effectiveBestRegion !== 'all'
                  ? y1.regions.find((r) => r.region === effectiveBestRegion)
                  : undefined;
                const singlePrev = y2?.regions.find((r) => r.region === effectiveBestRegion);
                const singleChange = single && singlePrev && singlePrev.usdRevenue > 0 && single.usdRevenue > 0
                  ? ((single.usdRevenue - singlePrev.usdRevenue) / singlePrev.usdRevenue) * 100
                  : null;
                return (
                  <tr key={row.eventId} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-semibold text-slate-900 text-[13px]">{row.eventName}</span>
                      <div className="text-[11px] text-slate-500">{row.category}</div>
                    </td>
                    {effectiveBestRegion === 'all' && (
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {best ? (
                          <>
                            <span className="inline-block px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 bg-emerald-100 rounded">{best.region}</span>
                            <div className="text-[11px] text-slate-600 font-mono tabular-nums mt-0.5">
                              {best.changePct !== null
                                ? `${best.changePct >= 0 ? '+' : ''}${best.changePct.toFixed(1)}%`
                                : formatUsd(best.usdRevenue)}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    )}
                    {effectiveBestRegion === 'all' ? (
                      bestRegionsList.map((region) => {
                        const m1 = y1.regions.find((r) => r.region === region);
                        const m2 = y2?.regions.find((r) => r.region === region);
                        const hasData = (m1 && (m1.usdRevenue > 0 || m1.clicks > 0 || m1.orders > 0)) || (m2 && (m2.usdRevenue > 0 || m2.clicks > 0 || m2.orders > 0));
                        const change = m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
                          ? ((m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue) * 100
                          : null;
                        const isBest = best !== null && best.region === region;
                        return (
                          <td key={region} className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${isBest ? 'bg-emerald-50' : ''}`}>
                            {!hasData ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <>
                                <div className="font-semibold text-slate-900">
                                  {m1 && m1.usdRevenue > 0 ? formatCurrency(m1.localRevenue, m1.currency) : '—'}
                                </div>
                                {y2 && (
                                  <div className="text-slate-500">
                                    {m2 && m2.usdRevenue > 0 ? formatCurrency(m2.localRevenue, m2.currency) : '—'}
                                  </div>
                                )}
                                {y2 && (
                                  <div>
                                    {change !== null ? (
                                      <span className={`font-semibold ${change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{change >= 0 ? '+' : ''}{change.toFixed(1)}%</span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                        );
                      })
                    ) : (
                      <>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{single && single.usdRevenue > 0 ? formatCurrency(single.localRevenue, single.currency) : '—'}</div>
                          {y2 && (<div className="text-slate-500">{singlePrev && singlePrev.usdRevenue > 0 ? formatCurrency(singlePrev.localRevenue, singlePrev.currency) : '—'}</div>)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {!y2 ? (<span className="text-slate-400">—</span>) : singleChange !== null ? (<span className={`font-semibold ${singleChange >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{singleChange >= 0 ? '+' : ''}{singleChange.toFixed(1)}%</span>) : (<span className="text-slate-400">—</span>)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">{single ? formatInt(single.orders) : '—'}</div>
                          {y2 && (<div className="text-slate-500">{singlePrev ? formatInt(singlePrev.orders) : '—'}</div>)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">{single ? formatInt(single.clicks) : '—'}</div>
                          {y2 && (<div className="text-slate-500">{singlePrev ? formatInt(singlePrev.clicks) : '—'}</div>)}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top Event Publishers Across Regions — both years in every row */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Top Publishers — {selectedEvent.name} ({currentPeriodLabel} vs {prevPeriodLabel})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Identify top converting partners for this event to send VIP vouchers, commission boosts, or thank-you outreach.</p>
            <p className="text-xs text-slate-500 mt-0.5">Each row shows {currentPeriodLabel} over {prevPeriodLabel} — compare both years to spot dropped or rising partners for outreach.</p>
            <p className="text-xs text-slate-600 mt-1">Showing {Math.min(publisherLimit, shownTopPublishers.length)} of {shownTopPublishers.length} publishers · sorted by {pubYoYFilter === 'dropped' ? selectedYear - 1 : selectedYear} sales (highest first){pubYoYFilter === 'both' ? ' · both years only' : pubYoYFilter === 'dropped' ? ` · dropped in ${selectedYear} only` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter top publishers by year-on-year status"
              value={pubYoYFilter}
              onChange={(e) => setPubYoYFilter(e.target.value as 'all' | 'both' | 'dropped')}
              className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">
                All publishers ({filteredMergedPublishers.length})
              </option>
              <option value="both">
                Both years ({mergedBothYearsCount})
              </option>
              <option value="dropped">
                Dropped in {selectedYear} ({mergedDroppedCount})
              </option>
            </select>
            <select
              aria-label="Filter top publishers by region"
              value={pubRegionFilter}
              onChange={(e) => setPubRegionFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">
                All Regions ({filteredMergedPublishers.length})
              </option>
              {comparison.regions.map((r) => (
                <option key={r.region} value={r.region}>
                  {r.region}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter top publishers by network"
              value={effectiveBestNetwork}
              onChange={(e) => setBestNetworkFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">
                All Networks
              </option>
              {bestNetworksList.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportPublishersCsv}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Publishers
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Publisher</th>
                <th className="py-2.5 px-3">Region &amp; Network</th>
                <th className="py-2.5 px-3">Period</th>
                <th className="py-2.5 px-3 text-right">Sales</th>
                <th className="py-2.5 px-3 text-right">Change %</th>
                <th className="py-2.5 px-3 text-right">Clicks</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th className="py-2.5 px-3 text-right">CR %</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Join Date</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {shownTopPublishers.length > 0 && (
                <tr className="bg-blue-50 font-semibold border-b-2 border-blue-100">
                  <td className="py-2.5 px-4">
                    <span className="text-slate-900 text-[13px]">Total — {shownTopPublishers.length} publishers</span>
                    <div className="text-[11px] text-slate-500 font-normal">Sales in USD (regions use different currencies)</div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">
                    {pubRegionFilter === 'all' ? 'All regions' : pubRegionFilter}
                    {effectiveBestNetwork !== 'all' ? ` · ${effectiveBestNetwork}` : ''}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="text-slate-700 font-medium">{currentPeriodLabel}</div>
                    <div className="text-slate-500">{prevPeriodLabel}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-900">{formatUsd(publisherTotals.curUsd)}</div>
                    <div className="text-slate-700 mt-1">{formatUsd(publisherTotals.prevUsd)}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {publisherTotals.changePct === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <span
                        className={
                          publisherTotals.changePct < 0
                            ? 'font-semibold text-red-600'
                            : publisherTotals.changePct > 0
                              ? 'font-semibold text-emerald-700'
                              : 'text-slate-600'
                        }
                      >
                        {publisherTotals.changePct >= 0 ? '+' : ''}{publisherTotals.changePct.toFixed(1)}%
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    <div className="font-medium text-slate-900">{formatInt(publisherTotals.curClicks)}</div>
                    <div className="text-slate-500">{formatInt(publisherTotals.prevClicks)}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    <div className="font-medium text-slate-900">{formatInt(publisherTotals.curOrders)}</div>
                    <div className="text-slate-500">{formatInt(publisherTotals.prevOrders)}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    <div>{publisherTotals.curCr !== null ? `${publisherTotals.curCr.toFixed(2)}%` : '—'}</div>
                    <div>{publisherTotals.prevCr !== null ? `${publisherTotals.prevCr.toFixed(2)}%` : '—'}</div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">—</td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">—</td>
                </tr>
              )}
              {shownTopPublishers.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="py-8 text-center text-sm text-slate-500"
                  >
                    No publisher sales data loaded for {selectedEvent.name}{' '}
                    {selectedYear} or {selectedYear - 1} yet. Once you sync daily or monthly data for
                    this event period, top publishers will rank here
                    automatically.
                  </td>
                </tr>
              ) : (
                shownTopPublishers.slice(0, publisherLimit).map((row) => {
                  const insight = row.current?.insight ?? row.prev?.insight;
                  return (
                  <tr
                    key={row.uid}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-2.5 px-4 max-w-[240px]">
                      {insight ? (
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(insight)}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer text-[13px]"
                        >
                          {row.publisherName}
                        </button>
                      ) : (
                        <span className="font-medium text-slate-900 truncate block max-w-full text-[13px]">
                          {row.publisherName}
                        </span>
                      )}
                      {row.publisherId && (
                        <div className="text-[11px] text-slate-500 font-mono">
                          ID {row.publisherId}
                        </div>
                      )}
                      {!row.current && row.prev && (
                        <div className="mt-0.5">
                          <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 bg-amber-100 rounded">Dropped in {selectedYear}</span>
                        </div>
                      )}
                      {row.current && !row.prev && (
                        <div className="mt-0.5">
                          <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-100 rounded">New in {selectedYear}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                      {row.network} {row.region}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div
                        className={
                          row.current?.source === 'daily'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-700 font-medium'
                        }
                      >
                        {row.current ? publisherPeriodLabel(row.current) : '—'}
                      </div>
                      <div
                        className={
                          row.prev?.source === 'daily'
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }
                      >
                        {row.prev ? prevPublisherPeriodLabel(row.prev) : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {row.current ? formatCurrency(row.current.localRevenue, row.current.currency) : '—'}
                      </div>
                      <div className="text-slate-700 mt-1">
                        {row.prev ? formatCurrency(row.prev.localRevenue, row.prev.currency) : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.salesChangePct === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span
                          className={
                            row.salesChangePct < 0
                              ? 'font-semibold text-red-600'
                              : row.salesChangePct > 0
                                ? 'font-semibold text-emerald-700'
                                : 'text-slate-600'
                          }
                        >
                          {row.salesChangePct >= 0 ? '+' : ''}{row.salesChangePct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div className="font-medium text-slate-900">
                        {row.current ? formatInt(row.current.clicks) : '—'}
                      </div>
                      <div className="text-slate-500">
                        {row.prev ? formatInt(row.prev.clicks) : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div className="font-medium text-slate-900">
                        {row.current ? formatInt(row.current.orders) : '—'}
                      </div>
                      <div className="text-slate-500">
                        {row.prev ? formatInt(row.prev.orders) : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      <div>
                        <span>{row.current ? `${row.current.conversionRate.toFixed(2)}%` : '—'}</span>
                        {row.current && row.current.conversionRate > 20 && row.current.clicks < 100 && <div className="text-[10px] font-semibold text-amber-700">Small sample — check</div>}
                      </div>
                      <div>
                        <span>{row.prev ? `${row.prev.conversionRate.toFixed(2)}%` : '—'}</span>
                        {row.prev && row.prev.conversionRate > 20 && row.prev.clicks < 100 && <div className="text-[10px] font-semibold text-amber-700">Small sample — check</div>}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">
                      {formatJoinDate(row.joinDate)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {insight ? (
                        <button
                          type="button"
                          onClick={() => onOpenOutreach(insight)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Email
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {shownTopPublishers.length > publisherLimit && <div className="border-t border-slate-100 px-5 py-3 text-center"><button type="button" onClick={() => setPublisherLimit((n) => n + 50)} className="text-xs font-semibold text-blue-700 hover:underline">Show 50 more publishers</button></div>}
      </div>

      {/* Add Custom Event Modal */}
      {isAddEventOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateCustomEvent}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Create Custom Event
              </h3>
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-slate-700 block">
                  Event Name
                </span>
                <input
                  type="text"
                  required
                  value={newEventName}
                  onChange={(e) => setNewEventName(e.target.value)}
                  placeholder="e.g. Brand Anniversary Sale, Winter Clearance"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700 block">
                  Event Date
                </span>
                <input
                  type="date"
                  required
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700 block">
                  Window Days After Event (for Window mode)
                </span>
                <input
                  type="number"
                  min={0}
                  max={14}
                  value={newEventWindowAfter}
                  onChange={(e) =>
                    setNewEventWindowAfter(Number(e.target.value))
                  }
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={newEventRegional}
                  onChange={(e) => setNewEventRegional(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Each region can have a different date
              </label>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-8 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                Save Event
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Daily Event CSV Modal */}
      {isUploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Upload Daily / Event Report CSV
              </h3>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Upload any daily CSV from AWIN, Impact, or CJ containing a{' '}
                <strong>Date</strong> column (e.g.{' '}
                <span className="font-mono">2026-11-27</span>) plus{' '}
                <strong>Revenue / Sales, Clicks, Orders, Commission</strong>{' '}
                (with optional Publisher Name).
              </p>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700 block">
                  Assign to Sheet / Region
                </span>
                <select
                  value={uploadSheetId}
                  onChange={(e) => setUploadSheetId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  {sheets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.network} {s.region} · {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700 block">
                  Select CSV File
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleDailyCsvUpload(f);
                  }}
                  className="block w-full text-xs text-slate-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                />
              </label>

              {uploadError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-700">
                  {uploadError}
                </div>
              )}
              {uploadStatus && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-700 font-medium">
                  {uploadStatus}
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              {manualDailyRows.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setManualDailyRows([]);
                    saveManualDailyRows([]);
                    setUploadStatus('Cleared uploaded daily rows.');
                  }}
                  className="text-xs text-red-600 hover:underline cursor-pointer"
                >
                  Clear Uploaded Daily Data ({manualDailyRows.length})
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="h-8 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

