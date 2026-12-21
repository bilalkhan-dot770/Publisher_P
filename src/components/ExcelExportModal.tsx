import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import { PublisherInsight } from '../types/affiliate';
import {
  ExcelSegmentOption,
  exportDroppedPublishersExcel,
  getExcelTabOptions,
  matchesExcelSegment,
} from '../utils/excelExport';

interface ExcelExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  allPublishers: PublisherInsight[];
  availableMonths: Array<{ monthKey: string; monthLabel: string }>;
  activeMonthKeys: string[];
  activeNetwork?: string;
  activeRegion?: string;
  defaultSegment?: ExcelSegmentOption;
  customEmails?: Record<string, string>;
}

export const ExcelExportModal: React.FC<ExcelExportModalProps> = ({
  isOpen,
  onClose,
  allPublishers,
  availableMonths,
  activeMonthKeys,
  activeNetwork,
  activeRegion,
  defaultSegment = 'dropped',
  customEmails,
}) => {
  const tabOptions = useMemo(
    () => getExcelTabOptions(allPublishers),
    [allPublishers]
  );

  const [selectedTabs, setSelectedTabs] = useState<string[]>([]);
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [segmentFilter, setSegmentFilter] =
    useState<ExcelSegmentOption>(defaultSegment);

  // Sync defaults cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    const matchingTabs = tabOptions
      .filter((t) => {
        if (activeNetwork && activeNetwork !== 'all') {
          if (!t.label.toLowerCase().startsWith(activeNetwork.toLowerCase())) {
            return false;
          }
        }
        if (activeRegion && activeRegion !== 'all') {
          if (!t.label.toLowerCase().includes(activeRegion.toLowerCase())) {
            return false;
          }
        }
        return true;
      })
      .map((t) => t.label);

    setSelectedTabs(
      matchingTabs.length > 0 ? matchingTabs : tabOptions.map((t) => t.label)
    );
    setSelectedMonths(
      activeMonthKeys.length > 0
        ? activeMonthKeys
        : availableMonths.map((m) => m.monthKey)
    );
    setSegmentFilter(defaultSegment);
  }, [
    isOpen,
    tabOptions,
    availableMonths,
    activeMonthKeys,
    activeNetwork,
    activeRegion,
    defaultSegment,
  ]);

  const previewCounts = useMemo(() => {
    const tabSet = new Set(selectedTabs);
    const matchingPubs = allPublishers.filter((p) => {
      if (!matchesExcelSegment(p.segment, segmentFilter, p.secondaryFlags)) {
        return false;
      }
      const label = `${p.network} ${p.region}`.trim() || p.sheetName;
      return tabSet.has(label);
    });
    return {
      tabs: selectedTabs.length,
      months: selectedMonths.length,
      publishers: matchingPubs.length,
    };
  }, [allPublishers, selectedTabs, selectedMonths, segmentFilter]);

  if (!isOpen) return null;

  const toggleTab = (label: string) => {
    setSelectedTabs((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    );
  };

  const toggleMonth = (mk: string) => {
    setSelectedMonths((prev) =>
      prev.includes(mk) ? prev.filter((x) => x !== mk) : [...prev, mk]
    );
  };

  const handleDownload = () => {
    exportDroppedPublishersExcel(allPublishers, {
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
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Custom Manager Excel (.xlsx) Export
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose which Network/Region tabs, exact months (e.g. 2 months),
              and publisher segment to download
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* Segment Selector */}
          <div className="space-y-2">
            <div className="font-semibold text-slate-800">
              1. Which Publishers to Include
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['dropped', 'Dropped & Zero'],
                  ['high_clicks', 'High Clicks · Zero / Low'],
                  ['top', 'Top VIPs'],
                  ['rising', 'Rising (Boost)'],
                  ['consistent', 'Consistent (Long-Term)'],
                  ['all', 'All Publishers'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSegmentFilter(key)}
                  className={`py-2 px-3 rounded-lg border font-medium text-left transition-colors cursor-pointer ${
                    segmentFilter === key
                      ? 'bg-blue-50 border-blue-300 text-blue-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {segmentFilter === 'high_clicks' && (
              <p className="text-[11px] text-slate-500">
                Includes publishers with high clicks and zero or low sales
                (sorted highest clicks first).
              </p>
            )}
          </div>

          {/* Network & Region Tabs Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                2. Select Network &amp; Region Tabs ({selectedTabs.length} of{' '}
                {tabOptions.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTabs(tabOptions.map((t) => t.label))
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tabOptions.map((t) => {
                const checked = selectedTabs.includes(t.label);
                const segCount =
                  segmentFilter === 'dropped'
                    ? t.droppedCount
                    : segmentFilter === 'high_clicks'
                      ? t.highClicksCount
                      : segmentFilter === 'top'
                        ? t.topCount
                        : segmentFilter === 'rising'
                          ? t.risingCount
                          : segmentFilter === 'consistent'
                            ? t.consistentCount
                            : t.totalCount;
                return (
                  <label
                    key={t.label}
                    className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-slate-50 border-slate-300'
                        : 'bg-white border-slate-200 opacity-70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTab(t.label)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      {t.label} ({t.currency})
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {segCount} pub
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Months Selector */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                3. Select Months ({selectedMonths.length} of{' '}
                {availableMonths.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonths(availableMonths.map((m) => m.monthKey))
                  }
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  All ({availableMonths.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonths(
                      availableMonths.slice(-2).map((m) => m.monthKey)
                    )
                  }
                  className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-medium cursor-pointer"
                >
                  Last 2 Months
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
                  Last 3 Months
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={
                previewCounts.tabs === 0 ||
                previewCounts.months === 0 ||
                previewCounts.publishers === 0
              }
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
