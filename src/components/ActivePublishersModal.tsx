import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ExternalLink,
  Mail,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  FxRatesConfig,
  LinkedSheet,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import {
  compareNullableNumber,
  compareNullableString,
} from '../utils/dateFormat';
import { DEFAULT_FX_RATES, getRateToUsd } from './UsdSummaryView';

type ViewFilterMode = 'active' | 'clicks_only' | 'all_listed';

type SortKey =
  | 'publisherName'
  | 'networkRegion'
  | 'revenueUsd'
  | 'prevRevenue'
  | 'momPct'
  | 'transactions'
  | 'clicks'
  | 'crPct'
  | 'commissionUsd'
  | 'mediaType';

interface ActivePublisherRow {
  rowKey: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherKey: string;
  publisherName: string;
  publisherId: string;
  email: string;
  country: string;
  mediaType: string;
  revenue: number;
  revenueUsd: number;
  commission: number;
  commissionUsd: number;
  prevRevenue: number | null;
  prevRevenueUsd: number | null;
  momPct: number | null;
  clicks: number;
  transactions: number;
  crPct: number | null;
  isActive: boolean;
  isNew: boolean;
  hasClicksNoSales: boolean;
  insight: PublisherInsight | null;
}

interface ActivePublishersModalProps {
  isOpen: boolean;
  onClose: () => void;
  monthKey: string;
  monthLabel: string;
  prevMonthKey?: string | null;
  prevMonthLabel?: string | null;
  summaryActiveCount: number;
  summaryListedCount: number;
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  fxRates?: FxRatesConfig;
  customEmails?: Record<string, string>;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildFallbackInsight(
  row: ActivePublisherRow,
  monthKey: string,
  monthLabel: string
): PublisherInsight {
  const cr = row.clicks > 0 ? (row.transactions / row.clicks) * 100 : 0;
  return {
    uid: `${row.sheetId}::${row.publisherKey}`,
    sheetId: row.sheetId,
    sheetName: row.sheetName,
    network: row.network,
    region: row.region,
    currency: row.currency,
    publisherKey: row.publisherKey,
    publisherName: row.publisherName,
    publisherId: row.publisherId || undefined,
    email: row.email || undefined,
    country: row.country || undefined,
    mediaType: row.mediaType || undefined,
    segment: row.isActive ? 'stable' : row.hasClicksNoSales ? 'high_clicks' : 'stable',
    secondaryFlags: [],
    reasonSummary: row.isActive
      ? `Active in ${monthLabel} with ${formatCurrency(row.revenue, row.currency)} in sales`
      : `Listed in ${monthLabel} with ${formatInt(row.clicks)} clicks and 0 sales`,
    recommendedAction: row.isActive
      ? 'Check in to maintain momentum'
      : 'Check links and promo codes',
    history: [
      {
        monthKey,
        monthLabel,
        revenue: row.revenue,
        commission: row.commission,
        clicks: row.clicks,
        transactions: row.transactions,
        conversionRate: cr,
        isNew: row.isNew,
      },
    ],
    latestMonthKey: monthKey,
    latestMonthLabel: monthLabel,
    latestRevenue: row.revenue,
    prevRevenue: row.prevRevenue ?? 0,
    peakRevenue: row.revenue,
    peakMonthLabel: monthLabel,
    avgPriorRevenue: row.prevRevenue ?? 0,
    totalRevenue: row.revenue,
    totalCommission: row.commission,
    latestClicks: row.clicks,
    totalClicks: row.clicks,
    latestTransactions: row.transactions,
    totalTransactions: row.transactions,
    conversionRate: cr,
    momChangePct: row.momPct,
    dropFromPeakPct: null,
    consecutiveZeroMonths: row.isActive ? 0 : 1,
    consecutiveGrowthMonths: row.momPct !== null && row.momPct > 0 ? 1 : 0,
  };
}

export const ActivePublishersModal: React.FC<ActivePublishersModalProps> = ({
  isOpen,
  onClose,
  monthKey,
  monthLabel,
  prevMonthKey,
  prevMonthLabel,
  summaryActiveCount,
  summaryListedCount,
  sheets,
  insights,
  fxRates = DEFAULT_FX_RATES,
  customEmails = {},
  onInspectPublisher,
  onOpenOutreach,
}) => {
  const [viewMode, setViewMode] = useState<ViewFilterMode>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSheetFilter, setSelectedSheetFilter] = useState('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('revenueUsd');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Lock background scroll and allow Escape key to dismiss
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  // Reset filters whenever modal opens for a different month
  useEffect(() => {
    if (!isOpen) return;
    setViewMode('active');
    setSearchQuery('');
    setSelectedSheetFilter('all');
    setSelectedTypeFilter('all');
    setSortKey('revenueUsd');
    setSortDir('desc');
  }, [isOpen, monthKey]);

  // Build deduplicated rows for the target month from sheets + link insights
  const allMonthRows = useMemo<ActivePublisherRow[]>(() => {
    if (!isOpen || !monthKey) return [];

    // Lookup insights by sheet+key and sheet+id
    const insightByKey = new Map<string, PublisherInsight>();
    const insightById = new Map<string, PublisherInsight>();
    for (const p of insights) {
      insightByKey.set(`${p.sheetId}::${p.publisherKey}`, p);
      if (p.publisherId) {
        insightById.set(
          `${p.sheetId}::id::${p.publisherId.trim().toLowerCase()}`,
          p
        );
      }
    }

    // Lookup previous-month revenue directly from sheets.publisherRows
    const prevRevBySheetPub = new Map<string, number>();
    if (prevMonthKey) {
      for (const sheet of sheets) {
        for (const r of sheet.publisherRows) {
          if (r.monthKey !== prevMonthKey) continue;
          const k = `${sheet.id}::${r.publisherKey}`;
          prevRevBySheetPub.set(k, (prevRevBySheetPub.get(k) ?? 0) + r.revenue);
        }
      }
    }

    const dedup = new Map<string, ActivePublisherRow>();

    for (const sheet of sheets) {
      const rate = getRateToUsd(sheet.currency, fxRates);
      for (const r of sheet.publisherRows) {
        if (r.monthKey !== monthKey) continue;

        const rowKey = `${sheet.id}::${r.publisherKey}`;
        const existing = dedup.get(rowKey);

        const matchedInsight =
          insightByKey.get(rowKey) ||
          (r.publisherId
            ? insightById.get(
                `${sheet.id}::id::${r.publisherId.trim().toLowerCase()}`
              )
            : undefined) ||
          null;

        if (!existing) {
          const prevFromSheet = prevMonthKey
            ? prevRevBySheetPub.get(rowKey)
            : undefined;
          const prevFromInsight =
            prevMonthKey && matchedInsight
              ? matchedInsight.history.find((h) => h.monthKey === prevMonthKey)
                  ?.revenue
              : undefined;
          const prevRevenue =
            prevFromSheet !== undefined
              ? prevFromSheet
              : prevFromInsight !== undefined
                ? prevFromInsight
                : null;

          const email =
            (matchedInsight ? customEmails[matchedInsight.uid] : undefined) ||
            matchedInsight?.email ||
            r.email ||
            '';

          const revenue = r.revenue;
          const commission = r.commission;
          const clicks = r.clicks;
          const transactions = r.transactions;
          const isActive = revenue > 0 || transactions > 0;
          const momPct =
            prevRevenue !== null && prevRevenue > 0
              ? ((revenue - prevRevenue) / prevRevenue) * 100
              : null;

          dedup.set(rowKey, {
            rowKey,
            sheetId: sheet.id,
            sheetName: sheet.name,
            network: sheet.network,
            region: sheet.region,
            currency: sheet.currency,
            publisherKey: r.publisherKey,
            publisherName: matchedInsight?.publisherName || r.publisherName,
            publisherId: (r.publisherId || matchedInsight?.publisherId || '').trim(),
            email: email.trim(),
            country: (r.country || matchedInsight?.country || '').trim(),
            mediaType: (r.mediaType || matchedInsight?.mediaType || '').trim(),
            revenue,
            revenueUsd: revenue * rate,
            commission,
            commissionUsd: commission * rate,
            prevRevenue,
            prevRevenueUsd: prevRevenue !== null ? prevRevenue * rate : null,
            momPct,
            clicks,
            transactions,
            crPct: clicks > 0 ? (transactions / clicks) * 100 : null,
            isActive,
            isNew: Boolean(r.isNew),
            hasClicksNoSales: !isActive && clicks > 0,
            insight: matchedInsight,
          });
        } else {
          existing.revenue += r.revenue;
          existing.revenueUsd = existing.revenue * rate;
          existing.commission += r.commission;
          existing.commissionUsd = existing.commission * rate;
          existing.clicks += r.clicks;
          existing.transactions += r.transactions;
          existing.isActive = existing.revenue > 0 || existing.transactions > 0;
          existing.hasClicksNoSales = !existing.isActive && existing.clicks > 0;
          existing.crPct =
            existing.clicks > 0
              ? (existing.transactions / existing.clicks) * 100
              : null;
          existing.momPct =
            existing.prevRevenue !== null && existing.prevRevenue > 0
              ? ((existing.revenue - existing.prevRevenue) / existing.prevRevenue) *
                100
              : null;
          if (!existing.publisherId && r.publisherId) {
            existing.publisherId = r.publisherId.trim();
          }
          if (!existing.email && r.email) {
            existing.email = r.email.trim();
          }
          if (!existing.mediaType && r.mediaType) {
            existing.mediaType = r.mediaType.trim();
          }
          if (!existing.country && r.country) {
            existing.country = r.country.trim();
          }
          if (r.isNew) existing.isNew = true;
        }
      }
    }

    return Array.from(dedup.values());
  }, [isOpen, monthKey, prevMonthKey, sheets, insights, fxRates, customEmails]);

  const counts = useMemo(() => {
    let active = 0;
    let clicksOnly = 0;
    for (const r of allMonthRows) {
      if (r.isActive) active += 1;
      else if (r.hasClicksNoSales) clicksOnly += 1;
    }
    return {
      active,
      clicksOnly,
      allListed: allMonthRows.length,
    };
  }, [allMonthRows]);

  const sheetOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const r of allMonthRows) {
      if (!map.has(r.sheetId)) {
        map.set(r.sheetId, {
          id: r.sheetId,
          label: `${r.network} ${r.region}`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  }, [allMonthRows]);

  const typeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of allMonthRows) {
      if (r.mediaType) set.add(r.mediaType);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allMonthRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allMonthRows.filter((r) => {
      if (viewMode === 'active' && !r.isActive) return false;
      if (viewMode === 'clicks_only' && !r.hasClicksNoSales) return false;
      if (selectedSheetFilter !== 'all' && r.sheetId !== selectedSheetFilter) {
        return false;
      }
      if (selectedTypeFilter !== 'all' && r.mediaType !== selectedTypeFilter) {
        return false;
      }
      if (q) {
        const hay = [
          r.publisherName,
          r.publisherId,
          r.email,
          r.network,
          r.region,
          r.sheetName,
          r.mediaType,
          r.country,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allMonthRows,
    viewMode,
    selectedSheetFilter,
    selectedTypeFilter,
    searchQuery,
  ]);

  const sortedRows = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'publisherName':
          cmp = compareNullableString(a.publisherName, b.publisherName, sortDir);
          break;
        case 'networkRegion':
          cmp = compareNullableString(
            `${a.network} ${a.region}`,
            `${b.network} ${b.region}`,
            sortDir
          );
          break;
        case 'revenueUsd':
          cmp = (a.revenueUsd - b.revenueUsd) * dir;
          break;
        case 'prevRevenue':
          cmp = compareNullableNumber(a.prevRevenueUsd, b.prevRevenueUsd, sortDir);
          break;
        case 'momPct':
          cmp = compareNullableNumber(a.momPct, b.momPct, sortDir);
          break;
        case 'transactions':
          cmp = (a.transactions - b.transactions) * dir;
          break;
        case 'clicks':
          cmp = (a.clicks - b.clicks) * dir;
          break;
        case 'crPct':
          cmp = compareNullableNumber(a.crPct, b.crPct, sortDir);
          break;
        case 'commissionUsd':
          cmp = (a.commissionUsd - b.commissionUsd) * dir;
          break;
        case 'mediaType':
          cmp = compareNullableString(a.mediaType, b.mediaType, sortDir);
          break;
      }
      if (cmp !== 0) return cmp;
      return b.revenueUsd - a.revenueUsd;
    });
    return copy;
  }, [filteredRows, sortKey, sortDir]);

  const summary = useMemo(() => {
    let totalSalesUsd = 0;
    let totalCommUsd = 0;
    let totalOrders = 0;
    let totalClicks = 0;
    for (const r of filteredRows) {
      totalSalesUsd += r.revenueUsd;
      totalCommUsd += r.commissionUsd;
      totalOrders += r.transactions;
      totalClicks += r.clicks;
    }
    const avgCr = totalClicks > 0 ? (totalOrders / totalClicks) * 100 : 0;
    const avgSales =
      filteredRows.length > 0 ? totalSalesUsd / filteredRows.length : 0;
    return {
      totalSalesUsd,
      totalCommUsd,
      totalOrders,
      totalClicks,
      avgCr,
      avgSales,
    };
  }, [filteredRows]);

  const hasFilters =
    searchQuery.trim() !== '' ||
    selectedSheetFilter !== 'all' ||
    selectedTypeFilter !== 'all';

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(
        key === 'publisherName' || key === 'networkRegion' || key === 'mediaType'
          ? 'asc'
          : 'desc'
      );
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-700 shrink-0" />
    );
  };

  const handleExportCsv = () => {
    const headers = [
      'Month',
      'Publisher Name',
      'Publisher ID',
      'Email',
      'Network',
      'Region',
      'Country',
      'Partner Type',
      'Status',
      'Currency',
      'Sales (Local)',
      'Sales (USD)',
      prevMonthLabel ? `Prev Sales (${prevMonthLabel}, Local)` : 'Prev Sales (Local)',
      'MoM Change %',
      'Commission (Local)',
      'Commission (USD)',
      'Orders',
      'Clicks',
      'Conversion Rate %',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of sortedRows) {
      const status = r.isActive
        ? r.isNew
          ? 'Active (New)'
          : 'Active'
        : r.hasClicksNoSales
          ? 'Clicks Only ($0 Sales)'
          : 'Listed ($0)';
      lines.push(
        [
          monthLabel,
          r.publisherName,
          r.publisherId,
          r.email,
          r.network,
          r.region,
          r.country,
          r.mediaType,
          status,
          r.currency,
          r.revenue.toFixed(2),
          r.revenueUsd.toFixed(2),
          r.prevRevenue !== null ? r.prevRevenue.toFixed(2) : '',
          r.momPct !== null ? r.momPct.toFixed(1) : '',
          r.commission.toFixed(2),
          r.commissionUsd.toFixed(2),
          r.transactions,
          r.clicks,
          r.crPct !== null ? r.crPct.toFixed(2) : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeMonth = monthLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.download = `Active_Publishers_${safeMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const summaryMismatch =
    counts.allListed > 0 && summaryActiveCount !== counts.active;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Active publishers for ${monthLabel}`}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Active Publishers · {monthLabel}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              <strong className="font-mono tabular-nums text-slate-800">
                {formatInt(counts.active)}
              </strong>{' '}
              publishers with sales out of{' '}
              <strong className="font-mono tabular-nums text-slate-800">
                {formatInt(counts.allListed || summaryListedCount)}
              </strong>{' '}
              listed
              {prevMonthLabel ? ` · compared vs ${prevMonthLabel}` : ''}
              {summaryMismatch && (
                <span className="ml-2 text-amber-700">
                  (Summary tab shows {formatInt(summaryActiveCount)})
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={sortedRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3 shrink-0 text-xs">
          <div>
            <div className="text-slate-500">Shown Partners</div>
            <div className="font-mono font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
              {formatInt(filteredRows.length)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Total Sales (USD)</div>
            <div className="font-mono font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
              {formatCurrency(summary.totalSalesUsd, '$')}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Avg / Partner (USD)</div>
            <div className="font-mono font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
              {formatCurrency(summary.avgSales, '$')}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Orders · Buy Rate</div>
            <div className="font-mono font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
              {formatInt(summary.totalOrders)}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({summary.avgCr.toFixed(2)}%)
              </span>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Clicks · Payout</div>
            <div className="font-mono font-semibold text-sm text-slate-900 tabular-nums mt-0.5">
              {formatInt(summary.totalClicks)}{' '}
              <span className="text-xs font-normal text-slate-500">
                · {formatCurrency(summary.totalCommUsd, '$', true)}
              </span>
            </div>
          </div>
        </div>

        {/* Tabs & Filters */}
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'active'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active Sales ({formatInt(counts.active)})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('clicks_only')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'clicks_only'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Clicks Only ({formatInt(counts.clicksOnly)})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all_listed')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'all_listed'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Listed ({formatInt(counts.allListed)})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, ID, email..."
                className="pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 w-52"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {sheetOptions.length > 1 && (
              <select
                value={selectedSheetFilter}
                onChange={(e) => setSelectedSheetFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="all">All Regions ({sheetOptions.length})</option>
                {sheetOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}

            {typeOptions.length > 0 && (
              <select
                value={selectedTypeFilter}
                onChange={(e) => setSelectedTypeFilter(e.target.value)}
                className="py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                <option value="all">All Types ({typeOptions.length})</option>
                {typeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedSheetFilter('all');
                  setSelectedTypeFilter('all');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto min-h-0">
          {allMonthRows.length === 0 ? (
            <div className="py-16 px-6 text-center text-sm text-slate-500">
              No individual publisher rows are loaded for {monthLabel}. Connect
              or re-sync your Google Sheet to inspect publisher-level details.
            </div>
          ) : sortedRows.length === 0 ? (
            <div className="py-16 px-6 text-center text-sm text-slate-500">
              No publishers match your current filters.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 pl-5 pr-2 w-8">#</th>
                  <th
                    className="py-2.5 px-3"
                    aria-sort={
                      sortKey === 'publisherName'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('publisherName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      Publisher {renderSortIcon('publisherName')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3"
                    aria-sort={
                      sortKey === 'networkRegion'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('networkRegion')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Network &amp; Region {renderSortIcon('networkRegion')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'revenueUsd'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('revenueUsd')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Sales {renderSortIcon('revenueUsd')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'prevRevenue'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('prevRevenue')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Prev Mo {renderSortIcon('prevRevenue')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'momPct'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('momPct')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      MoM % {renderSortIcon('momPct')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'transactions'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('transactions')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Orders {renderSortIcon('transactions')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'clicks'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('clicks')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Clicks {renderSortIcon('clicks')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'crPct'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('crPct')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      CR % {renderSortIcon('crPct')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      sortKey === 'commissionUsd'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('commissionUsd')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Payout {renderSortIcon('commissionUsd')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3"
                    aria-sort={
                      sortKey === 'mediaType'
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSort('mediaType')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Type {renderSortIcon('mediaType')}
                    </button>
                  </th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedRows.map((row, idx) => {
                  const targetInsight =
                    row.insight ||
                    buildFallbackInsight(row, monthKey, monthLabel);
                  const showUsdSub = row.currency !== '$' && row.revenue > 0;
                  return (
                    <tr
                      key={row.rowKey}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-2.5 pl-5 pr-2 font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 max-w-[230px]">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onInspectPublisher(targetInsight);
                          }}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                        >
                          {row.publisherName}
                        </button>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {row.publisherId ? (
                            <span className="font-mono">
                              ID {row.publisherId}
                            </span>
                          ) : null}
                          {row.publisherId && (row.email || row.country)
                            ? ' · '
                            : ''}
                          {row.email || row.country || (row.isNew ? 'New partner' : '')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                        {row.network} {row.region}
                        {row.isNew && (
                          <span className="ml-1.5 text-[10px] font-semibold text-emerald-700">
                            NEW
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatCurrency(row.revenue, row.currency)}
                        </div>
                        {showUsdSub && (
                          <div className="text-[10px] text-slate-500 font-normal">
                            {formatCurrency(row.revenueUsd, '$')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-600">
                        {row.prevRevenue !== null
                          ? formatCurrency(row.prevRevenue, row.currency)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums font-medium">
                        {row.momPct === null ? (
                          <span className="text-slate-400">
                            {row.isActive && row.prevRevenue === 0
                              ? 'New'
                              : '—'}
                          </span>
                        ) : (
                          <span
                            className={
                              row.momPct >= 0
                                ? 'text-emerald-700'
                                : 'text-red-600'
                            }
                          >
                            {row.momPct >= 0 ? '+' : ''}
                            {row.momPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-800">
                        {formatInt(row.transactions)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-700">
                        {formatInt(row.clicks)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-700">
                        {row.crPct !== null ? `${row.crPct.toFixed(2)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.commission, row.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[140px] truncate">
                        {row.mediaType || '—'}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onInspectPublisher(targetInsight);
                            }}
                            title="View full publisher history"
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenOutreach(targetInsight);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                          >
                            <Mail className="w-3 h-3" />
                            Email
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
