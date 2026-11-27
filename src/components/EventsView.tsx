import React, { useMemo, useState } from 'react';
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
import { parseCsvText, parseDailyTabRows } from '../services/sheetsApi';
import {
  BUILTIN_SPECIAL_EVENTS,
  buildEventRegionComparison,
  CustomEventStored,
  EventDateOverrides,
  EventRegionMetric,
  EventScopeMode,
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

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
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

  const [selectedEventId, setSelectedEventId] = useState<string>(() =>
    getNearestEventId(BUILTIN_SPECIAL_EVENTS, currentYear)
  );
  const [scope, setScope] = useState<EventScopeMode>('exact');
  const [pubRegionFilter, setPubRegionFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<RegionSortKey>('usdRevenue');
  const [sortDesc, setSortDesc] = useState<boolean>(true);

  // Add Custom Event modal state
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

  const filteredTopPublishers = useMemo(() => {
    if (pubRegionFilter === 'all') return comparison.topPublishers;
    return comparison.topPublishers.filter(
      (p) => p.region === pubRegionFilter
    );
  }, [comparison.topPublishers, pubRegionFilter]);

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
    const rows = sortedRegions.map((r) => [
      selectedEvent.name,
      String(selectedYear),
      scope,
      r.region,
      r.eventDate,
      r.dataSource,
      r.localRevenue.toFixed(2),
      r.currency,
      r.usdRevenue.toFixed(2),
      r.prevUsdRevenue.toFixed(2),
      r.yoyPct !== null ? `${r.yoyPct.toFixed(1)}%` : '',
      `${r.sharePct.toFixed(1)}%`,
      String(Math.round(r.clicks)),
      String(Math.round(r.orders)),
      `${r.conversionRate.toFixed(2)}%`,
      r.aovUsd.toFixed(2),
      r.epcUsd.toFixed(3),
      r.usdCommission.toFixed(2),
      r.roas !== null ? `${r.roas.toFixed(1)}x` : '',
    ]);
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
      {/* Event Filter & Calendar Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-slate-900">
                Special Events &amp; Peak Campaign Tracker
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
              {selectedEvent.description}. Compare all regions in USD, pick
              regional calendar dates, and monitor YoY growth as daily or
              monthly sheets are updated.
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
              Upload Daily Event CSV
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
              disabled={sortedRegions.length === 0}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Event Selection + Year + Scope + Master Calendar Date */}
        <div className="flex flex-wrap items-end gap-3 pt-1 border-t border-slate-100 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 block font-medium">
              Special Event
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
              onChange={(e) => setSelectedYear(Number(e.target.value))}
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
              Comparison Window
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
              Reset Calendar Dates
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

        {/* Quick Event Shortcuts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {allEvents.map((ev) => {
            const active = ev.id === selectedEvent.id;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  setSelectedEventId(ev.id);
                  setPubRegionFilter('all');
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {ev.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Event Sales (USD)
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatUsd(comparison.totals.usdRevenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {comparison.totals.yoyPct !== null ? (
              <span
                className={
                  comparison.totals.yoyPct >= 0
                    ? 'text-emerald-700 font-semibold'
                    : 'text-red-700 font-semibold'
                }
              >
                {comparison.totals.yoyPct >= 0 ? '+' : ''}
                {comparison.totals.yoyPct.toFixed(1)}% vs {selectedYear - 1} (
                {formatUsd(comparison.totals.prevUsdRevenue)})
              </span>
            ) : (
              <span>
                Add {selectedYear - 1} / {selectedYear} data for YoY growth
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Best Performing Region
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-blue-700 font-mono tabular-nums">
            {bestRegion && bestRegion.usdRevenue > 0
              ? `${bestRegion.region} · ${formatUsd(bestRegion.usdRevenue)}`
              : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {bestRegion && bestRegion.usdRevenue > 0
              ? `${bestRegion.sharePct.toFixed(1)}% share · ${formatInt(
                  bestRegion.orders
                )} orders`
              : 'Awaiting event sales data'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Orders, Clicks &amp; Conversion Rate
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatInt(comparison.totals.orders)}{' '}
            <span className="text-sm font-normal text-slate-500">ord</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {formatInt(comparison.totals.clicks)} clicks ·{' '}
            {comparison.totals.conversionRate.toFixed(2)}% CR
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Efficiency (AOV · EPC · ROAS)
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {comparison.totals.roas !== null
              ? `${comparison.totals.roas.toFixed(1)}x`
              : '—'}{' '}
            <span className="text-sm font-normal text-slate-500">ROAS</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            AOV {formatUsd(comparison.totals.aovUsd)} · EPC $
            {comparison.totals.epcUsd.toFixed(2)} · Comm{' '}
            {formatUsd(comparison.totals.usdCommission)}
          </div>
        </div>
      </div>

      {/* Data Mode Hint Banner */}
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
              Region-Wise Comparison — {selectedEvent.name} ({selectedYear})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All currencies converted to USD for fair region ranking. Adjust
              any region&apos;s calendar date directly in the Event Date column.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {comparison.totals.exactDataRegions} exact-date ·{' '}
            {comparison.totals.monthFallbackRegions} month-total regions
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 whitespace-nowrap">Region &amp; Sheets</th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    Event Date ({selectedYear})
                  </span>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Source</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('usdRevenue')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Sales (USD)
                    {renderSortIcon('usdRevenue')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('yoyPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    vs {selectedYear - 1} (YoY)
                    {renderSortIcon('yoyPct')}
                  </button>
                </th>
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
              {sortedRegions.length === 0 ? (
                <tr>
                  <td
                    colSpan={12}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No sheets connected yet. Link a Google Sheet or upload CSVs
                    to compare event performance across regions.
                  </td>
                </tr>
              ) : (
                sortedRegions.map((reg, idx) => (
                  <tr
                    key={reg.region}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-400 w-5">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900 text-[13px]">
                          {reg.region}
                        </span>
                      </div>
                      <div
                        className="text-[11px] text-slate-500 truncate pl-7"
                        title={reg.sheetNames.join(', ')}
                      >
                        {reg.sheetNames.join(' · ')}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <input
                        type="date"
                        aria-label={`Event date for ${reg.region}`}
                        value={reg.eventDate}
                        onChange={(e) =>
                          setOverrideDate(reg.region, e.target.value)
                        }
                        className="h-8 px-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-800 cursor-pointer focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                      />
                      {scope === 'window' && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {reg.windowStart} → {reg.windowEnd}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3">{dataSourceBadge(reg.dataSource)}</td>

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

                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                      {reg.yoyPct !== null ? (
                        <div>
                          <span
                            className={`font-semibold ${
                              reg.yoyPct >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {reg.yoyPct >= 0 ? '+' : ''}
                            {reg.yoyPct.toFixed(1)}%
                          </span>
                          <div className="text-[11px] text-slate-400">
                            {formatUsd(reg.prevUsdRevenue)}
                          </div>
                        </div>
                      ) : reg.prevUsdRevenue > 0 ? (
                        <div className="text-slate-500">
                          {selectedYear - 1}: {formatUsd(reg.prevUsdRevenue)}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top Event Publishers Across Regions */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Top Publishers — {selectedEvent.name} ({selectedYear})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Identify top converting partners for this event to send VIP
              vouchers, commission boosts, or thank-you outreach.
            </p>
          </div>
          <select
            aria-label="Filter top publishers by region"
            value={pubRegionFilter}
            onChange={(e) => setPubRegionFilter(e.target.value)}
            className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
          >
            <option value="all">
              All Regions ({comparison.topPublishers.length})
            </option>
            {comparison.regions.map((r) => (
              <option key={r.region} value={r.region}>
                {r.region}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Publisher</th>
                <th className="py-2.5 px-3">Region &amp; Network</th>
                <th className="py-2.5 px-3">Basis</th>
                <th className="py-2.5 px-3 text-right">Sales (USD)</th>
                <th className="py-2.5 px-3 text-right">Clicks</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th className="py-2.5 px-3 text-right">CR %</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredTopPublishers.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-8 text-center text-sm text-slate-500"
                  >
                    No publisher sales data loaded for {selectedEvent.name}{' '}
                    {selectedYear} yet. Once you sync daily or monthly data for
                    this event period, top publishers will rank here
                    automatically.
                  </td>
                </tr>
              ) : (
                filteredTopPublishers.slice(0, 50).map((pub) => (
                  <tr
                    key={pub.uid}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-2.5 px-4 max-w-[240px]">
                      {pub.insight ? (
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(pub.insight!)}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer text-[13px]"
                        >
                          {pub.publisherName}
                        </button>
                      ) : (
                        <span className="font-medium text-slate-900 truncate block max-w-full text-[13px]">
                          {pub.publisherName}
                        </span>
                      )}
                      {pub.publisherId && (
                        <div className="text-[11px] text-slate-500 font-mono">
                          ID {pub.publisherId}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                      {pub.network} {pub.region}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={
                          pub.source === 'daily'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500'
                        }
                      >
                        {pub.source === 'daily' ? 'Event Daily' : 'Event Month'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">
                        {formatUsd(pub.usdRevenue)}
                      </div>
                      {pub.currency !== '$' && (
                        <div className="text-[11px] text-slate-500">
                          {formatCurrency(pub.localRevenue, pub.currency)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatInt(pub.clicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(pub.orders)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {pub.conversionRate.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {pub.insight ? (
                        <button
                          type="button"
                          onClick={() => onOpenOutreach(pub.insight!)}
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
                ))
              )}
            </tbody>
          </table>
        </div>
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
                Add Custom Special Event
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
