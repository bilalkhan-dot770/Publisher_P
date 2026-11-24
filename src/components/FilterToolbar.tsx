import React from 'react';
import { Plus, RefreshCw, RotateCcw, Search } from 'lucide-react';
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
  selectedMonth: string;
  onChangeMonth: (val: string) => void;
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
  selectedMonth,
  onChangeMonth,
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
  hasGoogleToken,
}) => {
  const networks = Array.from(
    new Set(sheets.map((s) => s.network).filter(Boolean))
  ).sort();
  const regions = Array.from(
    new Set(sheets.map((s) => s.region).filter(Boolean))
  ).sort();

  const googleSheetsCount = sheets.filter(
    (s) => s.sourceType === 'google_sheet'
  ).length;

  const hasActiveFilter =
    selectedNetwork !== 'all' ||
    selectedRegion !== 'all' ||
    selectedSheetId !== 'all' ||
    selectedMonth !== 'all' ||
    selectedMediaType !== 'all' ||
    selectedTier !== 'all' ||
    searchQuery.trim() !== '';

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
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 max-w-[240px] truncate focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Trackers ({sheets.length})</option>
              {sheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.network} {s.region})
                </option>
              ))}
            </select>

            {availableMonths.length > 0 && (
              <select
                aria-label="Filter by Month"
                value={selectedMonth}
                onChange={(e) => onChangeMonth(e.target.value)}
                className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="all">All Months</option>
                {availableMonths.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.monthLabel}
                  </option>
                ))}
              </select>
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
              aria-label="Filter by Revenue Tier"
              value={selectedTier}
              onChange={(e) =>
                onChangeTier(e.target.value as RevenueTierFilter)
              }
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
            >
              <option value="all">All Sales Tiers</option>
              <option value="zero">Zero Sales (0)</option>
              <option value="micro">Micro (1 – 500)</option>
              <option value="mid">Mid-Tier (500 – 2,000)</option>
              <option value="top">Top Performers (2,000+)</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onChangeSearch(e.target.value)}
                placeholder="Search publisher name, ID, email..."
                className="h-9 pl-8 pr-3 w-52 sm:w-60 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 h-9 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
                  ? 'Syncing...'
                  : hasGoogleToken
                    ? 'Sync Live Sheets'
                    : 'Connect & Sync'}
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
