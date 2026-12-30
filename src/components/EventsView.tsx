import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Mail,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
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
import { compareNullableNumber, formatJoinDate } from '../utils/dateFormat';
import {
  exportBestRegionPerEventExcel,
  exportEventPublishersExcel,
  exportFullEventReportExcel,
  exportRegionComparisonExcel,
} from '../utils/eventExcelExport';
import { EventsPlannerPanel } from './EventsPlannerPanel';
import { parseCsvText, parseDailyTabRows } from '../services/sheetsApi';
import {
  BUILTIN_SPECIAL_EVENTS,
  BestRegionEventRow,
  buildBestRegionPerEvent,
  buildEventRegionComparison,
  CustomEventStored,
  EventBreakdownMode,
  EventDateOverrides,
  EventRegionMetric,
  EventScopeMode,
  getDataCheckReasons,
  isMonthInProgress,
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
  globalFilters: {
    network: string;
    region: string;
    sheetId: string;
    year: string;
    months: string[];
    sheetNames: LinkedSheet[];
  };
  onClearGlobalFilters: () => void;
}

type ActiveEventsTab = 'regions' | 'publishers' | 'all_events' | 'sheet_wise';
type PubStatusFilter = 'all' | 'growing' | 'declining' | 'new';
type YearViewMode = 'compare' | 'single';
type SheetWiseLayout = 'by_region' | 'flat';
type RegionSortKey =
  | 'region'
  | 'usdRevenue'
  | 'prevUsdRevenue'
  | 'yoyPct'
  | 'orders'
  | 'clicks'
  | 'usdCommission';
type SheetSortKey =
  | 'sheet'
  | 'usdRevenue'
  | 'prevUsdRevenue'
  | 'yoyPct'
  | 'orders'
  | 'clicks'
  | 'usdCommission';

const EVENTS_VIEW_STORAGE_KEY = 'affiliatepulse_events_view_v1';

function formatUsdWhole(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 100) {
    return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
  }
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUsdExact(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatShortDayMonth(iso: string): string {
  const dt = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatFullDateLabel(iso: string): string {
  const dt = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatMonthOnly(monthKey: string): string {
  const dt = new Date(`${monthKey}-01T12:00:00`);
  if (Number.isNaN(dt.getTime())) return monthKey;
  return dt.toLocaleDateString('en-US', { month: 'long' });
}

function formatMonthYear(monthKey: string): string {
  const dt = new Date(`${monthKey}-01T12:00:00`);
  if (Number.isNaN(dt.getTime())) return monthKey;
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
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

  const [yearViewMode, setYearViewMode] = useState<YearViewMode>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const vm = String(
          (JSON.parse(raw) as { yearViewMode?: unknown }).yearViewMode || ''
        );
        if (vm === 'single' || vm === 'compare') return vm;
      }
    } catch {
      // ignore corrupt storage
    }
    return 'compare';
  });

  const isSingleYear = yearViewMode === 'single';

  const [selectedYear, setSelectedYear] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const y = Number((JSON.parse(raw) as { year?: unknown }).year);
        if (Number.isInteger(y) && y >= 2015 && y <= currentYear + 2) {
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

  const allEvents = useMemo<SpecialEventDef[]>(
    () => [
      ...BUILTIN_SPECIAL_EVENTS,
      ...customEvents.map(toEventDefFromCustom),
    ],
    [customEvents]
  );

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
    return 'month';
  });

  const [breakdown, setBreakdown] = useState<EventBreakdownMode>(() => {
    try {
      const raw = localStorage.getItem(EVENTS_VIEW_STORAGE_KEY);
      if (raw) {
        const b = String(
          (JSON.parse(raw) as { breakdown?: unknown }).breakdown || ''
        );
        if (b === 'region' || b === 'network_region') return b;
      }
    } catch {
      // ignore corrupt storage
    }
    return 'region';
  });

  // UI state for redesigned layout
  const [activeTab, setActiveTab] = useState<ActiveEventsTab>('regions');
  const [expandedRegionKey, setExpandedRegionKey] = useState<string | null>(null);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isPlannerOpen, setIsPlannerOpen] = useState(false);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);

  // Filters held inside "Filters" button panel
  const [localNetworkFilter, setLocalNetworkFilter] = useState<string>('all');
  const [localRegionFilter, setLocalRegionFilter] = useState<string>('all');
  const [localSheetFilter, setLocalSheetFilter] = useState<string>('all');
  const [globalSearch, setGlobalSearch] = useState<string>('');

  // Publishers tab state
  const [pubSearch, setPubSearch] = useState<string>('');
  const [pubStatusFilter, setPubStatusFilter] = useState<PubStatusFilter>('all');
  const [publisherLimit, setPublisherLimit] = useState<number>(10);

  // Regions table sort state
  const [sortKey, setSortKey] = useState<RegionSortKey>('usdRevenue');
  const [sortDesc, setSortDesc] = useState<boolean>(true);

  // Sheet-wise tab state
  const [sheetWiseSearch, setSheetWiseSearch] = useState<string>('');
  const [sheetWiseRegion, setSheetWiseRegion] = useState<string>('all');
  const [sheetWiseLayout, setSheetWiseLayout] =
    useState<SheetWiseLayout>('by_region');
  const [expandedSheetId, setExpandedSheetId] = useState<string | null>(null);
  const [sheetSortKey, setSheetSortKey] = useState<SheetSortKey>('usdRevenue');
  const [sheetSortDesc, setSheetSortDesc] = useState<boolean>(true);

  const [dateWarning, setDateWarning] = useState<string | null>(null);

  // Modals (preserved)
  const [isAddEventOpen, setIsAddEventOpen] = useState(false);
  const [newEventName, setNewEventName] = useState('');
  const [newEventDate, setNewEventDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [newEventRegional, setNewEventRegional] = useState(false);
  const [newEventWindowAfter, setNewEventWindowAfter] = useState(2);

  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadSheetId, setUploadSheetId] = useState<string>(
    () => sheets[0]?.id || ''
  );
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        EVENTS_VIEW_STORAGE_KEY,
        JSON.stringify({
          eventId: selectedEventId,
          year: selectedYear,
          yearViewMode,
          scope,
          breakdown,
        })
      );
    } catch {
      // ignore storage failures
    }
  }, [selectedEventId, selectedYear, yearViewMode, scope, breakdown]);

  useEffect(() => {
    if (isSingleYear && pubStatusFilter !== 'all') {
      setPubStatusFilter('all');
    }
    if (
      isSingleYear &&
      (sortKey === 'prevUsdRevenue' || sortKey === 'yoyPct')
    ) {
      setSortKey('usdRevenue');
      setSortDesc(true);
    }
    if (
      isSingleYear &&
      (sheetSortKey === 'prevUsdRevenue' || sheetSortKey === 'yoyPct')
    ) {
      setSheetSortKey('usdRevenue');
      setSheetSortDesc(true);
    }
  }, [isSingleYear, pubStatusFilter, sortKey, sheetSortKey]);

  useEffect(() => {
    setPublisherLimit(10);
  }, [selectedEventId, selectedYear, yearViewMode, scope, pubStatusFilter, pubSearch, globalSearch, localNetworkFilter, localRegionFilter, localSheetFilter]);

  useEffect(() => {
    setExpandedRegionKey(null);
    setExpandedSheetId(null);
  }, [selectedEventId, selectedYear, yearViewMode, breakdown, scope]);

  const selectedEvent =
    allEvents.find((e) => e.id === selectedEventId) || allEvents[0];
  const prevYear = selectedYear - 1;

  const yearOptions = useMemo(() => {
    const years = new Set<number>([
      currentYear + 1,
      currentYear,
      currentYear - 1,
      currentYear - 2,
      selectedYear,
    ]);
    for (const sh of sheets) {
      for (const r of sh.summaryRows) {
        const y = Number(r.monthKey.slice(0, 4));
        if (y >= 2015 && y <= currentYear + 2) years.add(y);
      }
      for (const r of sh.publisherRows) {
        const y = Number(r.monthKey.slice(0, 4));
        if (y >= 2015 && y <= currentYear + 2) years.add(y);
      }
      for (const r of sh.dailyRows || []) {
        const y = Number(r.dateKey.slice(0, 4));
        if (y >= 2015 && y <= currentYear + 2) years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [currentYear, selectedYear, sheets]);

  // Available options for Filters panel
  const networkOptions = useMemo(() => {
    const s = new Set<string>();
    for (const sh of sheets) {
      if (sh.network) s.add(sh.network.trim());
    }
    return Array.from(s).sort();
  }, [sheets]);

  const effectiveNetwork =
    localNetworkFilter === 'all' || networkOptions.includes(localNetworkFilter)
      ? localNetworkFilter
      : 'all';

  const networkScopedSheets = useMemo(
    () =>
      effectiveNetwork === 'all'
        ? sheets
        : sheets.filter((s) => s.network === effectiveNetwork),
    [sheets, effectiveNetwork]
  );

  const regionOptions = useMemo(() => {
    const s = new Set<string>();
    for (const sh of networkScopedSheets) {
      if (sh.region) s.add(sh.region.trim());
    }
    return Array.from(s).sort();
  }, [networkScopedSheets]);

  const effectiveRegion =
    localRegionFilter === 'all' || regionOptions.includes(localRegionFilter)
      ? localRegionFilter
      : 'all';

  const sheetOptions = useMemo(
    () =>
      effectiveRegion === 'all'
        ? networkScopedSheets
        : networkScopedSheets.filter((s) => s.region === effectiveRegion),
    [networkScopedSheets, effectiveRegion]
  );

  const effectiveSheet =
    localSheetFilter === 'all' ||
    sheetOptions.some((s) => s.id === localSheetFilter)
      ? localSheetFilter
      : 'all';

  // Sheets narrowed by local Filters panel (globalFilters already narrow `sheets` passed from App.tsx)
  const filteredSheets = useMemo(() => {
    return sheets.filter((s) => {
      if (effectiveNetwork !== 'all' && s.network !== effectiveNetwork) {
        return false;
      }
      if (effectiveRegion !== 'all' && s.region !== effectiveRegion) {
        return false;
      }
      if (effectiveSheet !== 'all' && s.id !== effectiveSheet) {
        return false;
      }
      return true;
    });
  }, [sheets, effectiveNetwork, effectiveRegion, effectiveSheet]);

  const comparison = useMemo(
    () =>
      buildEventRegionComparison({
        sheets: filteredSheets,
        insights,
        manualDailyRows,
        eventDef: selectedEvent,
        year: selectedYear,
        scope,
        overrides: dateOverrides,
        fxRates,
        breakdown,
      }),
    [
      filteredSheets,
      insights,
      manualDailyRows,
      selectedEvent,
      selectedYear,
      scope,
      dateOverrides,
      fxRates,
      breakdown,
    ]
  );

  // Sheet-wise breakdown (one row per individual connected sheet, never merged across networks)
  const sheetWiseRows = useMemo(() => {
    const insightsBySheet = new Map<string, PublisherInsight[]>();
    for (const p of insights) {
      const arr = insightsBySheet.get(p.sheetId);
      if (arr) arr.push(p);
      else insightsBySheet.set(p.sheetId, [p]);
    }

    const baseRows = filteredSheets.map((sh) => {
      const res = buildEventRegionComparison({
        sheets: [sh],
        insights: insightsBySheet.get(sh.id) || [],
        manualDailyRows,
        eventDef: selectedEvent,
        year: selectedYear,
        scope,
        overrides: dateOverrides,
        fxRates,
        breakdown: 'region',
      });
      const metric = res.regions[0] || null;
      return {
        sheet: sh,
        metric,
        usdRevenue: metric?.usdRevenue ?? 0,
        prevUsdRevenue: metric?.prevUsdRevenue ?? 0,
        yoyPct: metric?.yoyPct ?? null,
        orders: metric?.orders ?? 0,
        clicks: metric?.clicks ?? 0,
        usdCommission: metric?.usdCommission ?? 0,
        localRevenue: metric?.localRevenue ?? 0,
        conversionRate: metric?.conversionRate ?? 0,
        aovUsd: metric?.aovUsd ?? 0,
        epcUsd: metric?.epcUsd ?? 0,
        roas: metric?.roas ?? null,
        dataSource: metric?.dataSource ?? 'no_data',
        prevDataSource: metric?.prevDataSource ?? 'no_data',
        isCurrentInProgress: metric?.isCurrentInProgress ?? false,
        checkData: metric?.checkData ?? false,
        checkDataReasons: metric?.checkDataReasons ?? [],
        eventDate: metric?.eventDate ?? '',
      };
    });

    // Compute per-region totals, sheet count, rank within region, and % share
    const byRegion = new Map<string, typeof baseRows>();
    for (const r of baseRows) {
      const key = r.sheet.region || 'Other';
      const arr = byRegion.get(key);
      if (arr) arr.push(r);
      else byRegion.set(key, [r]);
    }

    const regionTotals = new Map<
      string,
      { totalUsd: number; prevTotalUsd: number; count: number; topSheetId: string | null }
    >();
    const rankInRegion = new Map<string, number>();

    for (const [reg, list] of byRegion.entries()) {
      const sortedByRev = [...list].sort((a, b) => b.usdRevenue - a.usdRevenue);
      const totalUsd = list.reduce((s, r) => s + r.usdRevenue, 0);
      const prevTotalUsd = list.reduce((s, r) => s + r.prevUsdRevenue, 0);
      const top = sortedByRev[0];
      regionTotals.set(reg, {
        totalUsd,
        prevTotalUsd,
        count: list.length,
        topSheetId: top && top.usdRevenue > 0 ? top.sheet.id : null,
      });
      sortedByRev.forEach((item, idx) => rankInRegion.set(item.sheet.id, idx + 1));
    }

    return baseRows.map((r) => {
      const regKey = r.sheet.region || 'Other';
      const info = regionTotals.get(regKey)!;
      const sharePct =
        info.totalUsd > 0 ? (r.usdRevenue / info.totalUsd) * 100 : null;
      return {
        ...r,
        regionKey: regKey,
        regionSheetCount: info.count,
        regionTotalUsd: info.totalUsd,
        regionPrevTotalUsd: info.prevTotalUsd,
        regionSharePct: sharePct,
        rankInRegion: rankInRegion.get(r.sheet.id) ?? 1,
        isTopInRegion: info.count > 1 && info.topSheetId === r.sheet.id,
      };
    });
  }, [
    filteredSheets,
    insights,
    manualDailyRows,
    selectedEvent,
    selectedYear,
    scope,
    dateOverrides,
    fxRates,
  ]);

  const sheetWiseRegionChips = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of sheetWiseRows) {
      map.set(r.regionKey, (map.get(r.regionKey) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([region, count]) => ({ region, count }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.region.localeCompare(b.region);
      });
  }, [sheetWiseRows]);

  const effectiveSheetWiseRegion =
    sheetWiseRegion === 'all' ||
    sheetWiseRegionChips.some((c) => c.region === sheetWiseRegion)
      ? sheetWiseRegion
      : 'all';

  const visibleSheetWiseRows = useMemo(() => {
    const q = (sheetWiseSearch || globalSearch).trim().toLowerCase();
    const list = sheetWiseRows.filter((r) => {
      if (
        effectiveSheetWiseRegion !== 'all' &&
        r.regionKey !== effectiveSheetWiseRegion
      ) {
        return false;
      }
      if (q) {
        const hay = `${r.sheet.name} ${r.sheet.network} ${r.sheet.region} ${r.sheet.currency}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir: 'asc' | 'desc' = sheetSortDesc ? 'desc' : 'asc';
    return [...list].sort((a, b) => {
      if (sheetSortKey === 'sheet') {
        const cmp = `${a.sheet.network} ${a.sheet.region} ${a.sheet.name}`.localeCompare(
          `${b.sheet.network} ${b.sheet.region} ${b.sheet.name}`
        );
        return dir === 'asc' ? cmp : -cmp;
      }
      const cmp =
        sheetSortKey === 'yoyPct'
          ? compareNullableNumber(a.yoyPct, b.yoyPct, dir)
          : compareNullableNumber(a[sheetSortKey], b[sheetSortKey], dir);
      if (cmp !== 0) return cmp;
      return b.usdRevenue - a.usdRevenue;
    });
  }, [
    sheetWiseRows,
    effectiveSheetWiseRegion,
    sheetWiseSearch,
    globalSearch,
    sheetSortKey,
    sheetSortDesc,
  ]);

  const groupedSheetWise = useMemo(() => {
    const map = new Map<string, typeof visibleSheetWiseRows>();
    for (const r of visibleSheetWiseRows) {
      const arr = map.get(r.regionKey);
      if (arr) arr.push(r);
      else map.set(r.regionKey, [r]);
    }
    return Array.from(map.entries())
      .map(([region, items]) => {
        const sortedItems = [...items].sort(
          (a, b) => b.usdRevenue - a.usdRevenue
        );
        const totalUsd = items.reduce((s, r) => s + r.usdRevenue, 0);
        const prevTotalUsd = items.reduce((s, r) => s + r.prevUsdRevenue, 0);
        return {
          region,
          items: sortedItems,
          totalUsd,
          prevTotalUsd,
          sheetCount: items.length,
        };
      })
      .sort((a, b) => {
        // Multi-sheet regions first, then highest total sales
        const aMulti = a.sheetCount > 1 ? 1 : 0;
        const bMulti = b.sheetCount > 1 ? 1 : 0;
        if (bMulti !== aMulti) return bMulti - aMulti;
        return b.totalUsd - a.totalUsd;
      });
  }, [visibleSheetWiseRows]);

  const toggleSheetSort = (key: SheetSortKey) => {
    if (sheetSortKey === key) setSheetSortDesc((d) => !d);
    else {
      setSheetSortKey(key);
      setSheetSortDesc(key !== 'sheet');
    }
  };

  const handleExportSheetWiseCsv = () => {
    const esc = (v: string | number | null | undefined) => {
      const str = v === null || v === undefined ? '' : String(v);
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      'Event',
      'Year',
      'Network',
      'Region',
      'Sheet Name',
      'Currency',
      'Region Share %',
      'Rank in Region',
      `Sales ${selectedYear} (USD)`,
      `Sales ${selectedYear} (Local)`,
      ...(isSingleYear
        ? []
        : [`Sales ${prevYear} (USD)`, 'YoY Change %']),
      'Orders',
      'Clicks',
      'CR %',
      'AOV (USD)',
      'EPC (USD)',
      'Commission (USD)',
      'ROAS',
      'Data Source',
    ];
    const lines = [headers.map(esc).join(',')];
    for (const r of visibleSheetWiseRows) {
      lines.push(
        [
          selectedEvent.name,
          selectedYear,
          r.sheet.network,
          r.sheet.region,
          r.sheet.name,
          r.sheet.currency,
          r.regionSharePct !== null ? r.regionSharePct.toFixed(1) : '',
          r.rankInRegion,
          r.usdRevenue.toFixed(2),
          r.localRevenue.toFixed(2),
          ...(isSingleYear
            ? []
            : [
                r.prevDataSource === 'no_data'
                  ? ''
                  : r.prevUsdRevenue.toFixed(2),
                r.yoyPct !== null ? r.yoyPct.toFixed(1) : '',
              ]),
          r.orders,
          r.clicks,
          r.clicks > 0 ? r.conversionRate.toFixed(2) : '',
          r.orders > 0 ? r.aovUsd.toFixed(2) : '',
          r.clicks > 0 ? r.epcUsd.toFixed(2) : '',
          r.usdCommission.toFixed(2),
          r.roas !== null ? r.roas.toFixed(2) : '',
          r.isCurrentInProgress ? 'In progress' : r.dataSource,
        ]
          .map(esc)
          .join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeEvent = selectedEvent.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.download = `Events_SheetWise_${safeEvent}_${selectedYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // All Events comparison (one row per event)
  const allEventsComparison = useMemo(
    () =>
      buildBestRegionPerEvent({
        sheets: filteredSheets,
        manualDailyRows,
        events: allEvents,
        years: isSingleYear ? [selectedYear] : [selectedYear, prevYear],
        scope,
        overrides: dateOverrides,
        fxRates,
        breakdown,
      }),
    [
      filteredSheets,
      manualDailyRows,
      allEvents,
      selectedYear,
      prevYear,
      isSingleYear,
      scope,
      dateOverrides,
      fxRates,
      breakdown,
    ]
  );

  const sortedRegions = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = q
      ? comparison.regions.filter(
          (r) =>
            r.region.toLowerCase().includes(q) ||
            r.baseRegion.toLowerCase().includes(q) ||
            r.sheetNames.some((sn) => sn.toLowerCase().includes(q))
        )
      : comparison.regions;

    const dir: 'asc' | 'desc' = sortDesc ? 'desc' : 'asc';
    return [...list].sort((a, b) => {
      if (sortKey === 'region') {
        return dir === 'asc'
          ? a.region.localeCompare(b.region)
          : b.region.localeCompare(a.region);
      }
      const cmp =
        sortKey === 'yoyPct'
          ? compareNullableNumber(a.yoyPct, b.yoyPct, dir)
          : compareNullableNumber(a[sortKey], b[sortKey], dir);
      if (cmp !== 0) return cmp;
      return a.region.localeCompare(b.region);
    });
  }, [comparison.regions, sortKey, sortDesc, globalSearch]);

  const masterEventDate = useMemo(
    () =>
      resolveEventDateForRegion(
        selectedEvent,
        selectedYear,
        'US',
        dateOverrides
      ),
    [selectedEvent, selectedYear, dateOverrides]
  );

  const eventMonthKey = masterEventDate.slice(0, 7);
  const eventMonthName = formatMonthOnly(eventMonthKey);
  const prevHasExactData = comparison.regions.some(
    (r) =>
      r.prevDataSource === 'exact_date' || r.prevDataSource === 'event_window'
  );
  const previousMonthKey = prevHasExactData
    ? resolveEventDateForRegion(
        selectedEvent,
        prevYear,
        'US',
        dateOverrides
      ).slice(0, 7)
    : `${prevYear}-${masterEventDate.slice(5, 7)}`;

  const currentPeriodLabel = formatMonthYear(eventMonthKey).replace(
    /^([A-Za-z]{3})[a-z]*/,
    '$1'
  );
  const prevPeriodLabel = formatMonthYear(previousMonthKey).replace(
    /^([A-Za-z]{3})[a-z]*/,
    '$1'
  );

  const isMonthBasis =
    scope === 'month' ||
    comparison.regions.some((r) => r.dataSource === 'month_fallback');
  const isCurrentInProgress = comparison.totals.isInProgress;

  const dataBasisLabel = useMemo(() => {
    if (isSingleYear) {
      if (isCurrentInProgress) {
        return `${eventMonthName} ${selectedYear} total (In progress — single year view)`;
      }
      if (selectedEvent.hasRegionalDates) {
        return isMonthBasis
          ? `Regional event months (${selectedYear} only · month data)`
          : `Regional event dates (${selectedYear} only · daily data)`;
      }
      if (isMonthBasis) {
        return `${eventMonthName} ${selectedYear} total (month data · single year view)`;
      }
      if (scope === 'window') {
        const start = `${formatShortDayMonth(comparison.regions[0]?.windowStart || masterEventDate)}`;
        const end = `${formatShortDayMonth(comparison.regions[0]?.windowEnd || masterEventDate)}`;
        return `${start} – ${end}, ${selectedYear} (daily event window · single year view)`;
      }
      return `${formatFullDateLabel(masterEventDate)} (daily data · single year view)`;
    }
    if (isCurrentInProgress) {
      return `${eventMonthName} total (In progress — month not finished yet, not compared with full ${eventMonthName} ${prevYear})`;
    }
    if (selectedEvent.hasRegionalDates) {
      return isMonthBasis
        ? `Regional event months (${selectedYear} vs ${prevYear}, month data)`
        : `Regional event dates (${selectedYear} vs ${prevYear}, daily data)`;
    }
    if (isMonthBasis) {
      return `${eventMonthName} total (month data · ${eventMonthName} ${selectedYear} vs ${eventMonthName} ${prevYear})`;
    }
    if (scope === 'window') {
      const start = `${formatShortDayMonth(comparison.regions[0]?.windowStart || masterEventDate)}`;
      const end = `${formatShortDayMonth(comparison.regions[0]?.windowEnd || masterEventDate)}`;
      return `${start} – ${end}, ${selectedYear} (daily event window)`;
    }
    return `${formatFullDateLabel(masterEventDate)} (daily data)`;
  }, [
    isSingleYear,
    isCurrentInProgress,
    eventMonthName,
    prevYear,
    selectedYear,
    selectedEvent.hasRegionalDates,
    isMonthBasis,
    scope,
    comparison.regions,
    masterEventDate,
  ]);

  // Publishers list filtered by search + status (All, Growing, Declining, New)
  const categorizedPublishers = useMemo(() => {
    const q = (pubSearch || globalSearch).trim().toLowerCase();
    return comparison.mergedTopPublishers
      .filter((row) => {
        if (!isSingleYear) return true;
        return (
          row.current !== null &&
          (row.current.usdRevenue > 0 ||
            row.current.orders > 0 ||
            row.current.clicks > 0)
        );
      })
      .map((row) => {
        const curRev = row.current?.usdRevenue ?? 0;
        const prevRev = row.prev?.usdRevenue ?? 0;
        const isNew = Boolean(row.current && (!row.prev || prevRev <= 0));
        const isDropped = Boolean(!row.current && prevRev > 0);
        const isGrowing =
          row.current !== null &&
          row.prev !== null &&
          prevRev > 0 &&
          curRev > prevRev;
        const isDeclining =
          isDropped ||
          (row.current !== null &&
            row.prev !== null &&
            prevRev > 0 &&
            curRev < prevRev);
        const status: 'growing' | 'declining' | 'new' | 'flat' = isNew
          ? 'new'
          : isGrowing
            ? 'growing'
            : isDeclining
              ? 'declining'
              : 'flat';
        const curReasons = row.current
          ? getDataCheckReasons({
              usdRevenue: row.current.usdRevenue,
              usdCommission: row.current.usdCommission,
              clicks: row.current.clicks,
              orders: row.current.orders,
            })
          : [];
        return { ...row, status, isDropped, checkDataReasons: curReasons };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.publisherName.toLowerCase().includes(q) ||
          row.region.toLowerCase().includes(q) ||
          row.network.toLowerCase().includes(q) ||
          row.sheetName.toLowerCase().includes(q) ||
          (row.publisherId || '').toLowerCase().includes(q)
        );
      });
  }, [comparison.mergedTopPublishers, isSingleYear, pubSearch, globalSearch]);

  const pubCounts = useMemo(() => {
    let growing = 0;
    let declining = 0;
    let nw = 0;
    for (const p of categorizedPublishers) {
      if (p.status === 'growing') growing++;
      else if (p.status === 'declining') declining++;
      else if (p.status === 'new') nw++;
    }
    return { all: categorizedPublishers.length, growing, declining, new: nw };
  }, [categorizedPublishers]);

  const visiblePublishers = useMemo(() => {
    if (pubStatusFilter === 'all') return categorizedPublishers;
    return categorizedPublishers.filter((p) => p.status === pubStatusFilter);
  }, [categorizedPublishers, pubStatusFilter]);

  // Roman Urdu summary box (100% dynamic from real Google Sheets data)
  const summaryParts = useMemo(() => {
    const activeRegions = comparison.regions.filter(
      (r) => r.dataSource !== 'no_data'
    );
    if (activeRegions.length === 0) {
      return (
        <>
          Is event ke liye abhi data mojood nahi hai. Google Sheet sync karein
          ya neeche <strong>Event Planner</strong> ke <strong>Advanced</strong>{' '}
          section se daily CSV upload karein.
        </>
      );
    }

    const bestRegion = activeRegions[0];
    const comparable = activeRegions.filter((r) => r.isComparable && r.yoyPct !== null);
    const biggestDrop = [...comparable]
      .filter((r) => (r.yoyPct ?? 0) < 0)
      .sort((a, b) => (a.yoyPct ?? 0) - (b.yoyPct ?? 0))[0];
    const topGrower = [...comparable]
      .filter((r) => (r.yoyPct ?? 0) > 0)
      .sort((a, b) => (b.yoyPct ?? 0) - (a.yoyPct ?? 0))[0];

    const missingCount = comparison.totals.missingPrevYearRegionsCount;
    const missingNames = comparison.totals.missingPrevYearRegionNames.join(', ');
    const warnCount = comparison.totals.dataWarningRegionsCount;
    const warnNames = comparison.totals.dataWarningRegionNames.join(', ');

    if (isSingleYear) {
      return (
        <>
          Sirf <strong>{selectedYear}</strong> ka data dikh raha hai (
          {activeRegions.length}{' '}
          {activeRegions.length === 1 ? 'region' : 'regions'}). Kul sales{' '}
          <strong>{formatUsdWhole(comparison.totals.usdRevenue)}</strong>,{' '}
          <strong>{formatInt(comparison.totals.orders)}</strong> orders aur{' '}
          <strong>{formatInt(comparison.totals.clicks)}</strong> clicks. Sab se
          zyada sales <strong>{bestRegion.region}</strong> se aayi (
          {formatUsdWhole(bestRegion.usdRevenue)}).
          {isCurrentInProgress && (
            <>
              {' '}
              <span className="text-[#92400e] font-medium">
                (Ye mahina abhi chal raha hai.)
              </span>
            </>
          )}
          {warnCount > 0 && (
            <>
              {' '}
              <span className="text-[#92400e] font-medium">
                ⚠ {warnNames} ka data check karein.
              </span>
            </>
          )}
        </>
      );
    }

    if (isCurrentInProgress) {
      return (
        <>
          {eventMonthName} abhi <strong>In progress</strong> hai (month
          mukammal nahi hua), is liye {prevYear} ke full month se compare nahi
          kiya gaya. Abhi tak sab se zyada sales{' '}
          <strong>{bestRegion.region}</strong> se aayi (
          {formatUsdWhole(bestRegion.usdRevenue)}).
          {warnCount > 0 && (
            <>
              {' '}
              <span className="text-[#92400e] font-medium">
                ⚠ {warnNames} ka data check karein.
              </span>
            </>
          )}
        </>
      );
    }

    const lflPct = comparison.totals.likeForLikeSalesPct;
    const lflCount = comparison.totals.comparableRegionsCount;

    return (
      <>
        {lflCount > 0 && lflPct !== null ? (
          <>
            Same {lflCount} {lflCount === 1 ? 'region' : 'regions'} mein sales{' '}
            <strong>
              {Math.abs(lflPct).toFixed(1)}%{' '}
              {lflPct > 0.05
                ? 'barhi'
                : lflPct < -0.05
                  ? 'kam hui'
                  : 'barabar rahi'}
            </strong>
            .{' '}
          </>
        ) : (
          <>
            {prevYear} ka comparison data abhi nahi mila.{' '}
          </>
        )}
        Sab se zyada sales <strong>{bestRegion.region}</strong> se aayi (
        {formatUsdWhole(bestRegion.usdRevenue)}).
        {biggestDrop && biggestDrop.yoyPct !== null ? (
          <>
            {' '}
            <strong>{biggestDrop.region}</strong> mein{' '}
            {Math.abs(biggestDrop.yoyPct).toFixed(1)}% girawat hai.
          </>
        ) : topGrower && topGrower.yoyPct !== null && lflCount > 1 ? (
          <>
            {' '}
            Sab se tez growth <strong>{topGrower.region}</strong> (+
            {topGrower.yoyPct.toFixed(1)}%) mein rahi.
          </>
        ) : null}
        {missingCount > 0 && (
          <>
            {' '}
            {missingCount} {missingCount === 1 ? 'region' : 'regions'} (
            {missingNames}) ka {prevYear} data nahi.
          </>
        )}
        {warnCount > 0 && (
          <>
            {' '}
            <span className="text-[#92400e] font-medium">
              ⚠ {warnNames} ka data check karein.
            </span>
          </>
        )}
      </>
    );
  }, [comparison, isSingleYear, isCurrentInProgress, eventMonthName, prevYear, selectedYear]);

  // Next upcoming event for bottom collapsed Event Planner bar
  const nextUpcomingEvent = useMemo(() => {
    const today = new Date();
    const todayIso = new Date(
      today.getTime() - today.getTimezoneOffset() * 60000
    )
      .toISOString()
      .slice(0, 10);
    let best: { name: string; date: string; id: string; year: number } | null =
      null;
    for (const ev of allEvents) {
      for (const yr of [currentYear, currentYear + 1]) {
        const dt = resolveEventDateForRegion(ev, yr, 'US', dateOverrides);
        if (dt >= todayIso && (!best || dt < best.date)) {
          best = { name: ev.name, date: dt, id: ev.id, year: yr };
        }
      }
    }
    return best;
  }, [allEvents, currentYear, dateOverrides]);

  // Active filter count (for "Filters" button label)
  const localFilterCount = [
    scope !== 'month',
    breakdown !== 'region',
    effectiveNetwork !== 'all',
    effectiveRegion !== 'all',
    effectiveSheet !== 'all',
    globalSearch.trim() !== '',
  ].filter(Boolean).length;

  const activeGlobalFilters = [
    globalFilters.network !== 'all',
    globalFilters.region !== 'all',
    globalFilters.sheetId !== 'all',
    globalFilters.year !== 'all',
    globalFilters.months.length > 0,
  ].some(Boolean);

  const invalidSavedOverride = Object.entries(
    dateOverrides[selectedEvent.id]?.[selectedYear] || {}
  ).find(([, date]) => !date.startsWith(`${selectedYear}-`));
  const persistedDateWarning = invalidSavedOverride
    ? `A saved event date is outside ${selectedYear}. It has been ignored. Reset dates in Event Planner → Advanced.`
    : null;

  // Helpers for existing Excel exports (preserving all 4 exports!)
  const exportGlobalFilterSummary = [
    activeGlobalFilters ? 'Global filters active' : '',
    effectiveNetwork !== 'all' ? `Network: ${effectiveNetwork}` : '',
    effectiveRegion !== 'all' ? `Region: ${effectiveRegion}` : '',
    effectiveSheet !== 'all'
      ? `Sheet: ${sheets.find((s) => s.id === effectiveSheet)?.name || ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ') || 'All Sheets';

  const publisherPeriodLabel = (
    pub: (typeof comparison.topPublishers)[number]
  ) => {
    const regionDate =
      comparison.regions.find((r) => r.baseRegion === pub.region)?.eventDate ||
      masterEventDate;
    return pub.source === 'daily'
      ? new Date(`${regionDate}T12:00:00`).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : new Date(`${regionDate.slice(0, 7)}-01T12:00:00`).toLocaleDateString(
          'en-US',
          { month: 'short', year: 'numeric' }
        );
  };

  const prevPublisherPeriodLabel = (
    pub: (typeof comparison.prevTopPublishers)[number]
  ) => {
    const reg = comparison.regions.find((r) => r.baseRegion === pub.region);
    const prevMonth =
      reg && reg.prevDataSource === 'month_fallback'
        ? `${prevYear}-${reg.eventDate.slice(5, 7)}`
        : reg?.prevYearEventDate.slice(0, 7) || previousMonthKey;
    return pub.source === 'daily'
      ? new Date(
          `${reg?.prevYearEventDate || masterEventDate}T12:00:00`
        ).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : new Date(`${prevMonth}-01T12:00:00`).toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
        });
  };

  const publisherTotals = useMemo(() => {
    let curUsd = 0;
    let prevUsd = 0;
    let curClicks = 0;
    let prevClicks = 0;
    let curOrders = 0;
    let prevOrders = 0;
    for (const row of visiblePublishers) {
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
  }, [visiblePublishers]);

  const bestForEvent = (
    row: BestRegionEventRow
  ): {
    region: string;
    changePct: number | null;
    usdRevenue: number;
    localRevenue: number;
    currency: string;
  } | null => {
    const y1 = row.years[0];
    const y2 = row.years[1];
    if (!y1) return null;
    const withData = y1.regions.filter((r) => r.usdRevenue > 0);
    if (withData.length === 0) return null;
    if (y2) {
      let best: {
        region: string;
        changePct: number;
        usdRevenue: number;
        localRevenue: number;
        currency: string;
      } | null = null;
      for (const r of withData) {
        if (!r.isComparable) continue;
        const prevUsd =
          y2.regions.find((p) => p.region === r.region)?.usdRevenue ?? 0;
        if (prevUsd <= 0) continue;
        const changePct = ((r.usdRevenue - prevUsd) / prevUsd) * 100;
        if (!best || changePct > best.changePct) {
          best = {
            region: r.region,
            changePct,
            usdRevenue: r.usdRevenue,
            localRevenue: r.localRevenue,
            currency: r.currency,
          };
        }
      }
      if (best) return best;
    }
    const top = [...withData].sort((a, b) => b.usdRevenue - a.usdRevenue)[0];
    return {
      region: top.region,
      changePct: null,
      usdRevenue: top.usdRevenue,
      localRevenue: top.localRevenue,
      currency: top.currency,
    };
  };

  const getRegionSheetInput = () => ({
    eventName: selectedEvent.name,
    eventId: selectedEvent.id,
    year: selectedYear,
    scope,
    breakdown,
    periodTab: 'current' as const,
    currentPeriodLabel,
    prevPeriodLabel,
    filterSummary: exportGlobalFilterSummary,
    regions: sortedRegions,
  });

  const getPublishersSheetInput = () => ({
    eventName: selectedEvent.name,
    eventId: selectedEvent.id,
    year: selectedYear,
    scope,
    hasRegionalDates: selectedEvent.hasRegionalDates,
    currentPeriodLabel,
    prevPeriodLabel,
    pubYoYFilter:
      pubStatusFilter === 'declining'
        ? ('dropped' as const)
        : pubStatusFilter === 'growing'
          ? ('both' as const)
          : ('all' as const),
    regionFilter: effectiveRegion,
    sheetFilter: effectiveSheet,
    sheetFilterLabel:
      effectiveSheet !== 'all'
        ? sheets.find((s) => s.id === effectiveSheet)?.name || 'Selected Sheet'
        : 'All Sheets',
    globalFilterSummary: exportGlobalFilterSummary,
    publishers: visiblePublishers,
    totals: publisherTotals,
    getCurrentPeriodLabel: publisherPeriodLabel,
    getPrevPeriodLabel: prevPublisherPeriodLabel,
  });

  const getBestPerEventSheetInput = () => ({
    y1: selectedYear,
    y2: prevYear,
    scope,
    breakdown,
    currencyMode: 'usd' as const,
    regionFilter: effectiveRegion,
    networkFilter: effectiveNetwork,
    regionsList: Array.from(
      new Set(
        filteredSheets.map((s) =>
          breakdown === 'network_region'
            ? `${s.network} ${s.region}`
            : s.region
        )
      )
    ).sort(),
    rows: allEventsComparison,
    getBestForEvent: bestForEvent,
  });

  const handleExportFullReport = () => {
    exportFullEventReportExcel({
      regionSheet: getRegionSheetInput(),
      publishersSheet: getPublishersSheetInput(),
      bestPerEventSheet: getBestPerEventSheetInput(),
    });
  };

  const handleExportRegionsReport = () => {
    exportRegionComparisonExcel(getRegionSheetInput());
  };

  const handleExportPublishersReport = () => {
    exportEventPublishersExcel(getPublishersSheetInput());
  };

  const handleExportAllEventsReport = () => {
    exportBestRegionPerEventExcel(getBestPerEventSheetInput());
  };

  // Date overrides / Custom event / CSV upload handlers (preserved)
  const setOverrideDate = (regionOrAll: string, isoDate: string) => {
    if (!isoDate) return;
    if (!isoDate.startsWith(`${selectedYear}-`)) {
      setDateWarning(
        `Event dates must stay within ${selectedYear}. Change the year dropdown to view another year.`
      );
      return;
    }
    const targetMonth = isoDate.slice(0, 7);
    const targetSheets =
      regionOrAll === '__ALL__'
        ? sheets
        : sheets.filter((s) => s.region === regionOrAll);
    const hasMonthData =
      targetSheets.some(
        (s) =>
          s.summaryRows.some((r) => r.monthKey === targetMonth) ||
          s.publisherRows.some((r) => r.monthKey === targetMonth) ||
          (s.dailyRows || []).some((r) =>
            r.dateKey.startsWith(`${targetMonth}-`)
          )
      ) ||
      manualDailyRows.some(
        (r) =>
          targetSheets.some((s) => s.id === r.sheetId) &&
          r.dateKey.startsWith(`${targetMonth}-`)
      );
    if (!hasMonthData) {
      setDateWarning(
        `Date updated to ${isoDate}, but no data is synced for ${formatMonthYear(targetMonth)} yet.`
      );
    } else {
      setDateWarning(null);
    }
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
      next[selectedEvent.id][selectedYear] = { __ALL__: isoDate };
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
      const parsed = parseDailyTabRows(grid, targetSheet.id, file.name, false);
      if (parsed.length === 0) {
        setUploadError(
          'Could not find a Date column (e.g. 2026-11-27) + Sales/Revenue/Clicks columns in this CSV.'
        );
        return;
      }
      const incomingKeys = new Set(
        parsed.map(
          (r) => `${r.sheetId}::${r.dateKey}::${r.publisherName || '__AGG__'}`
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

  const toggleRegionSort = (key: RegionSortKey) => {
    if (sortKey === key) setSortDesc((d) => !d);
    else {
      setSortKey(key);
      setSortDesc(key !== 'region');
    }
  };

  // Column mapping diagnostic rows (for Advanced section — lets user verify US & CA column mapping directly!)
  const sheetColumnMappings = useMemo(() => {
    return sheets.map((s) => {
      const mappedTab =
        s.tabs.find(
          (t) =>
            t.detectedType === 'summary' &&
            t.columnMapping &&
            (t.columnMapping.revenue || t.columnMapping.transactions)
        ) ||
        s.tabs.find(
          (t) =>
            (t.detectedType === 'monthly_publishers' ||
              t.detectedType === 'master_publishers') &&
            t.columnMapping &&
            (t.columnMapping.revenue || t.columnMapping.transactions)
        ) ||
        s.tabs.find((t) => t.columnMapping);

      const m = mappedTab?.columnMapping;
      return {
        id: s.id,
        name: s.name,
        network: s.network,
        region: s.region,
        currency: s.currency,
        tabTitle: mappedTab?.title || '—',
        tabType: mappedTab?.detectedType || '—',
        sales: m?.revenue || 'Not mapped',
        orders: m?.transactions || 'Not mapped',
        clicks: m?.clicks || 'Not mapped',
        commission: m?.commission || 'Not mapped',
      };
    });
  }, [sheets]);

  // Helper to render KPI card change line cleanly
  const renderKpiNote = (opts: {
    pct: number | null;
    checkData?: boolean;
    showMissingPrev?: boolean;
    comparableCount: number;
    missingCount: number;
  }) => {
    if (isCurrentInProgress) {
      return (
        <div className="mt-2 text-[14px] font-semibold text-[#92400e] flex items-center gap-1">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>In progress</span>
        </div>
      );
    }
    if (opts.checkData) {
      return (
        <div className="mt-2 text-[14px] font-semibold text-[#92400e] flex items-center gap-1">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Data check karein</span>
        </div>
      );
    }
    if (opts.pct === null) {
      if (opts.missingCount > 0) {
        return (
          <div className="mt-2 text-[14px] font-medium text-[#4b5563]">
            No {prevYear} data
          </div>
        );
      }
      return (
        <div className="mt-2 text-[14px] font-medium text-[#4b5563]">—</div>
      );
    }
    const isUp = opts.pct >= 0;
    return (
      <div className="mt-2 space-y-0.5">
        <div
          className={`text-[14px] font-semibold tabular-nums ${
            isUp ? 'text-[#166534]' : 'text-[#b91c1c]'
          }`}
        >
          {isUp ? '▲' : '▼'} {Math.abs(opts.pct).toFixed(1)}%
          {opts.comparableCount > 0
            ? ` (same ${opts.comparableCount} ${
                opts.comparableCount === 1 ? 'region' : 'regions'
              })`
            : ''}
        </div>
        {opts.showMissingPrev && opts.missingCount > 0 && (
          <div className="text-[12px] text-[#4b5563]">
            {opts.missingCount}{' '}
            {opts.missingCount === 1 ? 'region' : 'regions'} ka {prevYear} data
            nahi
          </div>
        )}
      </div>
    );
  };

  const renderChangeCell = (reg: EventRegionMetric) => {
    if (reg.isCurrentInProgress && reg.dataSource !== 'no_data') {
      return (
        <span className="text-[#92400e] font-semibold whitespace-nowrap">
          In progress
        </span>
      );
    }
    if (reg.prevDataSource === 'no_data') {
      return (
        <span className="text-[#4b5563] whitespace-nowrap">
          No {prevYear} data
        </span>
      );
    }
    if (reg.dataSource === 'no_data') {
      return <span className="text-[#4b5563] whitespace-nowrap">No data</span>;
    }
    if (reg.yoyPct === null) {
      return <span className="text-[#4b5563] whitespace-nowrap">—</span>;
    }
    const up = reg.yoyPct >= 0;
    return (
      <span
        className={`font-semibold tabular-nums whitespace-nowrap ${
          up ? 'text-[#166534]' : 'text-[#b91c1c]'
        }`}
      >
        {up ? '▲' : '▼'} {Math.abs(reg.yoyPct).toFixed(1)}%
      </span>
    );
  };

  const uniqueSheetRegions = useMemo(
    () =>
      Array.from(
        new Set(sheets.map((s) => s.region).filter(Boolean))
      ).sort(),
    [sheets]
  );

  return (
    <div className="font-['Inter',-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] bg-[#f5f7fa] text-[#111827] -mx-4 sm:-mx-6 lg:-mx-8 -my-6 px-4 sm:px-6 lg:px-8 py-6 min-h-[calc(100vh-80px)]">
      <div className="max-w-[1100px] mx-auto flex flex-col gap-5">
        {/* 1. HEADER ROW */}
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-[30px] font-bold tracking-[-0.02em] leading-[1.1] text-[#111827] mr-auto">
            Events
          </h1>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <select
              aria-label="Select event"
              value={selectedEvent.id}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="h-[44px] px-3.5 bg-white border border-[#d9dee7] rounded-[10px] text-[15px] font-semibold text-[#111827] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/25 focus:border-[#1d4ed8] max-w-full sm:max-w-[230px]"
            >
              {allEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Select year or comparison"
              value={`${yearViewMode}:${selectedYear}`}
              onChange={(e) => {
                const [mode, yrStr] = e.target.value.split(':');
                const yr = Number(yrStr);
                if (mode === 'single' || mode === 'compare') {
                  setYearViewMode(mode);
                }
                if (Number.isInteger(yr)) {
                  setSelectedYear(yr);
                }
                setDateWarning(null);
              }}
              className="h-[44px] px-3.5 bg-white border border-[#d9dee7] rounded-[10px] text-[15px] font-semibold text-[#111827] tabular-nums cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]/25 focus:border-[#1d4ed8]"
            >
              <optgroup label="Compare (2 Years)">
                {yearOptions.map((y) => (
                  <option key={`compare:${y}`} value={`compare:${y}`}>
                    {y} vs {y - 1}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Single Year Only">
                {yearOptions.map((y) => (
                  <option key={`single:${y}`} value={`single:${y}`}>
                    {y} only
                  </option>
                ))}
              </optgroup>
            </select>

            <button
              type="button"
              onClick={() => setIsFiltersOpen((o) => !o)}
              aria-expanded={isFiltersOpen}
              className={`h-[44px] px-[18px] inline-flex items-center gap-2 rounded-[10px] border text-[15px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isFiltersOpen || localFilterCount > 0
                  ? 'bg-[#e8efff] border-[#1d4ed8]/30 text-[#1d4ed8]'
                  : 'bg-white border-[#d9dee7] text-[#111827] hover:bg-[#f9fafb]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span>
                Filters{localFilterCount > 0 ? ` (${localFilterCount})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportFullReport}
              disabled={sortedRegions.length === 0 && sheets.length === 0}
              className="h-[44px] px-[20px] inline-flex items-center gap-2 rounded-[10px] bg-[#111827] hover:bg-[#1f2937] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[15px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Export</span>
            </button>
          </div>
        </header>

        {/* Expandable Filters Panel (holds all other filters & search) */}
        {isFiltersOpen && (
          <div className="bg-white border border-[#d9dee7] rounded-[10px] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 text-[14px]">
              <label className="space-y-1.5">
                <span className="block font-medium text-[#4b5563]">
                  Data basis
                </span>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as EventScopeMode)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  <option value="month">Full calendar month</option>
                  <option value="exact">Exact date (month fallback)</option>
                  <option value="window">Event window</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block font-medium text-[#4b5563]">
                  Group rows by
                </span>
                <select
                  value={breakdown}
                  onChange={(e) =>
                    setBreakdown(e.target.value as EventBreakdownMode)
                  }
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  <option value="region">Region (combined)</option>
                  <option value="network_region">Network + Region</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block font-medium text-[#4b5563]">
                  Network
                </span>
                <select
                  value={effectiveNetwork}
                  onChange={(e) => setLocalNetworkFilter(e.target.value)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  <option value="all">All networks</option>
                  {networkOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block font-medium text-[#4b5563]">Region</span>
                <select
                  value={effectiveRegion}
                  onChange={(e) => setLocalRegionFilter(e.target.value)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  <option value="all">All regions</option>
                  {regionOptions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block font-medium text-[#4b5563]">Sheet</span>
                <select
                  value={effectiveSheet}
                  onChange={(e) => setLocalSheetFilter(e.target.value)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  <option value="all">All sheets ({sheetOptions.length})</option>
                  {sheetOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.network} · {s.region})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#e5e7eb]">
              <div className="relative flex-1 min-w-[220px] max-w-[360px]">
                <Search className="w-4 h-4 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search region, sheet, or publisher..."
                  className="w-full h-[40px] pl-9 pr-8 bg-white border border-[#d9dee7] rounded-[8px] text-[14px] text-[#111827] placeholder:text-[#6b7280] focus:outline-none focus:border-[#1d4ed8]"
                />
                {globalSearch && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6b7280] hover:text-[#111827] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[13px]">
                <button
                  type="button"
                  onClick={handleExportRegionsReport}
                  disabled={sortedRegions.length === 0}
                  className="text-[#1d4ed8] font-medium hover:underline cursor-pointer disabled:opacity-40"
                >
                  Regions .xlsx
                </button>
                <span className="text-[#d9dee7]">|</span>
                <button
                  type="button"
                  onClick={handleExportPublishersReport}
                  disabled={visiblePublishers.length === 0}
                  className="text-[#1d4ed8] font-medium hover:underline cursor-pointer disabled:opacity-40"
                >
                  Publishers .xlsx
                </button>
                <span className="text-[#d9dee7]">|</span>
                <button
                  type="button"
                  onClick={handleExportAllEventsReport}
                  disabled={sheets.length === 0}
                  className="text-[#1d4ed8] font-medium hover:underline cursor-pointer disabled:opacity-40"
                >
                  All Events .xlsx
                </button>
                {localFilterCount > 0 && (
                  <>
                    <span className="text-[#d9dee7]">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        setScope('month');
                        setBreakdown('region');
                        setLocalNetworkFilter('all');
                        setLocalRegionFilter('all');
                        setLocalSheetFilter('all');
                        setGlobalSearch('');
                      }}
                      className="text-[#4b5563] font-medium hover:text-[#111827] cursor-pointer"
                    >
                      Clear filters
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. DATA BASIS LABEL (+ optional quiet warnings) */}
        <div className="flex flex-wrap items-center justify-between gap-2 -mt-2">
          <p
            className={`text-[14px] ${
              isCurrentInProgress
                ? 'text-[#92400e] font-medium'
                : 'text-[#4b5563]'
            }`}
          >
            {dataBasisLabel}
          </p>

          {activeGlobalFilters && (
            <div className="text-[13px] text-[#4b5563] flex items-center gap-2">
              <span>Global filter active</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onClearGlobalFilters}
                className="font-semibold text-[#1d4ed8] hover:underline cursor-pointer"
              >
                Clear global filter
              </button>
            </div>
          )}
        </div>

        {(dateWarning || persistedDateWarning) && (
          <div
            role="alert"
            className="bg-[#fffbeb] border border-[#f59e0b]/40 rounded-[10px] px-4 py-3 text-[14px] text-[#92400e] flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{dateWarning || persistedDateWarning}</span>
          </div>
        )}

        {/* 3. FOUR KPI CARDS */}
        {(() => {
          const activeRegCount = comparison.regions.filter(
            (r) => r.dataSource !== 'no_data'
          ).length;
          const totalCr =
            comparison.totals.clicks > 0
              ? (comparison.totals.orders / comparison.totals.clicks) * 100
              : null;
          const totalEpc =
            comparison.totals.clicks > 0
              ? comparison.totals.usdRevenue / comparison.totals.clicks
              : null;
          const totalCommShare =
            comparison.totals.usdRevenue > 0
              ? (comparison.totals.usdCommission /
                  comparison.totals.usdRevenue) *
                100
              : null;
          const avgPerRegion =
            activeRegCount > 0
              ? comparison.totals.usdRevenue / activeRegCount
              : null;

          return (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-[#d9dee7] rounded-[10px] p-5">
                <div className="text-[14px] font-medium text-[#4b5563]">
                  Sales
                </div>
                <div className="text-[32px] font-bold tracking-[-0.02em] leading-[1.15] text-[#111827] tabular-nums mt-1.5">
                  {formatUsdWhole(comparison.totals.usdRevenue)}
                </div>
                {isSingleYear ? (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {selectedYear} · {activeRegCount}{' '}
                      {activeRegCount === 1 ? 'region' : 'regions'}
                    </div>
                    {isCurrentInProgress ? (
                      <div className="mt-2 text-[14px] font-semibold text-[#92400e] flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>In progress</span>
                      </div>
                    ) : avgPerRegion !== null ? (
                      <div className="mt-2 text-[13px] text-[#4b5563] tabular-nums">
                        Avg {formatUsdWhole(avgPerRegion)} / region
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {prevYear}: {formatUsdWhole(comparison.totals.prevUsdRevenue)}
                    </div>
                    {renderKpiNote({
                      pct: comparison.totals.likeForLikeSalesPct,
                      showMissingPrev: true,
                      comparableCount: comparison.totals.comparableRegionsCount,
                      missingCount: comparison.totals.missingPrevYearRegionsCount,
                    })}
                  </>
                )}
              </div>

              <div className="bg-white border border-[#d9dee7] rounded-[10px] p-5">
                <div className="text-[14px] font-medium text-[#4b5563]">
                  Orders
                </div>
                <div className="text-[32px] font-bold tracking-[-0.02em] leading-[1.15] text-[#111827] tabular-nums mt-1.5">
                  {formatInt(comparison.totals.orders)}
                </div>
                {isSingleYear ? (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {totalCr !== null
                        ? `Buy rate: ${totalCr.toFixed(2)}%`
                        : `${selectedYear} total`}
                    </div>
                    {comparison.totals.ordersCheckData && (
                      <div className="mt-2 text-[14px] font-semibold text-[#92400e] flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Data check karein</span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {prevYear}: {formatInt(comparison.totals.prevOrders)}
                    </div>
                    {renderKpiNote({
                      pct: comparison.totals.likeForLikeOrdersPct,
                      checkData: comparison.totals.ordersCheckData,
                      comparableCount: comparison.totals.comparableRegionsCount,
                      missingCount: comparison.totals.missingPrevYearRegionsCount,
                    })}
                  </>
                )}
              </div>

              <div className="bg-white border border-[#d9dee7] rounded-[10px] p-5">
                <div className="text-[14px] font-medium text-[#4b5563]">
                  Clicks
                </div>
                <div className="text-[32px] font-bold tracking-[-0.02em] leading-[1.15] text-[#111827] tabular-nums mt-1.5">
                  {formatInt(comparison.totals.clicks)}
                </div>
                {isSingleYear ? (
                  <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                    {totalEpc !== null
                      ? `EPC: ${formatUsdExact(totalEpc)}`
                      : `${selectedYear} total`}
                  </div>
                ) : (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {prevYear}: {formatInt(comparison.totals.prevClicks)}
                    </div>
                    {renderKpiNote({
                      pct: comparison.totals.likeForLikeClicksPct,
                      comparableCount: comparison.totals.comparableRegionsCount,
                      missingCount: comparison.totals.missingPrevYearRegionsCount,
                    })}
                  </>
                )}
              </div>

              <div className="bg-white border border-[#d9dee7] rounded-[10px] p-5">
                <div className="text-[14px] font-medium text-[#4b5563]">
                  Commission
                </div>
                <div className="text-[32px] font-bold tracking-[-0.02em] leading-[1.15] text-[#111827] tabular-nums mt-1.5">
                  {formatUsdWhole(comparison.totals.usdCommission)}
                </div>
                {isSingleYear ? (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {totalCommShare !== null
                        ? `${totalCommShare.toFixed(1)}% of sales`
                        : `${selectedYear} total`}
                    </div>
                    {comparison.totals.commissionCheckData && (
                      <div className="mt-2 text-[14px] font-semibold text-[#92400e] flex items-center gap-1">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Data check karein</span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="text-[14px] text-[#4b5563] tabular-nums mt-1.5">
                      {prevYear}:{' '}
                      {formatUsdWhole(comparison.totals.prevUsdCommission)}
                    </div>
                    {renderKpiNote({
                      pct: comparison.totals.likeForLikeCommissionPct,
                      checkData: comparison.totals.commissionCheckData,
                      comparableCount: comparison.totals.comparableRegionsCount,
                      missingCount: comparison.totals.missingPrevYearRegionsCount,
                    })}
                  </>
                )}
              </div>
            </section>
          );
        })()}

        {/* 4. SHORT SUMMARY BOX IN ROMAN URDU */}
        <section
          aria-label="Event summary in Roman Urdu"
          className="bg-[#e8efff] rounded-[10px] px-5 py-4 text-[17px] leading-[1.6] text-[#111827]"
        >
          {summaryParts}
        </section>

        {/* 5. FOUR WORKING TABS (only one visible at a time) */}
        <section className="bg-white border border-[#d9dee7] rounded-[10px] overflow-hidden">
          <div
            role="tablist"
            aria-label="Event views"
            className="flex items-center gap-6 px-5 border-b border-[#d9dee7] overflow-x-auto"
          >
            {(
              [
                { id: 'regions', label: 'Regions' },
                { id: 'publishers', label: 'Publishers' },
                { id: 'all_events', label: 'All Events' },
                { id: 'sheet_wise', label: 'Sheet-wise' },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-3.5 text-[15px] whitespace-nowrap shrink-0 cursor-pointer border-b-[3px] -mb-px transition-colors ${
                    isActive
                      ? 'border-[#1d4ed8] text-[#1d4ed8] font-semibold'
                      : 'border-transparent text-[#4b5563] hover:text-[#111827] font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: REGIONS */}
          {activeTab === 'regions' && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e7eb] text-[13px] font-semibold text-[#4b5563]">
                    <th className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() => toggleRegionSort('region')}
                        className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                      >
                        {breakdown === 'network_region'
                          ? 'Network · Region'
                          : 'Region'}
                      </button>
                    </th>
                    <th className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleRegionSort('usdRevenue')}
                        className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                      >
                        Sales {selectedYear}
                      </button>
                    </th>
                    {isSingleYear ? (
                      <>
                        <th className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('orders')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Orders
                          </button>
                        </th>
                        <th className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('clicks')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Clicks
                          </button>
                        </th>
                        <th className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('usdCommission')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Commission
                          </button>
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('prevUsdRevenue')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Sales {prevYear}
                          </button>
                        </th>
                        <th className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('yoyPct')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Change
                          </button>
                        </th>
                        <th className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => toggleRegionSort('orders')}
                            className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                          >
                            Orders
                          </button>
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e7eb] text-[15px]">
                  {sortedRegions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-12 px-5 text-center text-[15px] text-[#4b5563]"
                      >
                        No sheets connected or matching your filters. Link a
                        Google Sheet to see region numbers here.
                      </td>
                    </tr>
                  ) : (
                    sortedRegions.map((reg) => {
                      const isExpanded = expandedRegionKey === reg.region;
                      const crWarning =
                        (reg.clicks > 0 && reg.conversionRate > 100) ||
                        (reg.orders > 0 && reg.clicks === 0);
                      const commWarning =
                        (reg.usdRevenue > 0 &&
                          reg.usdCommission > reg.usdRevenue) ||
                        (reg.usdRevenue === 0 && reg.usdCommission > 0);
                      return (
                        <React.Fragment key={reg.region}>
                          <tr
                            onClick={() =>
                              setExpandedRegionKey((cur) =>
                                cur === reg.region ? null : reg.region
                              )
                            }
                            aria-expanded={isExpanded}
                            className="hover:bg-[#f9fafb] cursor-pointer transition-colors"
                          >
                            <td className="py-4 px-5 font-semibold text-[#111827]">
                              <div className="flex items-center gap-2">
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4 text-[#4b5563] shrink-0" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-[#6b7280] shrink-0" />
                                )}
                                <span>{reg.region}</span>
                              </div>
                            </td>
                            <td className="py-4 px-4 text-right font-semibold tabular-nums text-[#111827] whitespace-nowrap">
                              {reg.dataSource === 'no_data'
                                ? '—'
                                : formatUsdWhole(reg.usdRevenue)}
                            </td>
                            {isSingleYear ? (
                              <>
                                <td className="py-4 px-4 text-right tabular-nums whitespace-nowrap">
                                  <span className="text-[#111827]">
                                    {formatInt(reg.orders)}
                                  </span>
                                  {reg.checkData && (
                                    <span
                                      title={reg.checkDataReasons.join(' · ')}
                                      className="ml-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#92400e]"
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                      Check data
                                    </span>
                                  )}
                                </td>
                                <td className="py-4 px-4 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                                  {reg.dataSource === 'no_data'
                                    ? '—'
                                    : formatInt(reg.clicks)}
                                </td>
                                <td className="py-4 px-5 text-right tabular-nums text-[#111827] whitespace-nowrap">
                                  {reg.dataSource === 'no_data'
                                    ? '—'
                                    : formatUsdWhole(reg.usdCommission)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-4 px-4 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                                  {reg.prevDataSource === 'no_data'
                                    ? '—'
                                    : formatUsdWhole(reg.prevUsdRevenue)}
                                </td>
                                <td className="py-4 px-4 text-right whitespace-nowrap">
                                  {renderChangeCell(reg)}
                                </td>
                                <td className="py-4 px-5 text-right tabular-nums whitespace-nowrap">
                                  <span className="text-[#111827]">
                                    {formatInt(reg.orders)}
                                  </span>
                                  {reg.checkData && (
                                    <span
                                      title={reg.checkDataReasons.join(' · ')}
                                      className="ml-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#92400e]"
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                      Check data
                                    </span>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>

                          {isExpanded && (
                            <tr className="bg-[#f9fafb]">
                              <td colSpan={5} className="px-6 py-4">
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-[14px]">
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      Clicks
                                    </div>
                                    <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                      {formatInt(reg.clicks)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      Conversion Rate
                                    </div>
                                    <div
                                      className={`font-semibold tabular-nums mt-0.5 ${
                                        crWarning
                                          ? 'text-[#92400e]'
                                          : 'text-[#111827]'
                                      }`}
                                    >
                                      {reg.clicks > 0
                                        ? `${reg.conversionRate.toFixed(2)}%`
                                        : '—'}
                                      {crWarning && ' ⚠'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      AOV
                                    </div>
                                    <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                      {reg.orders > 0
                                        ? formatUsdExact(reg.aovUsd)
                                        : '—'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      EPC
                                    </div>
                                    <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                      {reg.clicks > 0
                                        ? formatUsdExact(reg.epcUsd)
                                        : '—'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      Commission
                                    </div>
                                    <div
                                      className={`font-semibold tabular-nums mt-0.5 ${
                                        commWarning
                                          ? 'text-[#92400e]'
                                          : 'text-[#111827]'
                                      }`}
                                    >
                                      {formatUsdExact(reg.usdCommission)}
                                      {commWarning && ' ⚠'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-[12px] text-[#4b5563]">
                                      ROAS
                                    </div>
                                    <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                      {reg.roas !== null
                                        ? `${reg.roas.toFixed(1)}x`
                                        : '—'}
                                    </div>
                                  </div>
                                </div>

                                <div className="mt-3 pt-3 border-t border-[#e5e7eb] flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#4b5563]">
                                  <span>{reg.sheetNames.join(' · ')}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    Event date: {formatFullDateLabel(reg.eventDate)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {reg.isCurrentInProgress
                                      ? 'In progress (incomplete month)'
                                      : reg.dataSource === 'month_fallback'
                                        ? 'Month total'
                                        : reg.dataSource === 'exact_date'
                                          ? 'Exact date'
                                          : reg.dataSource === 'event_window'
                                            ? 'Event window'
                                            : 'No data'}
                                  </span>
                                  {reg.currency !== '$' &&
                                    reg.localRevenue > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="tabular-nums">
                                          Local:{' '}
                                          {formatCurrency(
                                            reg.localRevenue,
                                            reg.currency
                                          )}
                                        </span>
                                      </>
                                    )}
                                  {reg.checkData && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[#92400e] font-semibold">
                                        Check data:{' '}
                                        {reg.checkDataReasons.join(', ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 2: PUBLISHERS */}
          {activeTab === 'publishers' && (
            <div>
              <div className="px-5 py-4 border-b border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
                  <div className="relative w-full sm:w-[260px]">
                    <Search className="w-4 h-4 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={pubSearch}
                      onChange={(e) => setPubSearch(e.target.value)}
                      placeholder="Search publisher..."
                      className="w-full h-[38px] pl-9 pr-3 bg-white border border-[#d9dee7] rounded-[8px] text-[14px] text-[#111827] placeholder:text-[#6b7280] focus:outline-none focus:border-[#1d4ed8]"
                    />
                  </div>

                  {!isSingleYear && (
                    <div
                      role="group"
                      aria-label="Filter publishers"
                      className="inline-flex items-center gap-1 p-1 bg-[#f5f7fa] rounded-[8px]"
                    >
                      {(
                        [
                          { id: 'all', label: `All (${pubCounts.all})` },
                          {
                            id: 'growing',
                            label: `Growing (${pubCounts.growing})`,
                          },
                          {
                            id: 'declining',
                            label: `Declining (${pubCounts.declining})`,
                          },
                          { id: 'new', label: `New (${pubCounts.new})` },
                        ] as const
                      ).map((opt) => {
                        const active = pubStatusFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPubStatusFilter(opt.id)}
                            className={`px-3 py-1.5 text-[13px] font-medium rounded-[6px] whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? 'bg-white text-[#111827] shadow-sm font-semibold'
                                : 'text-[#4b5563] hover:text-[#111827]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <span className="text-[13px] text-[#4b5563] whitespace-nowrap">
                  Showing {Math.min(publisherLimit, visiblePublishers.length)}{' '}
                  of {visiblePublishers.length}
                  {isSingleYear ? ` active in ${selectedYear}` : ''}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#e5e7eb] text-[13px] font-semibold text-[#4b5563]">
                      <th className="py-3.5 px-5">Publisher</th>
                      <th className="py-3.5 px-3">Region</th>
                      <th className="py-3.5 px-3 text-right whitespace-nowrap">
                        Sales {selectedYear}
                      </th>
                      {isSingleYear ? (
                        <>
                          <th className="py-3.5 px-3 text-right whitespace-nowrap">
                            Orders
                          </th>
                          <th className="py-3.5 px-3 text-right whitespace-nowrap">
                            Clicks
                          </th>
                        </>
                      ) : (
                        <>
                          <th className="py-3.5 px-3 text-right whitespace-nowrap">
                            Sales {prevYear}
                          </th>
                          <th className="py-3.5 px-3 text-right whitespace-nowrap">
                            Change
                          </th>
                        </>
                      )}
                      <th className="py-3.5 px-5 text-right whitespace-nowrap">
                        Email
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e7eb] text-[14px]">
                    {visiblePublishers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-12 px-5 text-center text-[15px] text-[#4b5563]"
                        >
                          No publishers found for this event and filter.
                        </td>
                      </tr>
                    ) : (
                      visiblePublishers.slice(0, publisherLimit).map((row) => {
                        const insight =
                          row.current?.insight ?? row.prev?.insight;
                        return (
                          <tr
                            key={row.uid}
                            className="hover:bg-[#f9fafb] transition-colors"
                          >
                            <td className="py-3.5 px-5 max-w-[260px]">
                              {insight ? (
                                <button
                                  type="button"
                                  onClick={() => onInspectPublisher(insight)}
                                  className="font-semibold text-[#111827] hover:text-[#1d4ed8] hover:underline truncate block max-w-full text-left cursor-pointer"
                                >
                                  {row.publisherName}
                                </button>
                              ) : (
                                <span className="font-semibold text-[#111827] truncate block max-w-full">
                                  {row.publisherName}
                                </span>
                              )}
                              <div className="text-[12px] text-[#4b5563] flex flex-wrap items-center gap-1.5 mt-0.5">
                                {row.publisherId && (
                                  <span className="tabular-nums">
                                    ID {row.publisherId}
                                  </span>
                                )}
                                {row.joinDate && (
                                  <>
                                    {row.publisherId && (
                                      <span aria-hidden="true">·</span>
                                    )}
                                    <span>
                                      Joined {formatJoinDate(row.joinDate)}
                                    </span>
                                  </>
                                )}
                                {row.checkDataReasons.length > 0 && (
                                  <span
                                    title={row.checkDataReasons.join(' · ')}
                                    className="text-[#92400e] font-semibold"
                                  >
                                    · ⚠ Check data
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-[#4b5563] whitespace-nowrap">
                              <div className="font-medium text-[#111827]">
                                {row.region}
                              </div>
                              <div className="text-[12px]">{row.network}</div>
                            </td>
                            <td
                              className="py-3.5 px-3 text-right font-semibold tabular-nums text-[#111827] whitespace-nowrap"
                              title={
                                row.current
                                  ? formatUsdExact(row.current.usdRevenue)
                                  : undefined
                              }
                            >
                              {row.current
                                ? formatUsdWhole(row.current.usdRevenue)
                                : '$0'}
                            </td>
                            {isSingleYear ? (
                              <>
                                <td className="py-3.5 px-3 text-right tabular-nums text-[#111827] whitespace-nowrap">
                                  {row.current
                                    ? formatInt(row.current.orders)
                                    : '0'}
                                </td>
                                <td className="py-3.5 px-3 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                                  {row.current
                                    ? formatInt(row.current.clicks)
                                    : '0'}
                                </td>
                              </>
                            ) : (
                              <>
                                <td
                                  className="py-3.5 px-3 text-right tabular-nums text-[#4b5563] whitespace-nowrap"
                                  title={
                                    row.prev
                                      ? formatUsdExact(row.prev.usdRevenue)
                                      : undefined
                                  }
                                >
                                  {row.prev
                                    ? formatUsdWhole(row.prev.usdRevenue)
                                    : '—'}
                                </td>
                                <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                  {isCurrentInProgress ? (
                                    <span className="text-[#92400e] font-medium">
                                      In progress
                                    </span>
                                  ) : row.status === 'new' ? (
                                    <span className="text-[#166534] font-semibold">
                                      New
                                    </span>
                                  ) : row.isDropped ? (
                                    <span className="text-[#b91c1c] font-semibold">
                                      ▼ 100%
                                    </span>
                                  ) : row.salesChangePct !== null ? (
                                    <span
                                      className={`font-semibold tabular-nums ${
                                        row.salesChangePct >= 0
                                          ? 'text-[#166534]'
                                          : 'text-[#b91c1c]'
                                      }`}
                                    >
                                      {row.salesChangePct >= 0 ? '▲' : '▼'}{' '}
                                      {Math.abs(row.salesChangePct).toFixed(1)}%
                                    </span>
                                  ) : (
                                    <span className="text-[#4b5563]">—</span>
                                  )}
                                </td>
                              </>
                            )}
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              {insight ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenOutreach(insight)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] border border-[#d9dee7] bg-white hover:bg-[#f5f7fa] text-[13px] font-semibold text-[#111827] cursor-pointer"
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                  Email
                                </button>
                              ) : (
                                <span className="text-[#6b7280]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {visiblePublishers.length > 10 && (
                <div className="px-5 py-3.5 border-t border-[#e5e7eb] text-center">
                  {visiblePublishers.length > publisherLimit ? (
                    <button
                      type="button"
                      onClick={() => setPublisherLimit((n) => n + 20)}
                      className="text-[14px] font-semibold text-[#1d4ed8] hover:underline cursor-pointer"
                    >
                      Show more ({visiblePublishers.length - publisherLimit}{' '}
                      remaining)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPublisherLimit(10)}
                      className="text-[14px] font-medium text-[#4b5563] hover:text-[#111827] cursor-pointer"
                    >
                      Show top 10 only
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ALL EVENTS */}
          {activeTab === 'all_events' && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e7eb] text-[13px] font-semibold text-[#4b5563]">
                    <th className="py-3.5 px-5">Event</th>
                    <th className="py-3.5 px-4 text-right whitespace-nowrap">
                      Sales {selectedYear}
                    </th>
                    {isSingleYear ? (
                      <>
                        <th className="py-3.5 px-4 text-left whitespace-nowrap">
                          Top Region
                        </th>
                        <th className="py-3.5 px-5 text-right whitespace-nowrap">
                          Orders
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="py-3.5 px-4 text-right whitespace-nowrap">
                          Sales {prevYear}
                        </th>
                        <th className="py-3.5 px-5 text-right whitespace-nowrap">
                          Change
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e7eb] text-[15px]">
                  {allEventsComparison.map((row) => {
                    const y1 = row.years[0];
                    const y2 = row.years[1];
                    const curTotal = y1?.totalUsd ?? 0;
                    const prevTotal = y2?.totalUsd ?? 0;

                    // Like-for-like change using only regions with data in both years and matching completeness
                    const comparableRegs = (y1?.regions || []).filter(
                      (r) => r.isComparable
                    );
                    const lflCur = comparableRegs.reduce(
                      (s, r) => s + r.usdRevenue,
                      0
                    );
                    const lflPrev = comparableRegs.reduce(
                      (s, r) => s + r.prevUsdRevenue,
                      0
                    );
                    const lflPct =
                      comparableRegs.length > 0 && lflPrev > 0
                        ? ((lflCur - lflPrev) / lflPrev) * 100
                        : null;
                    const isRowInProgress = (y1?.regions || []).some(
                      (r) => r.isCurrentInProgress && r.dataSource !== 'no_data'
                    );
                    const isSelectedRow = row.eventId === selectedEvent.id;
                    const evDate = resolveEventDateForRegion(
                      allEvents.find((e) => e.id === row.eventId) ||
                        selectedEvent,
                      selectedYear,
                      'US',
                      dateOverrides
                    );
                    const rowIsMonthUpcoming = isMonthInProgress(
                      evDate.slice(0, 7)
                    );
                    const topRegion = [...(y1?.regions || [])]
                      .filter((r) => r.usdRevenue > 0)
                      .sort((a, b) => b.usdRevenue - a.usdRevenue)[0];

                    return (
                      <tr
                        key={row.eventId}
                        onClick={() => {
                          setSelectedEventId(row.eventId);
                          setActiveTab('regions');
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelectedRow
                            ? 'bg-[#e8efff]/50 hover:bg-[#e8efff]'
                            : 'hover:bg-[#f9fafb]'
                        }`}
                      >
                        <td className="py-4 px-5">
                          <div className="font-semibold text-[#111827] flex items-center gap-2">
                            <span>{row.eventName}</span>
                            {isSelectedRow && (
                              <span className="text-[12px] font-medium text-[#1d4ed8]">
                                (open)
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#4b5563] mt-0.5">
                            {formatShortDayMonth(evDate)}
                            {isSingleYear ? (
                              (() => {
                                const activeRegs = (y1?.regions || []).filter(
                                  (r) => r.dataSource !== 'no_data'
                                ).length;
                                return activeRegs > 0
                                  ? ` · ${activeRegs} ${
                                      activeRegs === 1 ? 'region' : 'regions'
                                    }`
                                  : '';
                              })()
                            ) : (
                              <>
                                {topRegion ? ` · Top: ${topRegion.region}` : ''}
                                {comparableRegs.length > 0 && !isRowInProgress
                                  ? ` · Same ${comparableRegs.length} ${
                                      comparableRegs.length === 1
                                        ? 'region'
                                        : 'regions'
                                    }`
                                  : ''}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-4 text-right font-semibold tabular-nums text-[#111827] whitespace-nowrap">
                          {curTotal > 0 ? formatUsdWhole(curTotal) : '—'}
                        </td>
                        {isSingleYear ? (
                          <>
                            <td className="py-4 px-4 text-left text-[#4b5563] whitespace-nowrap">
                              {topRegion
                                ? `${topRegion.region} (${formatUsdWhole(topRegion.usdRevenue)})`
                                : '—'}
                            </td>
                            <td className="py-4 px-5 text-right tabular-nums whitespace-nowrap">
                              {isRowInProgress ||
                              (rowIsMonthUpcoming &&
                                curTotal > 0 &&
                                scope === 'month') ? (
                                <span className="text-[#92400e] font-semibold">
                                  In progress
                                </span>
                              ) : (
                                <span className="text-[#111827]">
                                  {formatInt(
                                    (y1?.regions || []).reduce(
                                      (s, r) => s + r.orders,
                                      0
                                    )
                                  )}
                                </span>
                              )}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-4 px-4 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                              {prevTotal > 0 ? formatUsdWhole(prevTotal) : '—'}
                            </td>
                            <td className="py-4 px-5 text-right whitespace-nowrap">
                              {isRowInProgress ||
                              (rowIsMonthUpcoming &&
                                curTotal > 0 &&
                                scope === 'month') ? (
                                <span className="text-[#92400e] font-semibold">
                                  In progress
                                </span>
                              ) : lflPct !== null ? (
                                <span
                                  className={`font-semibold tabular-nums ${
                                    lflPct >= 0
                                      ? 'text-[#166534]'
                                      : 'text-[#b91c1c]'
                                  }`}
                                >
                                  {lflPct >= 0 ? '▲' : '▼'}{' '}
                                  {Math.abs(lflPct).toFixed(1)}%
                                </span>
                              ) : curTotal > 0 ? (
                                <span className="text-[#4b5563]">
                                  No {prevYear} data
                                </span>
                              ) : (
                                <span className="text-[#6b7280]">—</span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 4: SHEET-WISE (compare individual sheets/networks, e.g. CJ US vs Impact US) */}
          {activeTab === 'sheet_wise' && (
            <div>
              <div className="px-5 py-4 border-b border-[#e5e7eb] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
                    <div className="relative w-full sm:w-[250px]">
                      <Search className="w-4 h-4 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={sheetWiseSearch}
                        onChange={(e) => setSheetWiseSearch(e.target.value)}
                        placeholder="Search sheet, network, region..."
                        className="w-full h-[38px] pl-9 pr-8 bg-white border border-[#d9dee7] rounded-[8px] text-[14px] text-[#111827] placeholder:text-[#6b7280] focus:outline-none focus:border-[#1d4ed8]"
                      />
                      {sheetWiseSearch && (
                        <button
                          type="button"
                          onClick={() => setSheetWiseSearch('')}
                          aria-label="Clear search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6b7280] hover:text-[#111827] cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label="Sheet-wise layout"
                      className="inline-flex items-center gap-1 p-1 bg-[#f5f7fa] rounded-[8px]"
                    >
                      {(
                        [
                          { id: 'by_region', label: 'By Region' },
                          { id: 'flat', label: 'All Sheets' },
                        ] as const
                      ).map((opt) => {
                        const active = sheetWiseLayout === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSheetWiseLayout(opt.id)}
                            className={`px-3 py-1.5 text-[13px] font-medium rounded-[6px] whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? 'bg-white text-[#111827] shadow-sm font-semibold'
                                : 'text-[#4b5563] hover:text-[#111827]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[13px] text-[#4b5563] whitespace-nowrap tabular-nums">
                      {visibleSheetWiseRows.length}{' '}
                      {visibleSheetWiseRows.length === 1 ? 'sheet' : 'sheets'}
                    </span>
                    <button
                      type="button"
                      onClick={handleExportSheetWiseCsv}
                      disabled={visibleSheetWiseRows.length === 0}
                      className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] border border-[#d9dee7] bg-white hover:bg-[#f5f7fa] disabled:opacity-40 text-[13px] font-semibold text-[#111827] cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                  </div>
                </div>

                {sheetWiseRegionChips.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSheetWiseRegion('all')}
                      className={`px-2.5 py-1 text-[12px] font-medium rounded-[6px] border cursor-pointer transition-colors whitespace-nowrap ${
                        effectiveSheetWiseRegion === 'all'
                          ? 'bg-[#e8efff] border-[#1d4ed8]/30 text-[#1d4ed8] font-semibold'
                          : 'bg-white border-[#d9dee7] text-[#4b5563] hover:text-[#111827]'
                      }`}
                    >
                      All Regions ({sheetWiseRows.length})
                    </button>
                    {sheetWiseRegionChips.map((chip) => {
                      const active = effectiveSheetWiseRegion === chip.region;
                      return (
                        <button
                          key={chip.region}
                          type="button"
                          onClick={() => setSheetWiseRegion(chip.region)}
                          className={`px-2.5 py-1 text-[12px] font-medium rounded-[6px] border cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                            active
                              ? 'bg-[#e8efff] border-[#1d4ed8]/30 text-[#1d4ed8] font-semibold'
                              : chip.count > 1
                                ? 'bg-white border-[#d9dee7] text-[#111827] font-semibold hover:bg-[#f5f7fa]'
                                : 'bg-white border-[#d9dee7] text-[#4b5563] hover:text-[#111827]'
                          }`}
                        >
                          {chip.region} ({chip.count})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#e5e7eb] text-[13px] font-semibold text-[#4b5563]">
                      <th className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() => toggleSheetSort('sheet')}
                          className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                        >
                          Sheet / Network
                        </button>
                      </th>
                      <th className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSheetSort('usdRevenue')}
                          className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                        >
                          Sales {selectedYear}
                        </button>
                      </th>
                      {isSingleYear ? (
                        <>
                          <th className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('orders')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Orders
                            </button>
                          </th>
                          <th className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('clicks')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Clicks
                            </button>
                          </th>
                          <th className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('usdCommission')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Commission
                            </button>
                          </th>
                        </>
                      ) : (
                        <>
                          <th className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('prevUsdRevenue')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Sales {prevYear}
                            </button>
                          </th>
                          <th className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('yoyPct')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Change
                            </button>
                          </th>
                          <th className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => toggleSheetSort('orders')}
                              className="hover:text-[#111827] cursor-pointer whitespace-nowrap"
                            >
                              Orders
                            </button>
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e7eb] text-[15px]">
                    {visibleSheetWiseRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-12 px-5 text-center text-[15px] text-[#4b5563]"
                        >
                          No connected sheets match your filters.
                        </td>
                      </tr>
                    ) : (
                      (() => {
                        const renderSheetRow = (
                          row: (typeof visibleSheetWiseRows)[number]
                        ) => {
                          const isExpanded = expandedSheetId === row.sheet.id;
                          const crWarning =
                            (row.clicks > 0 && row.conversionRate > 100) ||
                            (row.orders > 0 && row.clicks === 0);
                          const commWarning =
                            (row.usdRevenue > 0 &&
                              row.usdCommission > row.usdRevenue) ||
                            (row.usdRevenue === 0 && row.usdCommission > 0);
                          return (
                            <React.Fragment key={row.sheet.id}>
                              <tr
                                onClick={() =>
                                  setExpandedSheetId((cur) =>
                                    cur === row.sheet.id ? null : row.sheet.id
                                  )
                                }
                                aria-expanded={isExpanded}
                                className="hover:bg-[#f9fafb] cursor-pointer transition-colors"
                              >
                                <td className="py-3.5 px-5">
                                  <div className="flex items-start gap-2">
                                    {isExpanded ? (
                                      <ChevronDown className="w-4 h-4 text-[#4b5563] shrink-0 mt-1" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-[#6b7280] shrink-0 mt-1" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="font-semibold text-[#111827] flex flex-wrap items-center gap-2">
                                        <span>
                                          {row.sheet.network} {row.sheet.region}
                                        </span>
                                        {row.isTopInRegion && (
                                          <span className="text-[11px] font-semibold text-[#166534] bg-[#dcfce7] px-1.5 py-0.5 rounded">
                                            Top in {row.sheet.region}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[12px] text-[#4b5563] flex flex-wrap items-center gap-1.5 mt-0.5">
                                        <span className="truncate max-w-[260px]">
                                          {row.sheet.name}
                                        </span>
                                        {row.regionSheetCount > 1 &&
                                          row.regionSharePct !== null && (
                                            <>
                                              <span aria-hidden="true">·</span>
                                              <span className="font-medium text-[#111827] tabular-nums">
                                                {row.regionSharePct.toFixed(0)}%
                                                of {row.sheet.region}
                                              </span>
                                            </>
                                          )}
                                      </div>
                                      {row.regionSheetCount > 1 &&
                                        row.regionSharePct !== null && (
                                          <div className="mt-1.5 h-1.5 w-32 bg-[#e5e7eb] rounded-full overflow-hidden">
                                            <div
                                              className={`h-full rounded-full ${
                                                row.isTopInRegion
                                                  ? 'bg-[#166534]'
                                                  : 'bg-[#1d4ed8]'
                                              }`}
                                              style={{
                                                width: `${Math.max(
                                                  2,
                                                  Math.min(
                                                    100,
                                                    row.regionSharePct
                                                  )
                                                )}%`,
                                              }}
                                            />
                                          </div>
                                        )}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right font-semibold tabular-nums text-[#111827] whitespace-nowrap">
                                  {row.dataSource === 'no_data'
                                    ? '—'
                                    : formatUsdWhole(row.usdRevenue)}
                                </td>
                                {isSingleYear ? (
                                  <>
                                    <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                                      <span className="text-[#111827]">
                                        {formatInt(row.orders)}
                                      </span>
                                      {row.checkData && (
                                        <span
                                          title={row.checkDataReasons.join(' · ')}
                                          className="ml-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#92400e]"
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                          Check data
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                                      {row.dataSource === 'no_data'
                                        ? '—'
                                        : formatInt(row.clicks)}
                                    </td>
                                    <td className="py-3.5 px-5 text-right tabular-nums text-[#111827] whitespace-nowrap">
                                      {row.dataSource === 'no_data'
                                        ? '—'
                                        : formatUsdWhole(row.usdCommission)}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-3.5 px-4 text-right tabular-nums text-[#4b5563] whitespace-nowrap">
                                      {row.prevDataSource === 'no_data'
                                        ? '—'
                                        : formatUsdWhole(row.prevUsdRevenue)}
                                    </td>
                                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                      {row.metric ? (
                                        renderChangeCell(row.metric)
                                      ) : (
                                        <span className="text-[#4b5563]">
                                          No data
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-5 text-right tabular-nums whitespace-nowrap">
                                      <span className="text-[#111827]">
                                        {formatInt(row.orders)}
                                      </span>
                                      {row.checkData && (
                                        <span
                                          title={row.checkDataReasons.join(' · ')}
                                          className="ml-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#92400e]"
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                          Check data
                                        </span>
                                      )}
                                    </td>
                                  </>
                                )}
                              </tr>

                              {isExpanded && (
                                <tr className="bg-[#f9fafb]">
                                  <td colSpan={5} className="px-6 py-4">
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-[14px]">
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          Clicks
                                        </div>
                                        <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                          {formatInt(row.clicks)}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          Conversion Rate
                                        </div>
                                        <div
                                          className={`font-semibold tabular-nums mt-0.5 ${
                                            crWarning
                                              ? 'text-[#92400e]'
                                              : 'text-[#111827]'
                                          }`}
                                        >
                                          {row.clicks > 0
                                            ? `${row.conversionRate.toFixed(2)}%`
                                            : '—'}
                                          {crWarning && ' ⚠'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          AOV
                                        </div>
                                        <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                          {row.orders > 0
                                            ? formatUsdExact(row.aovUsd)
                                            : '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          EPC
                                        </div>
                                        <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                          {row.clicks > 0
                                            ? formatUsdExact(row.epcUsd)
                                            : '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          Commission
                                        </div>
                                        <div
                                          className={`font-semibold tabular-nums mt-0.5 ${
                                            commWarning
                                              ? 'text-[#92400e]'
                                              : 'text-[#111827]'
                                          }`}
                                        >
                                          {formatUsdExact(row.usdCommission)}
                                          {commWarning && ' ⚠'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[12px] text-[#4b5563]">
                                          ROAS
                                        </div>
                                        <div className="font-semibold text-[#111827] tabular-nums mt-0.5">
                                          {row.roas !== null
                                            ? `${row.roas.toFixed(1)}x`
                                            : '—'}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="mt-3 pt-3 border-t border-[#e5e7eb] flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#4b5563]">
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <span>{row.sheet.name}</span>
                                        {row.eventDate && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>
                                              Event date:{' '}
                                              {formatFullDateLabel(
                                                row.eventDate
                                              )}
                                            </span>
                                          </>
                                        )}
                                        <span aria-hidden="true">·</span>
                                        <span>
                                          {row.isCurrentInProgress
                                            ? 'In progress (incomplete month)'
                                            : row.dataSource ===
                                                'month_fallback'
                                              ? 'Month total'
                                              : row.dataSource === 'exact_date'
                                                ? 'Exact date'
                                                : row.dataSource ===
                                                    'event_window'
                                                  ? 'Event window'
                                                  : 'No data'}
                                        </span>
                                        {row.sheet.currency !== '$' &&
                                          row.localRevenue > 0 && (
                                            <>
                                              <span aria-hidden="true">·</span>
                                              <span className="tabular-nums">
                                                Local:{' '}
                                                {formatCurrency(
                                                  row.localRevenue,
                                                  row.sheet.currency
                                                )}
                                              </span>
                                            </>
                                          )}
                                        {row.checkData && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-[#92400e] font-semibold">
                                              Check data:{' '}
                                              {row.checkDataReasons.join(', ')}
                                            </span>
                                          </>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setLocalNetworkFilter('all');
                                          setLocalRegionFilter('all');
                                          setLocalSheetFilter(row.sheet.id);
                                          setActiveTab('publishers');
                                        }}
                                        className="font-semibold text-[#1d4ed8] hover:underline whitespace-nowrap cursor-pointer"
                                      >
                                        View publishers in this sheet →
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        };

                        if (sheetWiseLayout === 'flat') {
                          return visibleSheetWiseRows.map(renderSheetRow);
                        }

                        return groupedSheetWise.map((grp) => (
                          <React.Fragment key={`grp:${grp.region}`}>
                            <tr className="bg-[#f5f7fa]">
                              <td
                                colSpan={5}
                                className="py-2 px-5 text-[12px] font-semibold text-[#4b5563]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[#111827]">
                                    {grp.region}{' '}
                                    <span className="font-normal text-[#4b5563]">
                                      · {grp.sheetCount}{' '}
                                      {grp.sheetCount === 1
                                        ? 'sheet'
                                        : 'sheets'}
                                    </span>
                                  </span>
                                  <span className="tabular-nums text-[#111827]">
                                    Region total:{' '}
                                    {formatUsdWhole(grp.totalUsd)}
                                    {!isSingleYear && grp.prevTotalUsd > 0 && (
                                      <span className="font-normal text-[#4b5563]">
                                        {' '}
                                        ({prevYear}:{' '}
                                        {formatUsdWhole(grp.prevTotalUsd)})
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </td>
                            </tr>
                            {grp.items.map(renderSheetRow)}
                          </React.Fragment>
                        ));
                      })()
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* 6. COLLAPSED EVENT PLANNER BAR AT BOTTOM (Add Reminder, Add Custom Event, Upload Daily Data & Date Pickers inside Advanced) */}
        <section className="bg-white border border-[#d9dee7] rounded-[10px] overflow-hidden">
          <button
            type="button"
            onClick={() => setIsPlannerOpen((o) => !o)}
            aria-expanded={isPlannerOpen}
            className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#f9fafb] transition-colors ${
              isPlannerOpen ? 'border-b border-[#e5e7eb]' : ''
            }`}
          >
            <div className="text-[15px] text-[#111827] truncate">
              <span className="font-bold">Event Planner</span>
              {nextUpcomingEvent && (
                <span className="text-[#4b5563]">
                  : {nextUpcomingEvent.name},{' '}
                  {formatShortDayMonth(nextUpcomingEvent.date)}
                </span>
              )}
            </div>
            <ChevronDown
              className={`w-5 h-5 text-[#4b5563] shrink-0 transition-transform duration-150 ${
                isPlannerOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isPlannerOpen && (
            <div>
              {/* Reminders, Upcoming Calendar & Notes (embedded) */}
              <EventsPlannerPanel
                embedded
                events={allEvents}
                sheets={sheets}
                dateOverrides={dateOverrides}
                selectedEventId={selectedEvent.id}
                onSelectEvent={(eventId, year) => {
                  setSelectedEventId(eventId);
                  setSelectedYear(year);
                  setActiveTab('regions');
                }}
              />

              {/* Advanced collapsible section */}
              <div className="border-t border-[#e5e7eb]">
                <button
                  type="button"
                  onClick={() => setIsAdvancedOpen((o) => !o)}
                  aria-expanded={isAdvancedOpen}
                  className="w-full px-5 py-3.5 flex items-center justify-between text-left bg-[#f9fafb] hover:bg-[#f3f4f6] cursor-pointer transition-colors"
                >
                  <span className="text-[14px] font-semibold text-[#111827]">
                    Advanced (Custom Event, Upload Daily Data, Date Pickers &amp; Column Mapping)
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#4b5563] shrink-0 transition-transform duration-150 ${
                      isAdvancedOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isAdvancedOpen && (
                  <div className="p-5 space-y-5 border-t border-[#e5e7eb] text-[14px]">
                    {/* Actions row */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setIsAddEventOpen(true)}
                        className="h-[40px] px-4 inline-flex items-center gap-2 rounded-[8px] border border-[#d9dee7] bg-white hover:bg-[#f5f7fa] text-[#111827] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        Add Custom Event
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUploadStatus(null);
                          setUploadError(null);
                          if (!uploadSheetId && sheets[0]) {
                            setUploadSheetId(sheets[0].id);
                          }
                          setIsUploadOpen(true);
                        }}
                        className="h-[40px] px-4 inline-flex items-center gap-2 rounded-[8px] border border-[#d9dee7] bg-white hover:bg-[#f5f7fa] text-[#111827] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-4 h-4" />
                        Upload Daily Data
                      </button>

                      {dateOverrides[selectedEvent.id]?.[selectedYear] && (
                        <button
                          type="button"
                          onClick={resetEventDates}
                          className="h-[40px] px-4 inline-flex items-center gap-1.5 rounded-[8px] border border-[#d9dee7] bg-white hover:bg-[#f5f7fa] text-[#4b5563] font-medium cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Reset dates
                        </button>
                      )}

                      {selectedEvent.isCustom && (
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteCustomEvent(selectedEvent.id)
                          }
                          className="h-[40px] px-4 inline-flex items-center gap-1.5 rounded-[8px] border border-[#fca5a5] bg-[#fef2f2] hover:bg-[#fee2e2] text-[#b91c1c] font-medium cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete Event
                        </button>
                      )}
                    </div>

                    {/* Event date pickers */}
                    <div className="space-y-3 pt-3 border-t border-[#e5e7eb]">
                      <div className="font-semibold text-[#111827]">
                        Date pickers · {selectedEvent.name} ({selectedYear})
                      </div>
                      {!selectedEvent.hasRegionalDates ? (
                        <label className="inline-flex flex-wrap items-center gap-3">
                          <span className="text-[#4b5563]">
                            Shared date (all regions)
                          </span>
                          <input
                            type="date"
                            min={`${selectedYear}-01-01`}
                            max={`${selectedYear}-12-31`}
                            value={masterEventDate}
                            onChange={(e) =>
                              setOverrideDate('__ALL__', e.target.value)
                            }
                            className="h-[38px] px-3 bg-white border border-[#d9dee7] rounded-[8px] tabular-nums text-[#111827] cursor-pointer"
                          />
                        </label>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {uniqueSheetRegions.map((regCode) => {
                            const dt = resolveEventDateForRegion(
                              selectedEvent,
                              selectedYear,
                              regCode,
                              dateOverrides
                            );
                            return (
                              <label
                                key={regCode}
                                className="flex items-center justify-between gap-2 text-[13px]"
                              >
                                <span className="font-medium text-[#111827]">
                                  {regCode}
                                </span>
                                <input
                                  type="date"
                                  min={`${selectedYear}-01-01`}
                                  max={`${selectedYear}-12-31`}
                                  value={dt}
                                  onChange={(e) =>
                                    setOverrideDate(regCode, e.target.value)
                                  }
                                  className="h-[36px] px-2.5 bg-white border border-[#d9dee7] rounded-[8px] tabular-nums text-[#111827] cursor-pointer"
                                />
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Column mapping verification table */}
                    {sheetColumnMappings.length > 0 && (
                      <div className="space-y-2.5 pt-3 border-t border-[#e5e7eb]">
                        <div className="font-semibold text-[#111827]">
                          Column mapping used per sheet
                        </div>
                        <p className="text-[13px] text-[#4b5563]">
                          Check which Google Sheet column feeds Sales, Orders,
                          Clicks, and Commission. If US or CA looks wrong,
                          re-sync the sheet from Connected Sheets.
                        </p>
                        <div className="overflow-x-auto border border-[#e5e7eb] rounded-[8px]">
                          <table className="w-full min-w-[680px] text-left border-collapse text-[13px]">
                            <thead>
                              <tr className="bg-[#f9fafb] border-b border-[#e5e7eb] text-[#4b5563] font-semibold">
                                <th className="py-2.5 px-3">Sheet</th>
                                <th className="py-2.5 px-3">Tab read</th>
                                <th className="py-2.5 px-3">Sales</th>
                                <th className="py-2.5 px-3">Orders</th>
                                <th className="py-2.5 px-3">Clicks</th>
                                <th className="py-2.5 px-3">Commission</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#e5e7eb] bg-white">
                              {sheetColumnMappings.map((cm) => (
                                <tr key={cm.id}>
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold text-[#111827]">
                                      {cm.network} {cm.region}
                                    </div>
                                    <div className="text-[12px] text-[#4b5563] truncate max-w-[180px]">
                                      {cm.name}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-[#4b5563]">
                                    {cm.tabTitle}
                                  </td>
                                  <td className="py-2.5 px-3 text-[#111827]">
                                    {cm.sales}
                                  </td>
                                  <td className="py-2.5 px-3 text-[#111827]">
                                    {cm.orders}
                                  </td>
                                  <td className="py-2.5 px-3 text-[#111827]">
                                    {cm.clicks}
                                  </td>
                                  <td className="py-2.5 px-3 text-[#111827]">
                                    {cm.commission}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Add Custom Event Modal (preserved) */}
      {isAddEventOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateCustomEvent}
            className="bg-white border border-[#d9dee7] rounded-[10px] w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#e5e7eb] flex items-center justify-between">
              <h3 className="text-[16px] font-semibold text-[#111827]">
                Create Custom Event
              </h3>
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                className="p-1 text-[#4b5563] hover:text-[#111827] rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-[14px]">
              <label className="block space-y-1">
                <span className="font-medium text-[#111827] block">
                  Event Name
                </span>
                <input
                  type="text"
                  required
                  value={newEventName}
                  onChange={(e) => setNewEventName(e.target.value)}
                  placeholder="e.g. Brand Anniversary Sale, Winter Clearance"
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] focus:outline-none focus:border-[#1d4ed8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#111827] block">
                  Event Date
                </span>
                <input
                  type="date"
                  required
                  value={newEventDate}
                  onChange={(e) => setNewEventDate(e.target.value)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] tabular-nums"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#111827] block">
                  Window Days After Event
                </span>
                <input
                  type="number"
                  min={0}
                  max={14}
                  value={newEventWindowAfter}
                  onChange={(e) =>
                    setNewEventWindowAfter(Number(e.target.value))
                  }
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] tabular-nums"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-[#111827] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={newEventRegional}
                  onChange={(e) => setNewEventRegional(e.target.checked)}
                  className="rounded border-[#d9dee7] text-[#1d4ed8]"
                />
                Each region can have a different date
              </label>
            </div>
            <div className="px-5 py-3.5 bg-[#f9fafb] border-t border-[#e5e7eb] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                className="h-[38px] px-4 text-[14px] font-medium text-[#111827] bg-white border border-[#d9dee7] rounded-[8px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-[38px] px-4 text-[14px] font-semibold text-white bg-[#111827] hover:bg-[#1f2937] rounded-[8px] cursor-pointer"
              >
                Save Event
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Daily Event CSV Modal (preserved) */}
      {isUploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#d9dee7] rounded-[10px] w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-[#e5e7eb] flex items-center justify-between">
              <h3 className="text-[16px] font-semibold text-[#111827]">
                Upload Daily / Event Report CSV
              </h3>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="p-1 text-[#4b5563] hover:text-[#111827] rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-[14px]">
              <p className="text-[#4b5563] leading-relaxed">
                Upload a daily CSV from AWIN, Impact, or CJ with a{' '}
                <strong>Date</strong> column (e.g. 2026-11-27) plus{' '}
                <strong>Sales, Clicks, Orders, Commission</strong>.
              </p>

              <label className="block space-y-1">
                <span className="font-medium text-[#111827] block">
                  Assign to Sheet / Region
                </span>
                <select
                  value={uploadSheetId}
                  onChange={(e) => setUploadSheetId(e.target.value)}
                  className="w-full h-[40px] px-3 bg-white border border-[#d9dee7] rounded-[8px] text-[#111827] font-medium cursor-pointer"
                >
                  {sheets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.network} {s.region} · {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#111827] block">
                  Select CSV File
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleDailyCsvUpload(f);
                  }}
                  className="block w-full text-[13px] text-[#111827] file:mr-3 file:py-2 file:px-3.5 file:rounded-[8px] file:border file:border-[#d9dee7] file:text-[13px] file:font-semibold file:bg-[#f5f7fa] file:text-[#111827] hover:file:bg-[#e5e7eb] cursor-pointer"
                />
              </label>

              {uploadError && (
                <div className="p-3 bg-[#fef2f2] border border-[#fca5a5] rounded-[8px] text-[#b91c1c] text-[13px]">
                  {uploadError}
                </div>
              )}
              {uploadStatus && (
                <div className="p-3 bg-[#f0fdf4] border border-[#86efac] rounded-[8px] text-[#166534] font-medium text-[13px]">
                  {uploadStatus}
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-[#f9fafb] border-t border-[#e5e7eb] flex items-center justify-between">
              {manualDailyRows.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setManualDailyRows([]);
                    saveManualDailyRows([]);
                    setUploadStatus('Cleared uploaded daily rows.');
                  }}
                  className="text-[13px] text-[#b91c1c] font-medium hover:underline cursor-pointer"
                >
                  Clear Uploaded Data ({manualDailyRows.length})
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="h-[38px] px-4 text-[14px] font-semibold text-white bg-[#111827] hover:bg-[#1f2937] rounded-[8px] cursor-pointer"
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
