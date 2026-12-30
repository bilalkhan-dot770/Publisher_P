import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileSpreadsheet,
  Mail,
  MousePointerClick,
  TrendingDown,
  TrendingUp,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  FxRatesConfig,
  LinkedSheet,
  MonthlySummaryRow,
  PublisherInsight,
  PublisherSegment,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import { ActivePublishersModal } from './ActivePublishersModal';
import { DEFAULT_FX_RATES, getRateToUsd } from './UsdSummaryView';

interface OverviewViewProps {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
  onJumpToSegment: (segment: PublisherSegment) => void;
  onSelectSheetFilter: (sheetId: string) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenAddSheet: () => void;
  hasGoogleToken: boolean;
  onGoogleLogin: () => void;
  onImportBackupFile?: (file: File) => Promise<string>;
  newJoinedCountLatest?: number;
  newJoinedMonthLabel?: string;
  newJoinedTotal?: number;
  bonusEligibleCount?: number;
  bonusPendingCount?: number;
  bonusCloseCount?: number;
  onOpenBonuses?: () => void;
  consistentCount?: number;
  consistent12PlusCount?: number;
  onOpenConsistent?: () => void;
  onOpenGuide?: () => void;
  /** FX rates used to convert every sheet's money figures to USD. When
      omitted, the app's default rates are used. */
  fxRates?: FxRatesConfig;
  customEmails?: Record<string, string>;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  sheets,
  insights,
  selectedMonth,
  onChangeMonth,
  onJumpToSegment,
  onSelectSheetFilter,
  onOpenOutreach,
  onInspectPublisher,
  onOpenAddSheet,
  hasGoogleToken,
  onGoogleLogin,
  onImportBackupFile,
  newJoinedCountLatest,
  newJoinedMonthLabel,
  newJoinedTotal,
  bonusEligibleCount = 0,
  bonusPendingCount = 0,
  bonusCloseCount = 0,
  onOpenBonuses,
  consistentCount = 0,
  consistent12PlusCount = 0,
  onOpenConsistent,
  onOpenGuide,
  fxRates = DEFAULT_FX_RATES,
  customEmails,
}) => {
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);
  const [isActiveModalOpen, setIsActiveModalOpen] = useState(false);
  const backupInputRef = useRef<HTMLInputElement>(null);

  // All aggregated money on this page is USD: every sheet's revenue and
  // commission is converted with the FX rates before summing (summing raw
  // local amounts mixed EUR + USD + GBP + PLN into one meaningless total,
  // which is why this page disagreed with Monthly Trends and Events).
  // Per-publisher and per-sheet figures still use their own currency.
  const currency = '$';

  // Aggregate monthly summary across filtered sheets
  const aggregatedMonths = useMemo(() => {
    const map = new Map<string, MonthlySummaryRow>();
    for (const sheet of sheets) {
      const rate = getRateToUsd(sheet.currency, fxRates);
      for (const row of sheet.summaryRows) {
        const existing = map.get(row.monthKey);
        if (!existing) {
          map.set(row.monthKey, {
            ...row,
            totalRevenue: row.totalRevenue * rate,
            totalCommission: row.totalCommission * rate,
            newPublishersRevenue: row.newPublishersRevenue * rate,
            oldPublishersRevenue: row.oldPublishersRevenue * rate,
          });
        } else {
          existing.totalRevenue += row.totalRevenue * rate;
          existing.totalCommission += row.totalCommission * rate;
          existing.totalClicks += row.totalClicks;
          existing.transactions += row.transactions;
          existing.publishersListed += row.publishersListed;
          existing.publishersWithSales += row.publishersWithSales;
          existing.newPublishersRevenue += row.newPublishersRevenue * rate;
          existing.oldPublishersRevenue += row.oldPublishersRevenue * rate;
          existing.newPublishersWithSales += row.newPublishersWithSales;
          existing.oldPublishersWithSales += row.oldPublishersWithSales;
        }
      }
    }
    const sorted = Array.from(map.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i - 1].totalRevenue > 0) {
        sorted[i].revenueChangePct = Number(
          (
            ((sorted[i].totalRevenue - sorted[i - 1].totalRevenue) /
              sorted[i - 1].totalRevenue) *
            100
          ).toFixed(1)
        );
      }
      sorted[i].newShareOfRevenue =
        sorted[i].totalRevenue > 0
          ? Number(
              (
                (sorted[i].newPublishersRevenue / sorted[i].totalRevenue) *
                100
              ).toFixed(1)
            )
          : 0;
    }
    return sorted;
  }, [sheets, fxRates]);

  const totals = useMemo(() => {
    const allTimeRevenue = aggregatedMonths.reduce(
      (a, m) => a + m.totalRevenue,
      0
    );
    const allTimeCommission = aggregatedMonths.reduce(
      (a, m) => a + m.totalCommission,
      0
    );
    const allTimeClicks = aggregatedMonths.reduce(
      (a, m) => a + m.totalClicks,
      0
    );
    const allTimeTransactions = aggregatedMonths.reduce(
      (a, m) => a + m.transactions,
      0
    );
    const latest =
      (selectedMonth !== 'all'
        ? aggregatedMonths.find((m) => m.monthKey === selectedMonth)
        : undefined) || aggregatedMonths[aggregatedMonths.length - 1];
    const latestIdx = latest
      ? aggregatedMonths.findIndex((m) => m.monthKey === latest.monthKey)
      : -1;
    const prev = latestIdx > 0 ? aggregatedMonths[latestIdx - 1] : null;

    const isMonthFocused = selectedMonth !== 'all';
    const displayRevenue = isMonthFocused
      ? latest?.totalRevenue ?? 0
      : allTimeRevenue;
    const displayCommission = isMonthFocused
      ? latest?.totalCommission ?? 0
      : allTimeCommission;
    const displayClicks = isMonthFocused
      ? latest?.totalClicks ?? 0
      : allTimeClicks;
    const displayTransactions = isMonthFocused
      ? latest?.transactions ?? 0
      : allTimeTransactions;
    const avgCr =
      displayClicks > 0 ? (displayTransactions / displayClicks) * 100 : 0;

    return {
      isMonthFocused,
      allTimeRevenue,
      allTimeCommission,
      allTimeClicks,
      allTimeTransactions,
      totalRevenue: displayRevenue,
      totalCommission: displayCommission,
      totalClicks: displayClicks,
      totalTransactions: displayTransactions,
      avgCr,
      latest,
      prev,
    };
  }, [aggregatedMonths, selectedMonth]);

  const segments = useMemo(() => {
    const dropped = insights.filter((p) => p.segment === 'dropped');
    const rising = insights.filter((p) => p.segment === 'rising');
    const highClicks = insights.filter(
      (p) =>
        p.segment === 'high_clicks' ||
        p.secondaryFlags.includes('high_clicks')
    );
    const top = insights.filter((p) => p.segment === 'top');

    // Publisher revenues are in each publisher's own currency — convert
    // to USD before summing across sheets, like the monthly totals.
    const revenueAtRisk = dropped.reduce(
      (acc, p) =>
        acc +
        Math.max(0, p.avgPriorRevenue - p.latestRevenue) *
          getRateToUsd(p.currency, fxRates),
      0
    );
    const risingTotal = rising.reduce(
      (acc, p) => acc + p.latestRevenue * getRateToUsd(p.currency, fxRates),
      0
    );
    const wastedClicks = highClicks.reduce((acc, p) => acc + p.latestClicks, 0);

    return {
      dropped,
      rising,
      highClicks,
      top,
      revenueAtRisk,
      risingTotal,
      wastedClicks,
    };
  }, [insights, fxRates]);

  const maxChartRevenue = useMemo(() => {
    return Math.max(1, ...aggregatedMonths.map((m) => m.totalRevenue));
  }, [aggregatedMonths]);

  const hoveredMonth = useMemo(() => {
    if (!hoveredMonthKey) return totals.latest || null;
    return (
      aggregatedMonths.find((m) => m.monthKey === hoveredMonthKey) ||
      totals.latest ||
      null
    );
  }, [hoveredMonthKey, aggregatedMonths, totals.latest]);

  const hasPublisherTabs = insights.length > 0;

  const topPublishers = useMemo(() => {
    if (selectedMonth !== 'all') {
      return [...insights]
        .filter(
          (p) =>
            p.latestRevenue > 0 ||
            p.latestClicks > 0 ||
            p.latestTransactions > 0
        )
        .sort((a, b) => b.latestRevenue - a.latestRevenue)
        .slice(0, 10);
    }
    return [...insights]
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 10);
  }, [insights, selectedMonth]);

  const mediaTypeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { type: string; revenue: number; orders: number; clicks: number; count: number }
    >();
    let totalRev = 0;
    const isMonthFocused = selectedMonth !== 'all';
    for (const p of insights) {
      const label = p.mediaType?.trim();
      if (!label) continue;
      // Convert each publisher's revenue to USD (own currency) before
      // summing across sheets.
      const rev =
        (isMonthFocused ? p.latestRevenue : p.totalRevenue) *
        getRateToUsd(p.currency, fxRates);
      const orders = isMonthFocused ? p.latestTransactions : p.totalTransactions;
      const clicks = isMonthFocused ? p.latestClicks : p.totalClicks;
      totalRev += rev;
      const cur = map.get(label) || {
        type: label,
        revenue: 0,
        orders: 0,
        clicks: 0,
        count: 0,
      };
      cur.revenue += rev;
      cur.orders += orders;
      cur.clicks += clicks;
      if (!isMonthFocused || rev > 0 || clicks > 0) {
        cur.count += 1;
      }
      map.set(label, cur);
    }
    return {
      totalRev,
      rows: Array.from(map.values())
        .filter((r) => r.count > 0)
        .sort((a, b) => b.revenue - a.revenue),
    };
  }, [insights, selectedMonth, fxRates]);

  return (
    <div className="space-y-6">
      {/* Calm plain-English intro header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Your Sales &amp; Partner Summary
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            All money is shown in US dollars ($). Click any card below to jump straight to partners that need your attention.
          </p>
        </div>
        {onOpenGuide && (
          <button
            type="button"
            onClick={onOpenGuide}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-700" />
            Simple Guide
          </button>
        )}
      </div>

      {/* Banner if only summary data exists (no individual publisher tabs loaded yet) */}
      {!hasPublisherTabs && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              {sheets.length === 0
                ? 'No spreadsheets connected yet — link your Google Sheets or upload CSVs'
                : 'Summary loaded — connect live Google Sheets for publisher-level alerts'}
            </h2>
            <p className="text-sm text-slate-600 max-w-3xl">
              {sheets.length === 0
                ? 'Only the Google Sheets or CSV trackers you add will appear here. Link your spreadsheet(s) or import a saved backup (.json) to view multi-region sales, monthly trends, and publisher alerts.'
                : 'Your current view shows monthly summary totals. Link your full Google Spreadsheet(s) so the app can scan every monthly tab and surface individual publishers who dropped, are growing, or send clicks without converting.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!hasGoogleToken && (
              <button
                type="button"
                onClick={onGoogleLogin}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Connect Google Sheets
              </button>
            )}
            {onImportBackupFile && (
              <>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) {
                      await onImportBackupFile(file).catch(() => undefined);
                    }
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Backup (.json)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenAddSheet}
              className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Link Sheet URL / Upload CSVs
            </button>
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            {totals.isMonthFocused
              ? `Total Sales (${totals.latest?.monthLabel || 'Month'}, USD)`
              : 'Total Sales (USD)'}
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
              {formatCurrency(totals.totalRevenue, currency)}
            </span>
            {totals.latest && totals.latest.revenueChangePct !== null && (
              <span
                title="Change compared to the month right before"
                className={`inline-flex items-center gap-0.5 text-xs font-mono font-medium tabular-nums whitespace-nowrap shrink-0 ${
                  totals.latest.revenueChangePct >= 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {totals.latest.revenueChangePct >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                )}
                {totals.latest.revenueChangePct >= 0 ? '+' : ''}
                {totals.latest.revenueChangePct.toFixed(1)}% vs last mo
              </span>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500 flex items-center gap-1.5">
            {totals.isMonthFocused ? (
              <span>
                All-Months Total:{' '}
                <strong className="font-mono tabular-nums text-slate-700">
                  {formatCurrency(totals.allTimeRevenue, currency)}
                </strong>
              </span>
            ) : (
              <span>
                Latest ({totals.latest?.monthLabel || '—'}):{' '}
                <strong className="font-mono tabular-nums text-slate-700">
                  {totals.latest
                    ? formatCurrency(totals.latest.totalRevenue, currency)
                    : '—'}
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div
            className="text-xs font-medium text-slate-500"
            title="The commission fee paid to partners for bringing sales"
          >
            {totals.isMonthFocused
              ? `Partner Payout (${totals.latest?.monthLabel || 'Month'}, USD)`
              : 'Partner Payout (Commission, USD)'}
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(totals.totalCommission, currency)}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {totals.totalRevenue > 0
                ? `${((totals.totalCommission / totals.totalRevenue) * 100).toFixed(1)}% of sales`
                : '—'}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {totals.isMonthFocused ? (
              <>
                All-Months Payout:{' '}
                <strong className="font-mono tabular-nums text-slate-700">
                  {formatCurrency(totals.allTimeCommission, currency)}
                </strong>
              </>
            ) : (
              <>
                Latest payout:{' '}
                <strong className="font-mono tabular-nums text-slate-700">
                  {totals.latest
                    ? formatCurrency(totals.latest.totalCommission, currency)
                    : '—'}
                </strong>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div
            className="text-xs font-medium text-slate-500"
            title="Buy Rate shows how many orders happened out of every 100 clicks"
          >
            {totals.isMonthFocused
              ? `Orders & Clicks (${totals.latest?.monthLabel || 'Month'})`
              : 'Orders & Clicks'}
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatInt(totals.totalTransactions)}
            </span>
            <span
              title="Out of 100 clicks, how many turned into orders"
              className="text-xs font-mono text-slate-600 tabular-nums"
            >
              {totals.avgCr.toFixed(2)}% buy rate
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {totals.isMonthFocused ? 'Month Clicks:' : 'Total Clicks:'}{' '}
            <strong className="font-mono tabular-nums text-slate-700">
              {formatInt(totals.totalClicks)}
            </strong>
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsActiveModalOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsActiveModalOpen(true);
            }
          }}
          title="Click to see full list and details of active publishers"
          className="bg-white border border-slate-200 hover:border-blue-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 rounded-xl p-5 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500 group-hover:text-blue-700 transition-colors">
              Publishers Active (
              {totals.latest?.monthLabel || 'Latest Month'})
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 transition-colors shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {totals.latest ? formatInt(totals.latest.publishersWithSales) : '0'}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
              of {totals.latest ? formatInt(totals.latest.publishersListed) : '0'} listed
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {hasPublisherTabs ? (
              <span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToSegment('dropped');
                  }}
                  className="font-mono font-semibold text-red-600 hover:underline cursor-pointer"
                >
                  {segments.dropped.length} dropped
                </button>{' '}
                ·{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToSegment('rising');
                  }}
                  className="font-mono font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  {segments.rising.length} rising
                </button>{' '}
                ·{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToSegment('high_clicks');
                  }}
                  className="font-mono font-semibold text-amber-700 hover:underline cursor-pointer"
                >
                  {segments.highClicks.length} high-click
                </button>
              </span>
            ) : (
              <span>
                New share:{' '}
                <strong className="font-mono text-slate-700">
                  {totals.latest ? `${totals.latest.newShareOfRevenue.toFixed(1)}%` : '—'}
                </strong>{' '}
                ·{' '}
                <span>{sheets.length} sheet(s)</span>
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] font-medium text-blue-700 opacity-85 group-hover:opacity-100">
            Click for active publisher details →
          </div>
        </div>
      </div>

      {/* Actionable Priority Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onJumpToSegment('dropped')}
          className="text-left bg-white border border-slate-200 hover:border-red-300 rounded-xl p-5 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-red-700 flex items-center gap-1.5">
              <TrendingDown className="w-4 h-4" />
              Dropped or Gone Zero
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-red-700 transition-colors" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {hasPublisherTabs ? segments.dropped.length : '—'}
            </span>
            <span className="text-xs text-slate-500">
              {hasPublisherTabs
                ? `publishers (${formatCurrency(
                    segments.revenueAtRisk,
                    currency,
                    true
                  )}/mo gap)`
                : 'Requires publisher-level tabs'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Publishers who generated sales earlier but dropped sharply or hit $0
            in the latest month. Needs recovery email.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpToSegment('rising')}
          className="text-left bg-white border border-slate-200 hover:border-emerald-300 rounded-xl p-5 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4" />
              Growing Small Partners
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition-colors" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {hasPublisherTabs ? segments.rising.length : '—'}
            </span>
            <span className="text-xs text-slate-500">
              {hasPublisherTabs
                ? `partners (${formatCurrency(
                    segments.risingTotal,
                    currency,
                    true
                  )} latest mo)`
                : 'Add Google Sheets for partner lists'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Smaller or newer partners making steady sales ($50–$1,500). Good
            pick to reward and help grow faster.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpToSegment('high_clicks')}
          className="text-left bg-white border border-slate-200 hover:border-amber-300 rounded-xl p-5 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-amber-700 flex items-center gap-1.5">
              <MousePointerClick className="w-4 h-4" />
              Many Clicks, No Sales
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-700 transition-colors" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {hasPublisherTabs ? segments.highClicks.length : '—'}
            </span>
            <span className="text-xs text-slate-500">
              {hasPublisherTabs
                ? `partners (${formatInt(segments.wastedClicks)} clicks)`
                : 'Add Google Sheets for partner lists'}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Partners sending lots of visitors without buying. Check for broken
            links or expired coupons.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpToSegment('new')}
          className="text-left bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-blue-700 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" />
              Newly Joined Partners
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 transition-colors" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatInt(newJoinedCountLatest ?? 0)}
            </span>
            <span className="text-xs text-slate-500">
              in{' '}
              {newJoinedMonthLabel || totals.latest?.monthLabel || 'Latest Mo'}
              {typeof newJoinedTotal === 'number'
                ? ` · ${formatInt(newJoinedTotal)} total`
                : ''}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            New partners who signed up recently (even with $0 sales so far).
            Browse names and IDs by month.
          </p>
        </button>
      </div>

      {onOpenBonuses && (bonusEligibleCount > 0 || bonusCloseCount > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-700">
            <strong className="text-slate-900">
              New Partner Bonus Program (Latest 2 Months):
            </strong>{' '}
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              {formatInt(bonusEligibleCount)} eligible
            </span>
            {bonusPendingCount > 0 && (
              <span> ({formatInt(bonusPendingCount)} pending payout)</span>
            )}
            {bonusCloseCount > 0 && (
              <span>
                {' '}
                ·{' '}
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {formatInt(bonusCloseCount)} close to target
                </span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenBonuses}
            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            Review Bonus Program
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {onOpenConsistent && consistentCount > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-700">
            <strong className="text-slate-900">
              Consistent Long-Term Partners (6+ mo, ≥75%):
            </strong>{' '}
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              {formatInt(consistentCount)} partners
            </span>
            {consistent12PlusCount > 0 && (
              <span>
                {' '}
                (
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatInt(consistent12PlusCount)}
                </span>{' '}
                active 12+ months)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenConsistent}
            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
          >
            View Consistent Partners
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Chart + Inspecting Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Revenue Trend Chart */}
        <div className="lg:col-span-2 min-w-0 bg-white border border-slate-200 rounded-xl p-5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Monthly Revenue &amp; Active Publishers
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hover any month bar to inspect New vs. Returning revenue and
                conversion metrics
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 inline-block" />
                Returning Publishers
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                New Publishers
              </span>
            </div>
          </div>

          {aggregatedMonths.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              No monthly summary data available for the selected filters.
            </div>
          ) : (
            <div className="pt-6">
              <div className="overflow-x-auto pb-2">
                <div className="h-56 flex items-end gap-2 sm:gap-3 px-1 min-w-full w-max">
                  {aggregatedMonths.map((m) => {
                    const totalPct = (m.totalRevenue / maxChartRevenue) * 100;
                    const newPct =
                      m.totalRevenue > 0
                        ? (m.newPublishersRevenue / m.totalRevenue) * totalPct
                        : 0;
                    const oldPct = Math.max(0, totalPct - newPct);
                    const isHovered = hoveredMonth?.monthKey === m.monthKey;
                    const isSelected = selectedMonth === m.monthKey;

                    return (
                      <div
                        key={m.monthKey}
                        onMouseEnter={() => setHoveredMonthKey(m.monthKey)}
                        onMouseLeave={() => setHoveredMonthKey(null)}
                        onClick={() =>
                          onChangeMonth(
                            selectedMonth === m.monthKey ? 'all' : m.monthKey
                          )
                        }
                        title="Click to filter dashboard to this month"
                        className="flex-1 min-w-[46px] flex flex-col items-center h-full justify-end group cursor-pointer"
                      >
                        <div className="text-[11px] font-mono tabular-nums text-slate-600 mb-1.5 whitespace-nowrap">
                          {formatCurrency(m.totalRevenue, currency, true)}
                        </div>
                      <div
                        className={`w-full max-w-[52px] rounded-t-md overflow-hidden flex flex-col justify-end transition-opacity ${
                          isSelected
                            ? 'ring-2 ring-blue-700 ring-offset-2'
                            : isHovered
                              ? 'ring-2 ring-slate-400 ring-offset-2'
                              : selectedMonth !== 'all'
                                ? 'opacity-50 hover:opacity-85'
                                : ''
                        }`}
                        style={{ height: `${Math.max(4, totalPct)}%` }}
                      >
                        {newPct > 0 && (
                          <div
                            className="w-full bg-emerald-500"
                            style={{
                              height: `${(newPct / Math.max(0.1, totalPct)) * 100}%`,
                            }}
                          />
                        )}
                        <div
                          className="w-full bg-blue-700 flex-1"
                          style={{
                            height: `${(oldPct / Math.max(0.1, totalPct)) * 100}%`,
                          }}
                        />
                      </div>
                      <div className="mt-2 text-[11px] font-medium text-slate-600 text-center truncate w-full">
                        {m.monthLabel.replace(/(\w{3})\w+\s+(\d{4})/, '$1 $2')}
                      </div>
                      <div
                        className={`text-[10px] font-mono tabular-nums ${
                          m.revenueChangePct === null
                            ? 'text-slate-400'
                            : m.revenueChangePct >= 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                        }`}
                      >
                        {m.revenueChangePct === null
                          ? 'Base'
                          : `${m.revenueChangePct >= 0 ? '+' : ''}${m.revenueChangePct.toFixed(1)}%`}
                      </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Selected/Hovered Month Detail Strip */}
              {hoveredMonth && (
                <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">Selected Month</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {hoveredMonth.monthLabel}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Revenue</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {formatCurrency(hoveredMonth.totalRevenue, currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Clicks / Sales</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {formatInt(hoveredMonth.totalClicks)} /{' '}
                      {formatInt(hoveredMonth.transactions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Publishers w/ Sales</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {formatInt(hoveredMonth.publishersWithSales)} of{' '}
                      {formatInt(hoveredMonth.publishersListed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">New Pub Revenue</div>
                    <div className="font-mono font-semibold text-emerald-700 tabular-nums mt-0.5">
                      {formatCurrency(
                        hoveredMonth.newPublishersRevenue,
                        currency
                      )}{' '}
                      ({hoveredMonth.newShareOfRevenue.toFixed(1)}%)
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Immediate Outreach Candidates Preview */}
        <div className="min-w-0 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Top Outreach Priorities
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Highest-impact publishers to email first
              </p>
            </div>
            {hasPublisherTabs && (
              <button
                type="button"
                onClick={() => onJumpToSegment('dropped')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                View all
              </button>
            )}
          </div>

          {!hasPublisherTabs ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-3">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mb-3" />
              <div className="text-sm font-medium text-slate-900">
                No publisher-level rows yet
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-xs">
                Link a Google Sheet with monthly publisher tabs or upload
                monthly CSV reports to rank publishers needing emails.
              </p>
              <button
                type="button"
                onClick={onOpenAddSheet}
                className="mt-4 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
              >
                Link Google Sheet
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {[...segments.dropped, ...segments.highClicks, ...segments.rising]
                .slice(0, 6)
                .map((pub) => (
                  <div
                    key={pub.uid}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onInspectPublisher(pub)}
                        className="text-sm font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                      >
                        {pub.publisherName}
                      </button>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {pub.publisherId ? `ID ${pub.publisherId} · ` : ''}
                        {pub.network} {pub.region} ·{' '}
                        <span
                          className={
                            pub.segment === 'dropped'
                              ? 'text-red-600 font-medium'
                              : pub.segment === 'high_clicks'
                                ? 'text-amber-700 font-medium'
                                : 'text-emerald-700 font-medium'
                          }
                        >
                          {pub.segment === 'dropped'
                            ? 'Dropped'
                            : pub.segment === 'high_clicks'
                              ? 'High Clicks / 0 Sales'
                              : 'Rising'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {pub.reasonSummary}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenOutreach(pub)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Email
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Top Publishers Leaderboard & Channel Mix */}
      {hasPublisherTabs && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div
            className={`${
              mediaTypeBreakdown.rows.length > 0 ? 'lg:col-span-2' : 'lg:col-span-3'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Top Publishers Leaderboard
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedMonth !== 'all'
                    ? `Top partners in ${totals.latest?.monthLabel || 'selected month'} ranked by monthly brand sales`
                    : 'Highest-performing partners ranked by cumulative brand sales'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onJumpToSegment('top')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                View all VIPs
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">#</th>
                    <th className="py-2.5 px-3">Publisher Name</th>
                    <th className="py-2.5 px-3">Publisher ID</th>
                    <th className="py-2.5 px-3">Network &amp; Region</th>
                    <th className="py-2.5 px-3 text-right">
                      {selectedMonth !== 'all'
                        ? `${totals.latest?.monthLabel || 'Month'} Sales`
                        : 'Latest Sales'}
                    </th>
                    <th className="py-2.5 px-3 text-right">All-Time Sales</th>
                    <th className="py-2.5 px-3 text-right">Orders / CR</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {topPublishers.map((pub, idx) => (
                    <tr
                      key={pub.uid}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 max-w-[200px]">
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(pub)}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                        >
                          {pub.publisherName}
                        </button>
                        {pub.mediaType && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {pub.mediaType}
                            {pub.country ? ` · ${pub.country}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {pub.publisherId || '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                        {pub.network} {pub.region}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(pub.latestRevenue, pub.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(pub.totalRevenue, pub.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatInt(pub.totalTransactions)} ·{' '}
                        {pub.conversionRate.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(pub)}
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          Full Report
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {mediaTypeBreakdown.rows.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
              <div className="pb-4 border-b border-slate-100">
                <h3 className="text-base font-semibold text-slate-900">
                  Channel / Media Type Mix
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sales distribution across partner types
                </p>
              </div>
              <div className="mt-4 space-y-3.5 flex-1">
                {mediaTypeBreakdown.rows.slice(0, 7).map((ch) => {
                  const share =
                    mediaTypeBreakdown.totalRev > 0
                      ? (ch.revenue / mediaTypeBreakdown.totalRev) * 100
                      : 0;
                  return (
                    <div key={ch.type} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 truncate pr-2">
                          {ch.type} ({ch.count})
                        </span>
                        <span className="font-mono tabular-nums text-slate-700 shrink-0">
                          {formatCurrency(ch.revenue, currency, true)} ·{' '}
                          {share.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700 rounded-full"
                          style={{ width: `${Math.max(3, share)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Networks & Regions Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Tracked Sheets by Network &amp; Region
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any row to filter the entire dashboard to that sheet
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddSheet}
            className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            + Add another sheet
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-5">Tracker Name</th>
                <th className="py-2.5 px-4">Network &amp; Region</th>
                <th className="py-2.5 px-4 text-right">Months</th>
                <th className="py-2.5 px-4 text-right">Total Sales (Rev)</th>
                <th className="py-2.5 px-4 text-right">
                  {selectedMonth !== 'all'
                    ? totals.latest?.monthLabel || 'Selected Month'
                    : 'Latest Month'}
                </th>
                <th className="py-2.5 px-4 text-right">Publisher Rows</th>
                <th className="py-2.5 px-5 text-right">Sync Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sheets.map((s) => {
                const totalRev = s.summaryRows.reduce(
                  (a, r) => a + r.totalRevenue,
                  0
                );
                const latest =
                  (selectedMonth !== 'all'
                    ? s.summaryRows.find((r) => r.monthKey === selectedMonth)
                    : undefined) || s.summaryRows[s.summaryRows.length - 1];
                return (
                  <tr
                    key={s.id}
                    onClick={() => onSelectSheetFilter(s.id)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-5 font-medium text-slate-900">
                      {s.name}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">
                      {s.network} {s.region}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {s.summaryRows.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(totalRev, s.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {latest
                        ? `${formatCurrency(latest.totalRevenue, s.currency)} (${latest.monthLabel})`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                      {formatInt(s.publisherRows.length)}
                    </td>
                    <td className="py-3 px-5 text-right text-xs">
                      {s.syncStatus === 'error' ? (
                        <span className="text-red-600 font-medium">
                          Needs Sync / Auth
                        </span>
                      ) : s.needsResync ? (
                        <span className="text-amber-700 font-medium">
                          Needs Re-Sync
                        </span>
                      ) : s.sourceType === 'csv_import' ? (
                        <span className="text-slate-500">CSV Import</span>
                      ) : (
                        <span className="text-emerald-700 font-medium">
                          Live Google Sheet
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ActivePublishersModal
        isOpen={isActiveModalOpen}
        onClose={() => setIsActiveModalOpen(false)}
        monthKey={totals.latest?.monthKey || ''}
        monthLabel={totals.latest?.monthLabel || 'Latest Month'}
        prevMonthKey={totals.prev?.monthKey || null}
        prevMonthLabel={totals.prev?.monthLabel || null}
        summaryActiveCount={totals.latest?.publishersWithSales ?? 0}
        summaryListedCount={totals.latest?.publishersListed ?? 0}
        sheets={sheets}
        insights={insights}
        fxRates={fxRates}
        customEmails={customEmails}
        onInspectPublisher={onInspectPublisher}
        onOpenOutreach={onOpenOutreach}
      />
    </div>
  );
};
