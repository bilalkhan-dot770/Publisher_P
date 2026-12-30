import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Download,
  ExternalLink,
  Mail,
  Minus,
  MousePointerClick,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  LinkedSheet,
  OutreachRecord,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import { compareNullableNumber, compareNullableString } from '../utils/dateFormat';
import {
  buildSafeComposeUrl,
  buildThreeMonthOutreachTemplate,
  buildThreeMonthRows,
  getSavedOutlookMode,
  OutlookLaunchMode,
  saveOutlookMode,
  ThreeMonthPublisherRow,
  ThreeMonthStatus,
} from '../utils/threeMonthAnalysis';
import { OutlookBulkModal } from './OutlookBulkModal';

interface ThreeMonthPulseViewProps {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  customEmails: Record<string, string>;
  outreachMap: Record<string, OutreachRecord>;
  selectedSheetId: string;
  onChangeSheetId: (sheetId: string) => void;
  globalSearchQuery?: string;
  selectedMediaType?: string;
  selectedTier?: string;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (
    pub: PublisherInsight,
    threeMonthStatus: ThreeMonthStatus
  ) => void;
  onSaveEmail: (uid: string, email: string) => void;
  onSaveOutreachBatch: (records: Record<string, OutreachRecord>) => void;
}

type StatusFilter = 'all' | ThreeMonthStatus;
type SortField = 'total3M' | 'latest' | 'trendPct' | 'clicks3M' | 'name';

const STATUS_LABEL: Record<ThreeMonthStatus, string> = {
  growing: 'Growing',
  dropped: 'Dropped',
  clicks_only: 'Clicks Only (0 Sales)',
  zero: 'Zero Performance',
  steady: 'Steady Sales',
};

const InlineEmailInput: React.FC<{
  value: string;
  publisherName: string;
  onSave: (val: string) => void;
}> = ({ value, publisherName, onSave }) => {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = (next: string) => {
    const trimmed = next.trim();
    if (trimmed !== value) {
      onSave(trimmed);
    }
  };

  return (
    <input
      type="email"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      placeholder="Add email ID..."
      aria-label={`Email ID for ${publisherName}`}
      className={`w-48 h-8 px-2.5 text-xs rounded-lg border transition-colors focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600 ${
        draft.trim()
          ? 'bg-slate-50 border-slate-200 text-slate-900'
          : 'bg-white border-dashed border-slate-300 text-slate-700 placeholder:text-slate-400'
      }`}
    />
  );
};

export const ThreeMonthPulseView: React.FC<ThreeMonthPulseViewProps> = ({
  sheets,
  insights,
  customEmails,
  outreachMap,
  selectedSheetId,
  onChangeSheetId,
  globalSearchQuery = '',
  selectedMediaType = 'all',
  selectedTier = 'all',
  onInspectPublisher,
  onOpenOutreach,
  onSaveEmail,
  onSaveOutreachBatch,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [localSearch, setLocalSearch] = useState<string>('');
  const [onlyWithEmail, setOnlyWithEmail] = useState<boolean>(false);
  const [sortField, setSortField] = useState<SortField>('total3M');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [visibleCount, setVisibleCount] = useState<number>(100);

  const [selectedUids, setSelectedUids] = useState<Set<string>>(
    () => new Set()
  );
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [outlookMode, setOutlookMode] = useState<OutlookLaunchMode>(() =>
    getSavedOutlookMode()
  );

  const handleChangeOutlookMode = (mode: OutlookLaunchMode) => {
    setOutlookMode(mode);
    saveOutlookMode(mode);
  };

  // Build rows without customEmails dependency so typing in an inline email box never re-computes 3,850 rows
  const baseRows = useMemo(
    () => buildThreeMonthRows(sheets, insights),
    [sheets, insights]
  );

  const allRows = useMemo(
    () =>
      baseRows.map((r) => {
        const override = customEmails[r.uid];
        if (override === undefined) return r;
        return {
          ...r,
          email: override,
          insight: {
            ...r.insight,
            email: override,
          },
        };
      }),
    [baseRows, customEmails]
  );

  const sheetCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of allRows) {
      m.set(r.sheetId, (m.get(r.sheetId) || 0) + 1);
    }
    return m;
  }, [allRows]);

  const activeSheetId =
    selectedSheetId !== 'all' && sheets.some((s) => s.id === selectedSheetId)
      ? selectedSheetId
      : 'all';

  const sheetLabelById = useMemo(() => {
    const baseCounts = new Map<string, number>();
    for (const s of sheets) {
      const base = `${s.network} ${s.region}`.trim() || s.name;
      baseCounts.set(base, (baseCounts.get(base) || 0) + 1);
    }
    const labels = new Map<string, string>();
    for (const s of sheets) {
      const base = `${s.network} ${s.region}`.trim() || s.name;
      labels.set(
        s.id,
        (baseCounts.get(base) || 0) > 1 ? `${base} · ${s.name}` : base
      );
    }
    return labels;
  }, [sheets]);

  // Apply sheet + search + global filters + email filter before computing status tab counts
  const baseFiltered = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    const gq = globalSearchQuery.trim().toLowerCase();
    return allRows.filter((r) => {
      if (activeSheetId !== 'all' && r.sheetId !== activeSheetId) return false;
      if (onlyWithEmail && !(r.email && r.email.includes('@'))) return false;
      if (
        selectedMediaType !== 'all' &&
        (r.insight.mediaType || '') !== selectedMediaType
      ) {
        return false;
      }
      if (selectedTier !== 'all') {
        if (selectedTier === 'zero' && r.insight.latestRevenue > 0) return false;
        if (
          selectedTier === 'micro' &&
          (r.insight.latestRevenue <= 0 || r.insight.latestRevenue > 500)
        ) {
          return false;
        }
        if (
          selectedTier === 'mid' &&
          (r.insight.latestRevenue <= 500 || r.insight.latestRevenue > 2000)
        ) {
          return false;
        }
        if (selectedTier === 'top' && r.insight.latestRevenue <= 2000) {
          return false;
        }
      }
      const matchesQuery = (term: string) =>
        r.publisherName.toLowerCase().includes(term) ||
        (r.publisherId && r.publisherId.toLowerCase().includes(term)) ||
        (r.email && r.email.toLowerCase().includes(term)) ||
        r.sheetName.toLowerCase().includes(term) ||
        r.network.toLowerCase().includes(term) ||
        r.region.toLowerCase().includes(term);

      if (gq && !matchesQuery(gq)) return false;
      if (q && !matchesQuery(q)) return false;
      return true;
    });
  }, [
    allRows,
    activeSheetId,
    onlyWithEmail,
    localSearch,
    globalSearchQuery,
    selectedMediaType,
    selectedTier,
  ]);

  const counts = useMemo(() => {
    let growing = 0;
    let dropped = 0;
    let clicksOnly = 0;
    let zero = 0;
    let steady = 0;

    for (const r of baseFiltered) {
      if (r.status === 'growing') growing++;
      else if (r.status === 'dropped') dropped++;
      else if (r.status === 'clicks_only') clicksOnly++;
      else if (r.status === 'zero') zero++;
      else if (r.status === 'steady') steady++;
    }

    return {
      all: baseFiltered.length,
      growing,
      dropped,
      clicksOnly,
      zero,
      steady,
    };
  }, [baseFiltered]);

  const filteredAndSorted = useMemo(() => {
    const list =
      statusFilter === 'all'
        ? baseFiltered
        : baseFiltered.filter((r) => r.status === statusFilter);

    const dir: 'asc' | 'desc' = sortDesc ? 'desc' : 'asc';
    return [...list].sort((a, b) => {
      if (sortField === 'name') {
        return compareNullableString(a.publisherName, b.publisherName, dir);
      }
      let cmp = 0;
      if (sortField === 'total3M') {
        cmp = compareNullableNumber(a.total3MSales, b.total3MSales, dir);
      } else if (sortField === 'latest') {
        cmp = compareNullableNumber(a.latestMonthSales, b.latestMonthSales, dir);
      } else if (sortField === 'clicks3M') {
        cmp = compareNullableNumber(a.total3MClicks, b.total3MClicks, dir);
      } else if (sortField === 'trendPct') {
        cmp = compareNullableNumber(a.trendPct, b.trendPct, dir);
      }
      if (cmp !== 0) return cmp;
      return compareNullableString(a.publisherName, b.publisherName, 'asc');
    });
  }, [baseFiltered, statusFilter, sortField, sortDesc]);

  // When a single sheet is selected, show ALL of its publishers directly
  const visibleRows =
    activeSheetId !== 'all'
      ? filteredAndSorted
      : filteredAndSorted.slice(0, visibleCount);

  const rowByUid = useMemo(() => {
    const m = new Map<string, ThreeMonthPublisherRow>();
    for (const r of allRows) m.set(r.uid, r);
    return m;
  }, [allRows]);

  const selectedRows = useMemo(() => {
    const list: ThreeMonthPublisherRow[] = [];
    for (const uid of selectedUids) {
      const r = rowByUid.get(uid);
      if (r) list.push(r);
    }
    return list;
  }, [selectedUids, rowByUid]);

  const selectedWithEmailCount = selectedRows.filter(
    (r) => r.email && r.email.includes('@')
  ).length;
  const visibleSelectedCount = visibleRows.filter((r) =>
    selectedUids.has(r.uid)
  ).length;
  const visibleWithEmailRows = visibleRows.filter(
    (r) => r.email && r.email.includes('@')
  );

  const toggleRowSelection = (uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDesc(!sortDesc);
    } else {
      setSortField(field);
      setSortDesc(field !== 'name');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Publisher Name',
      'Publisher ID',
      'Sheet',
      'Network',
      'Region',
      'Month 1',
      'Month 1 Sales',
      'Month 2',
      'Month 2 Sales',
      'Month 3 (Latest)',
      'Month 3 Sales',
      'Last 3 Months Total Sales',
      'Last 3 Months Clicks',
      'Last 3 Months Orders',
      '3-Month Status (Grow / Drop)',
      '3-Month Change %',
      'Email',
    ];

    const rows = filteredAndSorted.map((r) => {
      const m1 = r.last3Months[0];
      const m2 = r.last3Months[1];
      const m3 = r.last3Months[2];
      return [
        r.publisherName,
        r.publisherId || '',
        r.sheetName,
        r.network,
        r.region,
        m1?.monthLabel || '',
        m1 ? m1.revenue.toFixed(2) : '',
        m2?.monthLabel || '',
        m2 ? m2.revenue.toFixed(2) : '',
        m3?.monthLabel || '',
        m3 ? m3.revenue.toFixed(2) : '',
        r.total3MSales.toFixed(2),
        String(Math.round(r.total3MClicks)),
        String(Math.round(r.total3MOrders)),
        STATUS_LABEL[r.status],
        r.trendPct !== null ? `${r.trendPct}%` : '',
        r.email || '',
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
    a.download = `3-month-publisher-pulse-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderTrendCell = (row: ThreeMonthPublisherRow) => {
    if (row.status === 'growing') {
      return (
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1 text-emerald-700 font-semibold whitespace-nowrap">
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            <span>Growing</span>
            {row.trendPct !== null && (
              <span className="font-mono tabular-nums">
                ({row.trendPct >= 0 ? '+' : ''}
                {row.trendPct}%)
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {row.statusReason}
          </div>
        </div>
      );
    }

    if (row.status === 'dropped') {
      return (
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1 text-red-700 font-semibold whitespace-nowrap">
            <TrendingDown className="w-3.5 h-3.5 shrink-0" />
            <span>Dropped</span>
            {row.trendPct !== null && (
              <span className="font-mono tabular-nums">({row.trendPct}%)</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {row.statusReason}
          </div>
        </div>
      );
    }

    if (row.status === 'clicks_only') {
      return (
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1 text-amber-700 font-semibold whitespace-nowrap">
            <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
            <span>Clicks Only · 0 Sales</span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {row.statusReason}
          </div>
        </div>
      );
    }

    if (row.status === 'steady') {
      return (
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1 text-blue-700 font-semibold whitespace-nowrap">
            <Minus className="w-3.5 h-3.5 shrink-0" />
            <span>Steady Sales</span>
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {row.statusReason}
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-0.5">
        <div className="inline-flex items-center gap-1 text-slate-500 font-medium whitespace-nowrap">
          <Minus className="w-3.5 h-3.5 shrink-0" />
          <span>Zero Performance</span>
        </div>
        <div className="text-[11px] text-slate-400">{row.statusReason}</div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top 4 Clickable Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setStatusFilter('all');
            setVisibleCount(100);
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'border-blue-600 ring-1 ring-blue-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            All Sheet Publishers
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {counts.all}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Last 3 months auto-loaded
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter('growing');
            setVisibleCount(100);
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'growing'
              ? 'border-emerald-600 ring-1 ring-emerald-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            3-Month Sales Growing
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {counts.growing}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Pitch voucher codes &amp; scaling boost
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter('dropped');
            setVisibleCount(100);
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'dropped'
              ? 'border-red-600 ring-1 ring-red-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            3-Month Sales Dropped
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-red-700 font-mono tabular-nums">
            {counts.dropped}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Send recovery &amp; link check email
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter(
              statusFilter === 'clicks_only' ? 'zero' : 'clicks_only'
            );
            setVisibleCount(100);
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'clicks_only' || statusFilter === 'zero'
              ? 'border-amber-600 ring-1 ring-amber-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            Clicks Only / Zero (3M)
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {counts.clicksOnly}{' '}
            <span className="text-sm font-normal text-slate-400">/</span>{' '}
            <span className="text-slate-700">{counts.zero}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {counts.clicksOnly} clicks-only · {counts.zero} zero activity
          </div>
        </button>
      </div>

      {/* Main Table Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Last 3 Months Partner Check &amp; Emails
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Quickly see who grew, dropped, or got clicks without sales over
                the last 3 months. Add email addresses right in the list and send
                ready-made emails in Outlook.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={localSearch}
                  onChange={(e) => {
                    setLocalSearch(e.target.value);
                    setVisibleCount(100);
                  }}
                  placeholder="Search name, ID, email..."
                  className="h-8 pl-8 pr-3 w-44 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {sheets.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeSheetId('all');
                    setVisibleCount(100);
                  }}
                  className={`h-8 px-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSheetId === 'all'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  All Sheets ({allRows.length})
                </button>
              )}

              <select
                aria-label="Filter by sheet"
                value={activeSheetId}
                onChange={(e) => {
                  onChangeSheetId(e.target.value);
                  setVisibleCount(100);
                }}
                className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 max-w-[210px] cursor-pointer font-medium"
              >
                <option value="all">
                  All Sheets ({sheets.length} · {allRows.length})
                </option>
                {sheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sheetLabelById.get(s.id) || s.name} ({sheetCounts.get(s.id) || 0})
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={onlyWithEmail}
                  onChange={(e) => {
                    setOnlyWithEmail(e.target.checked);
                    setVisibleCount(100);
                  }}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                Has email
              </label>

              {visibleWithEmailRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUids((prev) => {
                      const next = new Set(prev);
                      for (const r of visibleWithEmailRows) {
                        next.add(r.uid);
                      }
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  Select With Email ({visibleWithEmailRows.length})
                </button>
              )}

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredAndSorted.length === 0}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Segmented Status Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'growing', label: `Growing (${counts.growing})` },
                { id: 'dropped', label: `Dropped (${counts.dropped})` },
                {
                  id: 'clicks_only',
                  label: `Clicks Only (${counts.clicksOnly})`,
                },
                { id: 'zero', label: `Zero Performance (${counts.zero})` },
                ...(counts.steady > 0
                  ? [
                      {
                        id: 'steady' as const,
                        label: `Steady (${counts.steady})`,
                      },
                    ]
                  : []),
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.id);
                    setVisibleCount(100);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bulk Outlook Selection Bar */}
        {selectedRows.length > 0 && (
          <div className="px-5 py-2.5 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-blue-950">
              <span className="font-semibold font-mono tabular-nums">
                {selectedRows.length} publisher
                {selectedRows.length === 1 ? '' : 's'} selected
              </span>
              <span className="text-blue-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-blue-800">
                {selectedWithEmailCount} with valid Email ID
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedUids(new Set())}
                className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Clear Selection
              </button>
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                Open Bulk Outlook Drafts ({selectedRows.length})
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Publisher Name
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Publisher ID</th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('total3M')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Last 3 Months Sales
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('trendPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    3-Month Grow / Drop
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Email ID</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  Single Email
                </th>
                <th className="py-2.5 px-4 text-center whitespace-nowrap">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      aria-label="Select all visible publishers"
                      checked={
                        visibleRows.length > 0 &&
                        visibleSelectedCount === visibleRows.length
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedUids((prev) => {
                            const next = new Set(prev);
                            for (const r of visibleRows) next.add(r.uid);
                            return next;
                          });
                        } else {
                          setSelectedUids((prev) => {
                            const next = new Set(prev);
                            for (const r of visibleRows) next.delete(r.uid);
                            return next;
                          });
                        }
                      }}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                    />
                    <span>Bulk Select</span>
                  </label>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    No publishers match the current sheet or status filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const outreach = outreachMap[row.uid];
                  const checked = selectedUids.has(row.uid);
                  const hasEmail = Boolean(row.email && row.email.includes('@'));
                  const quickDraft = hasEmail
                    ? buildThreeMonthOutreachTemplate(row.insight, row.status, {
                        senderName: 'Bilal',
                        includePerformanceTable: true,
                      })
                    : null;
                  const quickComposeUrl =
                    hasEmail && quickDraft
                      ? buildSafeComposeUrl(
                          outlookMode,
                          row.email!,
                          quickDraft.subject,
                          quickDraft.body,
                          row.insight
                        ).url
                      : undefined;

                  return (
                    <tr
                      key={row.uid}
                      className={`transition-colors ${
                        checked
                          ? 'bg-blue-50/40 hover:bg-blue-50/70'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      {/* 1. Publisher Name + Sheet metadata */}
                      <td className="py-3 px-4 max-w-[230px]">
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(row.insight)}
                          title="Open full monthly report"
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer text-[13px]"
                        >
                          {row.publisherName}
                        </button>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {row.network} {row.region} · {row.sheetName}
                        </div>
                      </td>

                      {/* 2. Publisher ID */}
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.publisherId || '—'}
                      </td>

                      {/* 3. Last 3 Months Breakdown + 3M Total Sales */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono tabular-nums font-semibold text-slate-900 text-[13px]">
                            {formatCurrency(row.total3MSales, row.currency)}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                            ({formatInt(row.total3MClicks)} clk ·{' '}
                            {formatInt(row.total3MOrders)} ord)
                          </span>
                        </div>
                        {row.last3Months.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                            {row.last3Months.map((m, i) => (
                              <React.Fragment key={m.monthKey}>
                                {i > 0 && (
                                  <span
                                    className="text-slate-300"
                                    aria-hidden="true"
                                  >
                                    ·
                                  </span>
                                )}
                                <span>
                                  {m.shortLabel}:{' '}
                                  <strong className="font-medium text-slate-700">
                                    {formatCurrency(m.revenue, row.currency)}
                                  </strong>
                                </span>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* 4. 3-Month Grow / Drop Status */}
                      <td className="py-3 px-3">{renderTrendCell(row)}</td>

                      {/* 5. Editable Email ID Box */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <InlineEmailInput
                          value={row.email || ''}
                          publisherName={row.publisherName}
                          onSave={(val) => onSaveEmail(row.uid, val)}
                        />
                      </td>

                      {/* 6. Single Email (Drawer + Quick Outlook link) */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {outreach && (
                            <span
                              title={`Emailed ${
                                outreach.emailedDate ||
                                outreach.contactedAt.slice(0, 10)
                              }`}
                              className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium mr-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Emailed
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenOutreach(row.insight, row.status)
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Auto Email
                          </button>
                          {quickComposeUrl && (
                            <a
                              href={quickComposeUrl}
                              target={
                                outlookMode === 'mailto' ? undefined : '_blank'
                              }
                              rel={
                                outlookMode === 'mailto'
                                  ? undefined
                                  : 'noopener noreferrer'
                              }
                              title={
                                outlookMode === 'mailto'
                                  ? 'Open single draft in Desktop Mail App'
                                  : 'Open single draft in Outlook (Chrome)'
                              }
                              className="inline-flex items-center justify-center w-8 h-8 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors shrink-0"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </td>

                      {/* 7. Bulk Select Checkbox */}
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRowSelection(row.uid)}
                          aria-label={`Select ${row.publisherName} for bulk Outlook draft`}
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {activeSheetId === 'all' && filteredAndSorted.length > visibleCount && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              Showing {visibleRows.length} of {filteredAndSorted.length}{' '}
              publishers
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 100)}
                className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Show next 100
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filteredAndSorted.length)}
                className="px-3 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                Show all ({filteredAndSorted.length})
              </button>
            </div>
          </div>
        )}
      </div>

      <OutlookBulkModal
        isOpen={isBulkModalOpen}
        rows={selectedRows}
        outlookMode={outlookMode}
        onChangeOutlookMode={handleChangeOutlookMode}
        onSaveEmail={onSaveEmail}
        onSaveOutreachBatch={onSaveOutreachBatch}
        onClose={() => setIsBulkModalOpen(false)}
      />
    </div>
  );
};

