import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Mail,
  MousePointerClick,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { OutreachRecord, PublisherInsight } from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';

interface PublisherDetailViewProps {
  publisher: PublisherInsight;
  allPublishers: PublisherInsight[];
  outreachRecord?: OutreachRecord;
  customEmail?: string;
  onBack: () => void;
  onSelectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
}

type RangeFilter = 'all' | '2m' | '3m' | '6m' | string;
type ActivityFilter = 'all' | 'active_sales' | 'zero_sales' | 'has_clicks';
type ChartMode = 'sales_clicks' | 'cr' | 'commission';

export const PublisherDetailView: React.FC<PublisherDetailViewProps> = ({
  publisher,
  allPublishers,
  outreachRecord,
  customEmail,
  onBack,
  onSelectPublisher,
  onOpenOutreach,
}) => {
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [chartMode, setChartMode] = useState<ChartMode>('sales_clicks');

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(publisher.history.map((h) => h.monthKey.slice(0, 4)))
    ).sort();
  }, [publisher.history]);

  const cur = publisher.currency || '$';

  // Build chronological rows with MoM deltas computed over the full history first
  const enrichedHistory = useMemo(() => {
    let peakRev = 0;
    let peakClicks = 0;
    for (const h of publisher.history) {
      if (h.revenue > peakRev) peakRev = h.revenue;
      if (h.clicks > peakClicks) peakClicks = h.clicks;
    }

    return publisher.history.map((point, idx) => {
      const prev = idx > 0 ? publisher.history[idx - 1] : null;
      const salesDelta = prev ? point.revenue - prev.revenue : null;
      const salesDeltaPct =
        prev && prev.revenue > 0
          ? Number((((point.revenue - prev.revenue) / prev.revenue) * 100).toFixed(1))
          : null;
      const clicksDelta = prev ? point.clicks - prev.clicks : null;
      const clicksDeltaPct =
        prev && prev.clicks > 0
          ? Number((((point.clicks - prev.clicks) / prev.clicks) * 100).toFixed(1))
          : null;
      const aov = point.transactions > 0 ? point.revenue / point.transactions : 0;

      return {
        ...point,
        salesDelta,
        salesDeltaPct,
        clicksDelta,
        clicksDeltaPct,
        aov,
        isPeak: peakRev > 0 && point.revenue === peakRev,
        isPeakClicks: peakClicks > 0 && point.clicks === peakClicks,
      };
    });
  }, [publisher.history]);

  // Apply detail-level filters
  const filteredRows = useMemo(() => {
    let rows = enrichedHistory;
    if (yearFilter !== 'all') {
      rows = rows.filter((r) => r.monthKey.startsWith(`${yearFilter}-`));
    }
    if (rangeFilter === '2m') {
      rows = rows.slice(-2);
    } else if (rangeFilter === '3m') {
      rows = rows.slice(-3);
    } else if (rangeFilter === '6m') {
      rows = rows.slice(-6);
    } else if (rangeFilter !== 'all') {
      rows = rows.filter((r) => r.monthKey === rangeFilter);
    }

    if (activityFilter === 'active_sales') {
      rows = rows.filter((r) => r.revenue > 0 || r.transactions > 0);
    } else if (activityFilter === 'zero_sales') {
      rows = rows.filter((r) => r.revenue === 0 && r.transactions === 0);
    } else if (activityFilter === 'has_clicks') {
      rows = rows.filter((r) => r.clicks > 0);
    }

    return rows;
  }, [enrichedHistory, yearFilter, rangeFilter, activityFilter]);

  const summary = useMemo(() => {
    const totalSales = filteredRows.reduce((a, r) => a + r.revenue, 0);
    const totalCommission = filteredRows.reduce((a, r) => a + r.commission, 0);
    const totalClicks = filteredRows.reduce((a, r) => a + r.clicks, 0);
    const totalOrders = filteredRows.reduce((a, r) => a + r.transactions, 0);
    const avgCr = totalClicks > 0 ? (totalOrders / totalClicks) * 100 : 0;
    const avgAov = totalOrders > 0 ? totalSales / totalOrders : 0;
    const avgMonthlySales =
      filteredRows.length > 0 ? totalSales / filteredRows.length : 0;
    const avgMonthlyClicks =
      filteredRows.length > 0 ? totalClicks / filteredRows.length : 0;

    return {
      totalSales,
      totalCommission,
      totalClicks,
      totalOrders,
      avgCr,
      avgAov,
      avgMonthlySales,
      avgMonthlyClicks,
    };
  }, [filteredRows]);

  // Traffic vs Conversion Root-Cause Diagnosis across full history
  const rootCause = useMemo(() => {
    if (enrichedHistory.length < 2) {
      return {
        title: 'Single-month snapshot',
        detail:
          'Only one month is currently tracked for this publisher. Sync additional monthly tabs to compare traffic and conversion changes.',
        tone: 'neutral' as const,
      };
    }

    const latest = enrichedHistory[enrichedHistory.length - 1];
    const prior = enrichedHistory.slice(0, -1);
    const activePrior = prior.filter((p) => p.revenue > 0 || p.clicks > 0);

    if (activePrior.length === 0) {
      return {
        title: 'New or newly active partner',
        detail: `No prior activity recorded before ${latest.monthLabel}. Latest month generated ${formatCurrency(
          latest.revenue,
          cur
        )} from ${formatInt(latest.clicks)} clicks (${latest.conversionRate.toFixed(2)}% CR).`,
        tone: 'good' as const,
      };
    }

    const avgPriorClicks =
      activePrior.reduce((a, p) => a + p.clicks, 0) / activePrior.length;
    const avgPriorRev =
      activePrior.reduce((a, p) => a + p.revenue, 0) / activePrior.length;
    const avgPriorOrders =
      activePrior.reduce((a, p) => a + p.transactions, 0) / activePrior.length;
    const totalPriorClicks = activePrior.reduce((a, p) => a + p.clicks, 0);
    const totalPriorOrders = activePrior.reduce((a, p) => a + p.transactions, 0);
    const avgPriorCr =
      totalPriorClicks > 0 ? (totalPriorOrders / totalPriorClicks) * 100 : 0;

    const clicksPctVsAvg =
      avgPriorClicks > 0
        ? ((latest.clicks - avgPriorClicks) / avgPriorClicks) * 100
        : 0;
    const revPctVsAvg =
      avgPriorRev > 0 ? ((latest.revenue - avgPriorRev) / avgPriorRev) * 100 : 0;
    const crRatio = avgPriorCr > 0 ? latest.conversionRate / avgPriorCr : 1;

    if (latest.clicks === 0 && latest.revenue === 0 && avgPriorClicks >= 20) {
      return {
        title: 'Complete Traffic Stop (0 Clicks & 0 Sales)',
        detail: `Clicks dropped from an average of ${formatInt(
          avgPriorClicks
        )}/mo to 0 in ${latest.monthLabel}. This partner likely removed your links, paused placement, or changed affiliate network.`,
        tone: 'danger' as const,
      };
    }

    if (revPctVsAvg <= -25) {
      if (clicksPctVsAvg <= -35 && crRatio >= 0.75) {
        return {
          title: 'Primary Cause: Traffic / Click Drop',
          detail: `Click volume fell ${Math.abs(clicksPctVsAvg).toFixed(
            0
          )}% vs prior active months (${formatInt(avgPriorClicks)} -> ${formatInt(
            latest.clicks
          )} clicks), while conversion rate held steady (${avgPriorCr.toFixed(
            2
          )}% -> ${latest.conversionRate.toFixed(
            2
          )}%). Focus outreach on restoring homepage, article, or newsletter placement.`,
          tone: 'warn' as const,
        };
      }
      if (clicksPctVsAvg > -25 && crRatio < 0.7) {
        return {
          title: 'Primary Cause: Conversion Rate (CR %) Drop',
          detail: `Click traffic held steady (${formatInt(
            latest.clicks
          )} clicks vs ${formatInt(
            avgPriorClicks
          )} avg), but conversion rate fell from ${avgPriorCr.toFixed(
            2
          )}% to ${latest.conversionRate.toFixed(
            2
          )}% (${formatInt(avgPriorOrders)} -> ${formatInt(
            latest.transactions
          )} orders). Check for expired coupon codes, broken deeplinks, or landing-page mismatch.`,
          tone: 'warn' as const,
        };
      }
      return {
        title: 'Combined Traffic & Conversion Decline',
        detail: `Both clicks (${formatInt(avgPriorClicks)} -> ${formatInt(
          latest.clicks
        )}, ${clicksPctVsAvg.toFixed(0)}%) and conversion rate (${avgPriorCr.toFixed(
          2
        )}% -> ${latest.conversionRate.toFixed(
          2
        )}%) declined in ${latest.monthLabel}. Audit tracking links and offer a fresh exclusive promo.`,
        tone: 'danger' as const,
      };
    }

    if (latest.clicks >= 100 && latest.revenue === 0) {
      return {
        title: 'High Clicks Without Conversions',
        detail: `${formatInt(latest.clicks)} clicks sent in ${
          latest.monthLabel
        } with 0 sales. Verify tracking parameters, stock availability, and promo code validity.`,
        tone: 'warn' as const,
      };
    }

    return {
      title: 'Healthy Traffic & Conversion Balance',
      detail: `${latest.monthLabel} drove ${formatCurrency(
        latest.revenue,
        cur
      )} across ${formatInt(latest.clicks)} clicks and ${formatInt(
        latest.transactions
      )} orders (${latest.conversionRate.toFixed(2)}% CR).`,
      tone: 'good' as const,
    };
  }, [enrichedHistory, cur]);

  const maxChartSales = Math.max(1, ...filteredRows.map((r) => r.revenue));
  const maxChartClicks = Math.max(1, ...filteredRows.map((r) => r.clicks));
  const maxChartCr = Math.max(0.1, ...filteredRows.map((r) => r.conversionRate));
  const maxChartComm = Math.max(1, ...filteredRows.map((r) => r.commission));

  const handleExportCsv = () => {
    const headers = [
      'Publisher Name',
      'Publisher ID',
      'Network',
      'Region',
      'Joining Month',
      'Month',
      'Brand Sales',
      'Sales MoM %',
      'Clicks',
      'Clicks MoM %',
      'Orders',
      'CR %',
      'AOV',
      'Commission',
      'Email',
    ];
    const resolvedEmail = customEmail || publisher.email || '';
    const csvRows = filteredRows.map((r) => [
      publisher.publisherName,
      publisher.publisherId || '',
      publisher.network,
      publisher.region,
      publisher.joiningMonth || publisher.joinDate || '',
      r.monthLabel,
      r.revenue.toFixed(2),
      r.salesDeltaPct !== null ? `${r.salesDeltaPct}%` : '',
      String(r.clicks),
      r.clicksDeltaPct !== null ? `${r.clicksDeltaPct}%` : '',
      String(r.transactions),
      `${r.conversionRate.toFixed(2)}%`,
      r.aov.toFixed(2),
      r.commission.toFixed(2),
      resolvedEmail,
    ]);
    const csv = [headers, ...csvRows]
      .map((row) =>
        row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${publisher.publisherName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-monthly-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Profile Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Queue
            </button>
            <span className="text-xs text-slate-500">
              {publisher.network} {publisher.region} · {publisher.sheetName}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-bold text-slate-900 truncate">
              {publisher.publisherName}
            </h1>
            {publisher.publisherId && (
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                ID {publisher.publisherId}
              </span>
            )}
            {(publisher.joiningMonth || publisher.joinDate) && (
              <span className="text-xs text-slate-600">
                Joined{' '}
                <strong className="font-medium text-slate-800">
                  {publisher.joiningMonth || publisher.joinDate}
                </strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            {publisher.mediaType && <span>{publisher.mediaType}</span>}
            {publisher.country && <span>· {publisher.country}</span>}
            {publisher.email && (
              <span className="text-slate-700 font-medium">
                · {publisher.email}
              </span>
            )}
            {outreachRecord && (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                · <CheckCircle2 className="w-3.5 h-3.5" /> Contacted{' '}
                {new Date(outreachRecord.contactedAt).toLocaleDateString()}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Quick switch publisher"
            value={publisher.uid}
            onChange={(e) => {
              const target = allPublishers.find((p) => p.uid === e.target.value);
              if (target) onSelectPublisher(target);
            }}
            className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 max-w-[220px] truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {allPublishers.slice(0, 100).map((p) => (
              <option key={p.uid} value={p.uid}>
                {p.publisherName} ({p.network} {p.region})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => onOpenOutreach(publisher)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            Draft Outreach Email
          </button>
        </div>
      </div>

      {/* Root-Cause Diagnostic Card (Traffic vs Conversion Rate) */}
      <div
        className={`border rounded-xl p-4 flex items-start gap-3 ${
          rootCause.tone === 'danger'
            ? 'bg-red-50 border-red-200 text-red-950'
            : rootCause.tone === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : rootCause.tone === 'good'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-slate-50 border-slate-200 text-slate-900'
        }`}
      >
        <div className="mt-0.5 shrink-0">
          {rootCause.tone === 'danger' ? (
            <TrendingDown className="w-5 h-5 text-red-600" />
          ) : rootCause.tone === 'warn' ? (
            <MousePointerClick className="w-5 h-5 text-amber-700" />
          ) : rootCause.tone === 'good' ? (
            <TrendingUp className="w-5 h-5 text-emerald-700" />
          ) : (
            <Activity className="w-5 h-5 text-slate-600" />
          )}
        </div>
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-sm">{rootCause.title}</div>
          <p className="leading-relaxed opacity-90">{rootCause.detail}</p>
        </div>
      </div>

      {/* Publisher Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {availableYears.length > 0 && (
            <select
              aria-label="Filter publisher by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Years ({availableYears.length})</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter publisher months range"
            value={rangeFilter}
            onChange={(e) => setRangeFilter(e.target.value)}
            className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">
              All Tracked Months ({enrichedHistory.length})
            </option>
            <option value="2m">Last 2 Months</option>
            <option value="3m">Last 3 Months</option>
            <option value="6m">Last 6 Months</option>
            {enrichedHistory.map((m) => (
              <option key={m.monthKey} value={m.monthKey}>
                Only: {m.monthLabel}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by monthly activity"
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value as ActivityFilter)}
            className="h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Activity States</option>
            <option value="active_sales">Months with Sales (&gt; 0)</option>
            <option value="zero_sales">Zero-Sales Months Only</option>
            <option value="has_clicks">Months with Clicks (&gt; 0)</option>
          </select>

          {(yearFilter !== 'all' ||
            rangeFilter !== 'all' ||
            activityFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setYearFilter('all');
                setRangeFilter('all');
                setActivityFilter('all');
              }}
              className="h-9 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setChartMode('sales_clicks')}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              chartMode === 'sales_clicks'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sales &amp; Clicks
          </button>
          <button
            type="button"
            onClick={() => setChartMode('cr')}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              chartMode === 'cr'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Conversion Rate %
          </button>
          <button
            type="button"
            onClick={() => setChartMode('commission')}
            className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
              chartMode === 'commission'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Commission
          </button>
        </div>
      </div>

      {/* 4 Publisher KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Brand Sales ({filteredRows.length} mo)
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(summary.totalSales, cur)}
            </span>
            {publisher.momChangePct !== null && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-mono font-medium tabular-nums ${
                  publisher.momChangePct >= 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {publisher.momChangePct >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {publisher.momChangePct >= 0 ? '+' : ''}
                {publisher.momChangePct.toFixed(1)}% MoM
              </span>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Peak:{' '}
            <strong className="font-mono tabular-nums text-slate-700">
              {formatCurrency(publisher.peakRevenue, cur)}
            </strong>{' '}
            ({publisher.peakMonthLabel})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Total Click Traffic
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatInt(summary.totalClicks)}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {formatInt(summary.avgMonthlyClicks)}/mo avg
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Latest ({publisher.latestMonthLabel}):{' '}
            <strong className="font-mono tabular-nums text-slate-700">
              {formatInt(publisher.latestClicks)} clk
            </strong>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Orders &amp; Conversion Rate
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatInt(summary.totalOrders)}
            </span>
            <span className="text-xs font-mono text-slate-700 font-medium tabular-nums">
              {summary.avgCr.toFixed(2)}% CR
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Avg Order Value:{' '}
            <strong className="font-mono tabular-nums text-slate-700">
              {formatCurrency(summary.avgAov, cur)}
            </strong>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Publisher Commission (Payout)
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(summary.totalCommission, cur)}
            </span>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {summary.totalSales > 0
                ? `${((summary.totalCommission / summary.totalSales) * 100).toFixed(1)}% of sales`
                : '—'}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Avg Monthly Sales:{' '}
            <strong className="font-mono tabular-nums text-slate-700">
              {formatCurrency(summary.avgMonthlySales, cur)}
            </strong>
          </div>
        </div>
      </div>

      {/* Dual Visual Chart: Sales vs Clicks side by side */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {chartMode === 'sales_clicks'
                ? 'Monthly Sales vs. Click Traffic Comparison'
                : chartMode === 'cr'
                  ? 'Monthly Conversion Rate (CR %)'
                  : 'Monthly Publisher Commission Payout'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare sales bars against click volume per month to spot traffic
              drops vs. conversion drops
            </p>
          </div>
          {chartMode === 'sales_clicks' && (
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 inline-block" />
                Brand Sales ({cur})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
                Clicks (Traffic)
              </span>
            </div>
          )}
        </div>

        {filteredRows.length === 0 ? (
          <div className="h-52 flex items-center justify-center text-sm text-slate-500">
            No months match the selected activity/range filter.
          </div>
        ) : (
          <div className="pt-6 overflow-x-auto">
            <div className="h-56 min-w-[540px] flex items-end gap-3 px-2">
              {filteredRows.map((r) => {
                const salesPct = (r.revenue / maxChartSales) * 100;
                const clicksPct = (r.clicks / maxChartClicks) * 100;
                const crPct = (r.conversionRate / maxChartCr) * 100;
                const commPct = (r.commission / maxChartComm) * 100;

                return (
                  <div
                    key={r.monthKey}
                    className="flex-1 flex flex-col items-center h-full justify-end"
                  >
                    <div className="text-[10px] font-mono tabular-nums text-slate-600 mb-1.5 text-center leading-tight">
                      {chartMode === 'sales_clicks' ? (
                        <>
                          <div className="font-semibold text-slate-900">
                            {formatCurrency(r.revenue, cur, true)}
                          </div>
                          <div className="text-amber-700">
                            {formatInt(r.clicks)} clk
                          </div>
                        </>
                      ) : chartMode === 'cr' ? (
                        <div className="font-semibold text-emerald-700">
                          {r.conversionRate.toFixed(2)}%
                        </div>
                      ) : (
                        <div className="font-semibold text-slate-900">
                          {formatCurrency(r.commission, cur, true)}
                        </div>
                      )}
                    </div>

                    <div className="w-full max-w-[60px] flex-1 flex items-end justify-center gap-1">
                      {chartMode === 'sales_clicks' ? (
                        <>
                          <div
                            title={`${r.monthLabel} Sales: ${formatCurrency(r.revenue, cur)}`}
                            className="flex-1 bg-blue-700 rounded-t-sm transition-all"
                            style={{
                              height: `${r.revenue > 0 ? Math.max(4, salesPct) : 2}%`,
                              opacity: r.revenue > 0 ? 1 : 0.2,
                            }}
                          />
                          <div
                            title={`${r.monthLabel} Clicks: ${formatInt(r.clicks)}`}
                            className="flex-1 bg-amber-500 rounded-t-sm transition-all"
                            style={{
                              height: `${r.clicks > 0 ? Math.max(4, clicksPct) : 2}%`,
                              opacity: r.clicks > 0 ? 1 : 0.2,
                            }}
                          />
                        </>
                      ) : chartMode === 'cr' ? (
                        <div
                          title={`${r.monthLabel} CR: ${r.conversionRate.toFixed(2)}%`}
                          className="w-8 bg-emerald-600 rounded-t-sm"
                          style={{
                            height: `${r.conversionRate > 0 ? Math.max(4, crPct) : 2}%`,
                            opacity: r.conversionRate > 0 ? 1 : 0.2,
                          }}
                        />
                      ) : (
                        <div
                          title={`${r.monthLabel} Commission: ${formatCurrency(r.commission, cur)}`}
                          className="w-8 bg-slate-700 rounded-t-sm"
                          style={{
                            height: `${r.commission > 0 ? Math.max(4, commPct) : 2}%`,
                            opacity: r.commission > 0 ? 1 : 0.2,
                          }}
                        />
                      )}
                    </div>

                    <div className="mt-2 text-[11px] font-medium text-slate-700 text-center truncate w-full">
                      {r.monthLabel.replace(/^(\w{3})\w+\s+(\d{4})$/, '$1 $2')}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500">
                      {r.conversionRate.toFixed(1)}% CR
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Complete Month-by-Month Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Complete Month-by-Month Breakdown
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every month&apos;s Sales, Clicks, Orders, Conversion Rate, AOV,
              and MoM changes for {publisher.publisherName}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filteredRows.length} month(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Month</th>
                <th className="py-2.5 px-3 text-right">Brand Sales</th>
                <th className="py-2.5 px-3 text-right">Sales MoM Δ</th>
                <th className="py-2.5 px-3 text-right">Clicks (Traffic)</th>
                <th className="py-2.5 px-3 text-right">Clicks MoM Δ</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th className="py-2.5 px-3 text-right">CR %</th>
                <th className="py-2.5 px-3 text-right">AOV</th>
                <th className="py-2.5 px-3 text-right">Pub Payout</th>
                <th className="py-2.5 px-4 text-right">Month Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No monthly rows match the selected filters.
                  </td>
                </tr>
              ) : (
                <>
                  {filteredRows.map((r) => (
                    <tr
                      key={r.monthKey}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {r.monthLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(r.revenue, cur)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {r.salesDeltaPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              r.salesDeltaPct >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-600 font-medium'
                            }
                          >
                            {r.salesDeltaPct >= 0 ? '+' : ''}
                            {r.salesDeltaPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatInt(r.clicks)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {r.clicksDeltaPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              r.clicksDeltaPct >= 0
                                ? 'text-emerald-700'
                                : 'text-amber-700 font-medium'
                            }
                          >
                            {r.clicksDeltaPct >= 0 ? '+' : ''}
                            {r.clicksDeltaPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatInt(r.transactions)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {r.conversionRate.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {r.transactions > 0 ? formatCurrency(r.aov, cur) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(r.commission, cur)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {r.isPeak ? (
                          <span className="text-blue-700 font-medium">
                            Peak Month
                          </span>
                        ) : r.isNew ? (
                          <span className="text-emerald-700 font-medium">
                            New
                          </span>
                        ) : r.revenue === 0 && r.clicks === 0 ? (
                          <span className="text-slate-400">Inactive</span>
                        ) : r.revenue === 0 ? (
                          <span className="text-red-600 font-medium">
                            Zero Sales
                          </span>
                        ) : (
                          <span className="text-slate-600">Active</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-xs">
                    <td className="py-3 px-4 text-slate-900">TOTAL / AVG</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(summary.totalSales, cur)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400">
                      —
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(summary.totalClicks)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400">
                      —
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(summary.totalOrders)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {summary.avgCr.toFixed(2)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {summary.totalOrders > 0
                        ? formatCurrency(summary.avgAov, cur)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(summary.totalCommission, cur)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500">—</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
