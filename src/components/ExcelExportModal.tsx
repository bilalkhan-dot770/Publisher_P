import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { OutreachRecord, PublisherInsight } from '../types/affiliate';
import {
  ExcelSegmentOption,
  exportCustomPublishersCsv,
  exportDroppedPublishersExcel,
  matchesExcelSegment,
  resolveExportMeta,
} from '../utils/excelExport';
import { RevenueTierFilter } from './FilterToolbar';

interface ExcelExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  allPublishers: PublisherInsight[];
  availableMonths: Array<{ monthKey: string; monthLabel: string }>;
  activeMonthKeys: string[];
  activeNetwork?: string;
  activeRegion?: string;
  activeSheetId?: string;
  activeMediaType?: string;
  activeTier?: RevenueTierFilter;
  activeSearchQuery?: string;
  availableMediaTypes?: string[];
  defaultOnlyWithEmail?: boolean;
  defaultHideContacted?: boolean;
  outreachMap?: Record<string, OutreachRecord>;
  defaultSegment?: ExcelSegmentOption;
  customEmails?: Record<string, string>;
}

const SEGMENT_BUTTONS: ReadonlyArray<readonly [ExcelSegmentOption, string]> = [
  ['dropped', 'Dropped & Zero'],
  ['high_clicks', 'High Clicks · Zero / Low'],
  ['top', 'Top VIPs'],
  ['rising', 'Rising (Boost)'],
  ['consistent', 'Consistent (Long-Term)'],
  ['all', 'All Publishers'],
];

export const ExcelExportModal: React.FC<ExcelExportModalProps> = ({
  isOpen,
  onClose,
  allPublishers,
  availableMonths,
  activeMonthKeys,
  activeNetwork,
  activeRegion,
  activeSheetId,
  activeMediaType = 'all',
  activeTier = 'all',
  activeSearchQuery = '',
  availableMediaTypes,
  defaultOnlyWithEmail = false,
  defaultHideContacted = false,
  outreachMap = {},
  defaultSegment = 'all',
  customEmails = {},
}) => {
  const [selectedTabs, setSelectedTabs] = useState<string[]>([]);
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [segmentFilter, setSegmentFilter] =
    useState<ExcelSegmentOption>(defaultSegment);
  const [mediaTypeFilter, setMediaTypeFilter] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<RevenueTierFilter>('all');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [onlyWithEmail, setOnlyWithEmail] = useState<boolean>(false);
  const [hideContacted, setHideContacted] = useState<boolean>(false);
  const [restrictToSheetId, setRestrictToSheetId] = useState<string>('all');

  // All unique tabs across available publishers using exact resolveExportMeta logic
  const allTabMetas = useMemo(() => {
    const map = new Map<
      string,
      { label: string; currency: string; network: string; region: string }
    >();
    for (const p of allPublishers) {
      const meta = resolveExportMeta(p);
      const existing = map.get(meta.label);
      if (!existing) {
        map.set(meta.label, {
          label: meta.label,
          currency: meta.currency,
          network: p.network,
          region: p.region,
        });
      } else if (existing.currency === '$' && meta.currency !== '$') {
        existing.currency = meta.currency;
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  }, [allPublishers]);

  const mediaTypeOptions = useMemo(() => {
    if (availableMediaTypes && availableMediaTypes.length > 0) {
      return availableMediaTypes;
    }
    return Array.from(
      new Set(
        allPublishers
          .map((p) => (p.mediaType || '').trim())
          .filter(Boolean)
      )
    ).sort();
  }, [allPublishers, availableMediaTypes]);

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(availableMonths.map((m) => m.monthKey.slice(0, 4)))
    ).sort();
  }, [availableMonths]);

  // Sync defaults cleanly whenever modal opens so active page filters carry straight over
  useEffect(() => {
    if (!isOpen) return;

    const matchingTabSet = new Set<string>();
    const hasSheetScope = Boolean(activeSheetId && activeSheetId !== 'all');
    const hasNetScope = Boolean(activeNetwork && activeNetwork !== 'all');
    const hasRegScope = Boolean(activeRegion && activeRegion !== 'all');

    if (hasSheetScope || hasNetScope || hasRegScope) {
      for (const p of allPublishers) {
        if (hasSheetScope && p.sheetId !== activeSheetId) continue;
        if (hasNetScope && p.network !== activeNetwork) continue;
        if (hasRegScope && p.region !== activeRegion) continue;
        matchingTabSet.add(resolveExportMeta(p).label);
      }
    }

    setSelectedTabs(
      matchingTabSet.size > 0
        ? Array.from(matchingTabSet).sort()
        : allTabMetas.map((t) => t.label)
    );

    const validMonthSet = new Set(availableMonths.map((m) => m.monthKey));
    const filteredActiveMonths = activeMonthKeys.filter((k) =>
      validMonthSet.has(k)
    );
    setSelectedMonths(
      filteredActiveMonths.length > 0
        ? filteredActiveMonths
        : availableMonths.map((m) => m.monthKey)
    );

    setSegmentFilter(defaultSegment);
    setMediaTypeFilter(activeMediaType || 'all');
    setTierFilter(activeTier || 'all');
    setSearchFilter(activeSearchQuery || '');
    setOnlyWithEmail(defaultOnlyWithEmail);
    setHideContacted(defaultHideContacted);
    setRestrictToSheetId(hasSheetScope ? activeSheetId! : 'all');
  }, [
    isOpen,
    allPublishers,
    allTabMetas,
    availableMonths,
    activeMonthKeys,
    activeNetwork,
    activeRegion,
    activeSheetId,
    activeMediaType,
    activeTier,
    activeSearchQuery,
    defaultOnlyWithEmail,
    defaultHideContacted,
    defaultSegment,
  ]);

  const monthFilterSet = useMemo(
    () => (selectedMonths.length > 0 ? new Set(selectedMonths) : null),
    [selectedMonths]
  );

  // Publishers matching extra filters (Type, Sales Size, Search, Email, Contacted, Sheet)
  const extraFilteredPublishers = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return allPublishers.filter((p) => {
      if (restrictToSheetId !== 'all' && p.sheetId !== restrictToSheetId) {
        return false;
      }
      if (
        mediaTypeFilter !== 'all' &&
        (p.mediaType || '').trim() !== mediaTypeFilter
      ) {
        return false;
      }
      if (onlyWithEmail) {
        const em = (customEmails[p.uid] || p.email || '').trim();
        if (!em || !em.includes('@')) return false;
      }
      if (hideContacted && outreachMap[p.uid]) {
        return false;
      }
      if (q) {
        const em = (customEmails[p.uid] || p.email || '').toLowerCase();
        const hit =
          p.publisherName.toLowerCase().includes(q) ||
          (p.publisherId || '').toLowerCase().includes(q) ||
          em.includes(q) ||
          p.sheetName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (tierFilter !== 'all') {
        const rev = monthFilterSet
          ? p.history
              .filter((h) => monthFilterSet.has(h.monthKey))
              .reduce((sum, h) => sum + h.revenue, 0)
          : p.totalRevenue;
        if (tierFilter === 'zero' && rev > 0) return false;
        if (tierFilter === 'micro' && (rev <= 0 || rev > 500)) return false;
        if (tierFilter === 'mid' && (rev <= 500 || rev > 2000)) return false;
        if (tierFilter === 'top' && rev <= 2000) return false;
      }
      return true;
    });
  }, [
    allPublishers,
    restrictToSheetId,
    mediaTypeFilter,
    onlyWithEmail,
    hideContacted,
    searchFilter,
    tierFilter,
    monthFilterSet,
    customEmails,
    outreachMap,
  ]);

  const tabCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of extraFilteredPublishers) {
      if (!matchesExcelSegment(p.segment, segmentFilter, p.secondaryFlags)) {
        continue;
      }
      const label = resolveExportMeta(p).label;
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return counts;
  }, [extraFilteredPublishers, segmentFilter]);

  const segmentCounts = useMemo(() => {
    const tabSet = new Set(selectedTabs);
    const inTabs = extraFilteredPublishers.filter((p) =>
      tabSet.has(resolveExportMeta(p).label)
    );
    const result: Record<ExcelSegmentOption, number> = {
      dropped: 0,
      high_clicks: 0,
      top: 0,
      rising: 0,
      consistent: 0,
      all: inTabs.length,
    };
    for (const p of inTabs) {
      if (p.segment === 'dropped') result.dropped += 1;
      if (
        p.segment === 'high_clicks' ||
        p.secondaryFlags.includes('high_clicks')
      ) {
        result.high_clicks += 1;
      }
      if (p.segment === 'top') result.top += 1;
      if (p.segment === 'rising') result.rising += 1;
      if (p.segment === 'consistent' || p.secondaryFlags.includes('consistent')) {
        result.consistent += 1;
      }
    }
    return result;
  }, [extraFilteredPublishers, selectedTabs]);

  const previewCounts = useMemo(() => {
    const tabSet = new Set(selectedTabs);
    const matchingPubs = extraFilteredPublishers.filter((p) => {
      if (!matchesExcelSegment(p.segment, segmentFilter, p.secondaryFlags)) {
        return false;
      }
      return tabSet.has(resolveExportMeta(p).label);
    });
    return {
      tabs: selectedTabs.length,
      months: selectedMonths.length,
      publishers: matchingPubs.length,
    };
  }, [extraFilteredPublishers, selectedTabs, selectedMonths, segmentFilter]);

  if (!isOpen) return null;

  const hasExtraFilters =
    mediaTypeFilter !== 'all' ||
    tierFilter !== 'all' ||
    searchFilter.trim() !== '' ||
    onlyWithEmail ||
    hideContacted ||
    restrictToSheetId !== 'all';

  const resetExtraFilters = () => {
    setMediaTypeFilter('all');
    setTierFilter('all');
    setSearchFilter('');
    setOnlyWithEmail(false);
    setHideContacted(false);
    setRestrictToSheetId('all');
  };

  const toggleTab = (label: string) => {
    setSelectedTabs((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    );
  };

  const toggleMonth = (mk: string) => {
    setSelectedMonths((prev) =>
      prev.includes(mk) ? prev.filter((x) => x !== mk) : [...prev, mk].sort()
    );
  };

  const canDownload =
    previewCounts.tabs > 0 &&
    previewCounts.months > 0 &&
    previewCounts.publishers > 0;

  const handleDownloadExcel = () => {
    exportDroppedPublishersExcel(extraFilteredPublishers, {
      monthKeys: selectedMonths,
      networkRegionTabs: selectedTabs,
      segmentFilter,
      customEmails,
    });
    onClose();
  };

  const handleDownloadCsv = () => {
    exportCustomPublishersCsv(extraFilteredPublishers, {
      monthKeys: selectedMonths,
      networkRegionTabs: selectedTabs,
      segmentFilter,
      customEmails,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Custom Export — Filters, Sheets &amp; Months
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Apni marzi ke filters, sheets aur months select karke Excel
              (.xlsx) ya CSV download karein
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* 1. Segment Selector */}
          <div className="space-y-2">
            <div className="font-semibold text-slate-800">
              1. Which Publishers to Include
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SEGMENT_BUTTONS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSegmentFilter(key)}
                  className={`py-2 px-3 rounded-lg border font-medium text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    segmentFilter === key
                      ? 'bg-blue-50 border-blue-300 text-blue-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{label}</span>
                  <span className="font-mono tabular-nums text-[11px] opacity-75 shrink-0">
                    {segmentCounts[key]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Extra Filters (pre-loaded from top bar) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                2. Filters (Optional)
              </span>
              {hasExtraFilters && (
                <button
                  type="button"
                  onClick={resetExtraFilters}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Clear Filters
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Search name, ID, email..."
                  className="w-full h-9 pl-8 pr-7 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
                {searchFilter && (
                  <button
                    type="button"
                    onClick={() => setSearchFilter('')}
                    aria-label="Clear export search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label="Filter export by publisher type"
                value={mediaTypeFilter}
                onChange={(e) => setMediaTypeFilter(e.target.value)}
                className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 cursor-pointer"
              >
                <option value="all">
                  All Types ({mediaTypeOptions.length})
                </option>
                {mediaTypeOptions.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter export by sales size"
                value={tierFilter}
                onChange={(e) =>
                  setTierFilter(e.target.value as RevenueTierFilter)
                }
                className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 cursor-pointer"
              >
                <option value="all">All Sales Sizes</option>
                <option value="zero">No Sales (0)</option>
                <option value="micro">Small (1 – 500)</option>
                <option value="mid">Medium (500 – 2,000)</option>
                <option value="top">Top Earners (2,000+)</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-0.5">
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithEmail}
                  onChange={(e) => setOnlyWithEmail(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Has email only
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideContacted}
                  onChange={(e) => setHideContacted(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Hide already contacted
              </label>
              {restrictToSheetId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setRestrictToSheetId('all')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-medium cursor-pointer"
                >
                  Filtered to 1 selected sheet
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* 3. Network & Region Tabs Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                3. Select Sheets / Network Tabs ({selectedTabs.length} of{' '}
                {allTabMetas.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTabs(allTabMetas.map((t) => t.label))
                  }
                  className="text-blue-700 hover:underline font-medium cursor-pointer"
                >
                  Select All
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedTabs([])}
                  className="text-slate-600 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {allTabMetas.map((t) => {
                const checked = selectedTabs.includes(t.label);
                const count = tabCounts.get(t.label) || 0;
                return (
                  <label
                    key={t.label}
                    className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-slate-50 border-slate-300'
                        : 'bg-white border-slate-200 opacity-70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-slate-900 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTab(t.label)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                      />
                      <span className="truncate">
                        {t.label} ({t.currency})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 shrink-0 ml-2">
                      {count} pub
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 4. Months Selector */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                4. Select Months ({selectedMonths.length} of{' '}
                {availableMonths.length})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonths(availableMonths.map((m) => m.monthKey))
                  }
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  All ({availableMonths.length})
                </button>
                {availableYears.map((yr) => {
                  const yrKeys = availableMonths
                    .filter((m) => m.monthKey.startsWith(`${yr}-`))
                    .map((m) => m.monthKey);
                  const allYrSelected =
                    yrKeys.length > 0 &&
                    yrKeys.every((k) => selectedMonths.includes(k)) &&
                    selectedMonths.length === yrKeys.length;
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setSelectedMonths(yrKeys)}
                      className={`px-2 py-1 rounded font-medium cursor-pointer ${
                        allYrSelected
                          ? 'bg-blue-700 text-white'
                          : 'bg-blue-50 hover:bg-blue-100 text-blue-700'
                      }`}
                    >
                      {yr} ({yrKeys.length})
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonths(
                      availableMonths.slice(-2).map((m) => m.monthKey)
                    )
                  }
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  Last 2 Mo
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonths(
                      availableMonths.slice(-3).map((m) => m.monthKey)
                    )
                  }
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  Last 3 Mo
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMonths([])}
                  className="px-2 py-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {availableMonths.map((m) => {
                const checked = selectedMonths.includes(m.monthKey);
                return (
                  <label
                    key={m.monthKey}
                    className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMonth(m.monthKey)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="truncate">{m.monthLabel}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            {previewCounts.tabs} tab(s) · {previewCounts.months} month(s) ·{' '}
            {previewCounts.publishers} publisher(s)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={!canDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadExcel}
              disabled={!canDownload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Download Excel (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
