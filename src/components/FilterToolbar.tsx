import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { LinkedSheet } from '../types/affiliate';

export type RevenueTierFilter =
  | 'all'
  | 'zero'
  | 'micro'
  | 'mid'
  | 'top';

interface FilterToolbarProps {
  sheets: LinkedSheet[];
  selectedNetwork: string;
  onChangeNetwork: (val: string) => void;
  selectedRegion: string;
  onChangeRegion: (val: string) => void;
  selectedSheetId: string;
  onChangeSheetId: (val: string) => void;
  selectedYear: string;
  onChangeYear: (val: string) => void;
  availableYears: string[];
  selectedMonths: string[];
  onChangeMonths: (val: string[]) => void;
  availableMonths: Array<{ monthKey: string; monthLabel: string }>;
  selectedMediaType: string;
  onChangeMediaType: (val: string) => void;
  availableMediaTypes: string[];
  selectedTier: RevenueTierFilter;
  onChangeTier: (val: RevenueTierFilter) => void;
  searchQuery: string;
  onChangeSearch: (val: string) => void;
  onResetFilters: () => void;
  isSyncingAll: boolean;
  onSyncAll: () => void;
  onOpenAddSheet: () => void;
  onOpenExport?: () => void;
  hasGoogleToken: boolean;
}

export const FilterToolbar: React.FC<FilterToolbarProps> = ({
  sheets,
  selectedNetwork,
  onChangeNetwork,
  selectedRegion,
  onChangeRegion,
  selectedSheetId,
  onChangeSheetId,
  selectedYear,
  onChangeYear,
  availableYears,
  selectedMonths,
  onChangeMonths,
  availableMonths,
  selectedMediaType,
  onChangeMediaType,
  availableMediaTypes,
  selectedTier,
  onChangeTier,
  searchQuery,
  onChangeSearch,
  onResetFilters,
  isSyncingAll,
  onSyncAll,
  onOpenAddSheet,
  onOpenExport,
  hasGoogleToken,
}) => {
  const [monthPopoverOpen, setMonthPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!monthPopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setMonthPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [monthPopoverOpen]);

  const networks = Array.from(
    new Set(sheets.map((s) => s.network).filter(Boolean))
  ).sort();
  const networkFilteredSheets =
    selectedNetwork === 'all'
      ? sheets
      : sheets.filter((s) => s.network === selectedNetwork);
  const regions = Array.from(
    new Set(networkFilteredSheets.map((s) => s.region).filter(Boolean))
  ).sort();
  const trackerFilteredSheets =
    selectedRegion === 'all'
      ? networkFilteredSheets
      : networkFilteredSheets.filter((s) => s.region === selectedRegion);

  const googleSheetsCount = sheets.filter(
    (s) => s.sourceType === 'google_sheet'
  ).length;

  const hasActiveFilter =
    selectedNetwork !== 'all' ||
    selectedRegion !== 'all' ||
    selectedSheetId !== 'all' ||
    selectedYear !== 'all' ||
    selectedMonths.length > 0 ||
    selectedMediaType !== 'all' ||
    selectedTier !== 'all' ||
    searchQuery.trim() !== '';

  const monthButtonLabel = (() => {
    if (selectedMonths.length === 0) {
      return `All Months (${availableMonths.length})`;
    }
    if (selectedMonths.length === 1) {
      const m = availableMonths.find((x) => x.monthKey === selectedMonths[0]);
      return m ? m.monthLabel : selectedMonths[0];
    }
    if (selectedMonths.length === 2) {
      const labels = [...selectedMonths]
        .sort()
        .map((k) => {
          const lbl =
            availableMonths.find((x) => x.monthKey === k)?.monthLabel || k;
          return lbl.replace(/^(\w{3})\w+\s+(\d{4})$/, '$1 $2');
        });
      return labels.join(' + ');
    }
    return `${selectedMonths.length} Months Selected`;
  })();

  const toggleMonth = (mk: string) => {
    onChangeMonths(
      selectedMonths.includes(mk)
        ? selectedMonths.filter((x) => x !== mk)
        : [...selectedMonths, mk].sort()
    );
  };

  return (
    <div className="bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-col gap-2.5">
        {/* Primary filter row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by Network"
              value={selectedNetwork}
              onChange={(e) => onChangeNetwork(e.target.value)}
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Networks ({networks.length})</option>
              {networks.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Region"
              value={selectedRegion}
              onChange={(e) => onChangeRegion(e.target.value)}
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Regions ({regions.length})</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Tracker Sheet"
              value={selectedSheetId}
              onChange={(e) => onChangeSheetId(e.target.value)}
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 max-w-[210px] truncate focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">
                All Trackers ({trackerFilteredSheets.length})
              </option>
              {trackerFilteredSheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.network} {s.region})
                </option>
              ))}
            </select>

            {availableYears.length > 0 && (
              <select
                aria-label="Filter by Year"
                value={selectedYear}
                onChange={(e) => onChangeYear(e.target.value)}
                className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="all">
                  All Years ({availableYears.length})
                </option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}

            {availableMonths.length > 0 && (
              <div className="relative" ref={popoverRef}>
                <button
                  type="button"
                  onClick={() => setMonthPopoverOpen((o) => !o)}
                  className={`inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    selectedMonths.length > 0
                      ? 'bg-blue-50 border-blue-300 text-blue-800'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  <span>{monthButtonLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {monthPopoverOpen && (
                  <div className="absolute left-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-40 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMonths([]);
                          setMonthPopoverOpen(false);
                        }}
                        className={`px-2 py-1 rounded font-medium cursor-pointer ${
                          selectedMonths.length === 0
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        All Months
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMonths(
                            availableMonths.slice(-2).map((m) => m.monthKey)
                          );
                          setMonthPopoverOpen(false);
                        }}
                        className="px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium cursor-pointer"
                      >
                        Last 2 Months
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMonths(
                            availableMonths.slice(-3).map((m) => m.monthKey)
                          );
                          setMonthPopoverOpen(false);
                        }}
                        className="px-2 py-1 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-medium cursor-pointer"
                      >
                        Last 3 Months
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {availableMonths.map((m) => {
                        const checked = selectedMonths.includes(m.monthKey);
                        return (
                          <label
                            key={m.monthKey}
                            className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'bg-blue-50/70 text-blue-900 font-medium'
                                : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleMonth(m.monthKey)}
                                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                              {m.monthLabel}
                            </span>
                          </label>
                        );
                      })}
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">
                        Pick any 1, 2, or more months
                      </span>
                      <button
                        type="button"
                        onClick={() => setMonthPopoverOpen(false)}
                        className="px-2.5 py-1 bg-slate-900 text-white rounded font-medium cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {availableMediaTypes.length > 0 && (
              <select
                aria-label="Filter by Media Type"
                value={selectedMediaType}
                onChange={(e) => onChangeMediaType(e.target.value)}
                className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="all">
                  All Types ({availableMediaTypes.length})
                </option>
                {availableMediaTypes.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by Sales Size"
              value={selectedTier}
              onChange={(e) =>
                onChangeTier(e.target.value as RevenueTierFilter)
              }
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Sales Sizes</option>
              <option value="zero">No Sales (0)</option>
              <option value="micro">Small (1 – 500)</option>
              <option value="mid">Medium (500 – 2,000)</option>
              <option value="top">Top Earners (2,000+)</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onChangeSearch(e.target.value)}
                placeholder="Search name, ID, or email..."
                className="h-9 pl-8 pr-7 w-48 sm:w-56 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onChangeSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 h-9 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                title="Select custom filters, sheets, and months to download Excel (.xlsx) or CSV"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel / CSV
              </button>
            )}
            {googleSheetsCount > 0 && (
              <button
                type="button"
                onClick={onSyncAll}
                disabled={isSyncingAll}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`}
                />
                {isSyncingAll
                  ? 'Updating...'
                  : hasGoogleToken
                    ? 'Update Sheets'
                    : 'Connect & Update'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAddSheet}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Sheet / CSV
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
