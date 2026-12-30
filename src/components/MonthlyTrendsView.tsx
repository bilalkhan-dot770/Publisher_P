import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search, X } from 'lucide-react';
import { FxRatesConfig, LinkedSheet, MonthlySummaryRow } from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import {
  compareNullableNumber,
  compareNullableString,
  formatDisplayDate,
  parseDateToTimestamp,
  parseMonthToKey,
} from '../utils/dateFormat';
import { DEFAULT_FX_RATES, getRateToUsd } from './UsdSummaryView';
import {
  MonthlyNewPublishersGroup,
  NewJoinedPublisher,
} from '../utils/newPublishers';

interface MonthlyTrendsViewProps {
  sheets: LinkedSheet[];
  allYearSheets?: LinkedSheet[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
  joinedPublishersData?: {
    allJoined: NewJoinedPublisher[];
    byMonth: MonthlyNewPublishersGroup[];
    countByMonth: Map<string, number>;
  };
  customEmails?: Record<string, string>;
  /** FX rates used to convert every sheet's money figures to USD. When
      omitted, the app's default rates are used. */
  fxRates?: FxRatesConfig;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// Money figures are converted to USD per sheet currency before summing,
// so this page agrees with the Events page and the USD Sales tab (which
// both convert with the same rates). Summing raw local amounts used to mix
// EUR + USD + GBP etc. into one meaningless total.
function aggregateSummary(
  sheets: LinkedSheet[],
  fxRates: FxRatesConfig
): MonthlySummaryRow[] {
  const map = new Map<string, MonthlySummaryRow>();
  for (const s of sheets) {
    const rate = getRateToUsd(s.currency, fxRates);
    for (const r of s.summaryRows) {
      const cur = map.get(r.monthKey);
      if (!cur) {
        map.set(r.monthKey, {
          ...r,
          totalRevenue: r.totalRevenue * rate,
          totalCommission: r.totalCommission * rate,
          newPublishersRevenue: r.newPublishersRevenue * rate,
          oldPublishersRevenue: r.oldPublishersRevenue * rate,
        });
      } else {
        cur.totalRevenue += r.totalRevenue * rate;
        cur.totalCommission += r.totalCommission * rate;
        cur.totalClicks += r.totalClicks;
        cur.transactions += r.transactions;
        cur.publishersListed += r.publishersListed;
        cur.publishersWithSales += r.publishersWithSales;
        cur.newPublishersRevenue += r.newPublishersRevenue * rate;
        cur.oldPublishersRevenue += r.oldPublishersRevenue * rate;
        cur.newPublishersWithSales += r.newPublishersWithSales;
        cur.oldPublishersWithSales += r.oldPublishersWithSales;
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
}

export const MonthlyTrendsView: React.FC<MonthlyTrendsViewProps> = ({
  sheets,
  allYearSheets,
  selectedMonth,
  onChangeMonth,
  joinedPublishersData,
  customEmails = {},
  fxRates = DEFAULT_FX_RATES,
}) => {
  // All aggregated money on this page is USD (see aggregateSummary).
  const currency = '$';
  const [joinMonthFilter, setJoinMonthFilter] = useState<string>('all');
  const [joinSearch, setJoinSearch] = useState<string>('');
  const [joinSortField, setJoinSortField] = useState<
    | 'publisherName'
    | 'joinDate'
    | 'joiningMonthKey'
    | 'networkRegion'
    | 'joiningMonthRevenue'
    | 'totalRevenue'
    | 'totalClicks'
    | null
  >(null);
  const [joinSortDir, setJoinSortDir] = useState<'asc' | 'desc'>('desc');

  const rows = useMemo(
    () => aggregateSummary(sheets, fxRates),
    [sheets, fxRates]
  );
  const fullYearRows = useMemo(
    () => aggregateSummary(allYearSheets || sheets, fxRates),
    [allYearSheets, sheets, fxRates]
  );

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(fullYearRows.map((r) => r.monthKey.slice(0, 4)))
    ).sort();
  }, [fullYearRows]);

  const [baseYear, setBaseYear] = useState<string>('');
  const [compareYear, setCompareYear] = useState<string>('');

  useEffect(() => {
    if (availableYears.length === 0) return;
    if (availableYears.length >= 2) {
      const latestY = availableYears[availableYears.length - 1];
      const prevY = availableYears[availableYears.length - 2];
      if (!compareYear || !availableYears.includes(compareYear)) {
        setCompareYear(latestY);
      }
      if (!baseYear || !availableYears.includes(baseYear)) {
        setBaseYear(prevY);
      }
    } else {
      setCompareYear(availableYears[0]);
      setBaseYear(String(Number(availableYears[0]) - 1));
    }
  }, [availableYears, baseYear, compareYear]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        totalRevenue: acc.totalRevenue + r.totalRevenue,
        totalCommission: acc.totalCommission + r.totalCommission,
        totalClicks: acc.totalClicks + r.totalClicks,
        transactions: acc.transactions + r.transactions,
        publishersListed: acc.publishersListed + r.publishersListed,
        publishersWithSales: acc.publishersWithSales + r.publishersWithSales,
        newPublishersRevenue: acc.newPublishersRevenue + r.newPublishersRevenue,
        oldPublishersRevenue: acc.oldPublishersRevenue + r.oldPublishersRevenue,
        newPublishersWithSales:
          acc.newPublishersWithSales + r.newPublishersWithSales,
        oldPublishersWithSales:
          acc.oldPublishersWithSales + r.oldPublishersWithSales,
      }),
      {
        totalRevenue: 0,
        totalCommission: 0,
        totalClicks: 0,
        transactions: 0,
        publishersListed: 0,
        publishersWithSales: 0,
        newPublishersRevenue: 0,
        oldPublishersRevenue: 0,
        newPublishersWithSales: 0,
        oldPublishersWithSales: 0,
      }
    );
  }, [rows]);

  const focusedRow = useMemo(() => {
    if (selectedMonth === 'all') return null;
    return rows.find((r) => r.monthKey === selectedMonth) || null;
  }, [rows, selectedMonth]);

  // Build 12-month YoY matrix (Last Year vs This Year)
  const yoyMatrix = useMemo(() => {
    const byKey = new Map(fullYearRows.map((r) => [r.monthKey, r]));
    return MONTH_NAMES.map((name, idx) => {
      const mm = String(idx + 1).padStart(2, '0');
      const baseRow = baseYear ? byKey.get(`${baseYear}-${mm}`) : undefined;
      const cmpRow = compareYear
        ? byKey.get(`${compareYear}-${mm}`)
        : undefined;
      const baseRev = baseRow?.totalRevenue ?? null;
      const cmpRev = cmpRow?.totalRevenue ?? null;
      const yoyRevPct =
        baseRev !== null && baseRev > 0 && cmpRev !== null
          ? Number((((cmpRev - baseRev) / baseRev) * 100).toFixed(1))
          : null;
      const baseClicks = baseRow?.totalClicks ?? null;
      const cmpClicks = cmpRow?.totalClicks ?? null;
      const yoyClicksPct =
        baseClicks !== null && baseClicks > 0 && cmpClicks !== null
          ? Number((((cmpClicks - baseClicks) / baseClicks) * 100).toFixed(1))
          : null;
      return {
        mm,
        monthName: name,
        baseRow,
        cmpRow,
        yoyRevPct,
        yoyClicksPct,
      };
    }).filter((item) => item.baseRow || item.cmpRow);
  }, [fullYearRows, baseYear, compareYear]);

  const yoyTotals = useMemo(() => {
    let baseRev = 0;
    let cmpRev = 0;
    let baseClicks = 0;
    let cmpClicks = 0;
    let baseOrders = 0;
    let cmpOrders = 0;
    let baseMonths = 0;
    let cmpMonths = 0;
    for (const r of yoyMatrix) {
      if (r.baseRow) {
        baseMonths += 1;
        baseRev += r.baseRow.totalRevenue;
        baseClicks += r.baseRow.totalClicks;
        baseOrders += r.baseRow.transactions;
      }
      if (r.cmpRow) {
        cmpMonths += 1;
        cmpRev += r.cmpRow.totalRevenue;
        cmpClicks += r.cmpRow.totalClicks;
        cmpOrders += r.cmpRow.transactions;
      }
    }
    // The TOTAL YoY % only means something when both years cover the same
    // months. When one year is partial (e.g. 2025 has November only), the
    // totals compare a full year against one month — hide the % and say so
    // plainly instead of showing a huge misleading number. Per-month YoY
    // rows above are unaffected (they stay like-for-like).
    const yoyPartial = baseMonths !== cmpMonths;
    const yoyRevPct =
      !yoyPartial && baseRev > 0
        ? Number((((cmpRev - baseRev) / baseRev) * 100).toFixed(1))
        : null;
    const yoyClicksPct =
      !yoyPartial && baseClicks > 0
        ? Number((((cmpClicks - baseClicks) / baseClicks) * 100).toFixed(1))
        : null;
    return {
      baseRev,
      cmpRev,
      baseClicks,
      cmpClicks,
      baseOrders,
      cmpOrders,
      yoyRevPct,
      yoyClicksPct,
      yoyPartial,
      baseMonths,
      cmpMonths,
    };
  }, [yoyMatrix]);

  const hasTwoYears = availableYears.length >= 2;

  const totalNewJoinedInMatrix = useMemo(() => {
    if (!joinedPublishersData) return 0;
    return rows.reduce(
      (acc, r) => acc + (joinedPublishersData.countByMonth.get(r.monthKey) || 0),
      0
    );
  }, [rows, joinedPublishersData]);

  const effectiveJoinMonth = useMemo(() => {
    if (!joinedPublishersData) return 'all';
    if (
      selectedMonth !== 'all' &&
      joinedPublishersData.byMonth.some((g) => g.monthKey === selectedMonth)
    ) {
      return selectedMonth;
    }
    if (
      joinMonthFilter !== 'all' &&
      joinedPublishersData.byMonth.some((g) => g.monthKey === joinMonthFilter)
    ) {
      return joinMonthFilter;
    }
    return 'all';
  }, [joinedPublishersData, selectedMonth, joinMonthFilter]);

  const toggleJoinSort = (
    field:
      | 'publisherName'
      | 'joinDate'
      | 'joiningMonthKey'
      | 'networkRegion'
      | 'joiningMonthRevenue'
      | 'totalRevenue'
      | 'totalClicks'
  ) => {
    if (joinSortField !== field) {
      setJoinSortField(field);
      setJoinSortDir(
        field === 'publisherName' || field === 'networkRegion' ? 'asc' : 'desc'
      );
    } else if (
      (field === 'publisherName' || field === 'networkRegion') &&
      joinSortDir === 'asc'
    ) {
      setJoinSortDir('desc');
    } else if (
      field !== 'publisherName' &&
      field !== 'networkRegion' &&
      joinSortDir === 'desc'
    ) {
      setJoinSortDir('asc');
    } else {
      setJoinSortField(null);
    }
  };

  const renderJoinSortIcon = (
    field:
      | 'publisherName'
      | 'joinDate'
      | 'joiningMonthKey'
      | 'networkRegion'
      | 'joiningMonthRevenue'
      | 'totalRevenue'
      | 'totalClicks'
  ) => {
    if (joinSortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return joinSortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const displayedJoinedPublishers = useMemo(() => {
    if (!joinedPublishersData) return [];
    const q = joinSearch.trim().toLowerCase();
    let list =
      effectiveJoinMonth === 'all'
        ? joinedPublishersData.allJoined
        : joinedPublishersData.allJoined.filter(
            (p) => p.joiningMonthKey === effectiveJoinMonth
          );
    if (q) {
      list = list.filter(
        (p) =>
          p.publisherName.toLowerCase().includes(q) ||
          (p.publisherId && p.publisherId.toLowerCase().includes(q)) ||
          (p.joinDate && p.joinDate.toLowerCase().includes(q)) ||
          p.joiningMonthLabel.toLowerCase().includes(q) ||
          p.network.toLowerCase().includes(q) ||
          p.region.toLowerCase().includes(q)
      );
    }
    if (!joinSortField) return list;
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (joinSortField === 'publisherName') {
        cmp = compareNullableString(a.publisherName, b.publisherName, joinSortDir);
      } else if (joinSortField === 'networkRegion') {
        cmp = compareNullableString(
          `${a.network} ${a.region}`,
          `${b.network} ${b.region}`,
          joinSortDir
        );
      } else if (joinSortField === 'joinDate') {
        cmp = compareNullableNumber(
          parseDateToTimestamp(a.joinDate, a.joiningMonthKey),
          parseDateToTimestamp(b.joinDate, b.joiningMonthKey),
          joinSortDir
        );
      } else if (joinSortField === 'joiningMonthKey') {
        cmp = compareNullableString(
          a.joiningMonthKey || parseMonthToKey(a.joinDate || a.joiningMonthLabel),
          b.joiningMonthKey || parseMonthToKey(b.joinDate || b.joiningMonthLabel),
          joinSortDir
        );
        if (cmp === 0) {
          cmp = compareNullableNumber(
            parseDateToTimestamp(a.joinDate, a.joiningMonthKey),
            parseDateToTimestamp(b.joinDate, b.joiningMonthKey),
            joinSortDir
          );
        }
      } else if (joinSortField === 'joiningMonthRevenue') {
        cmp = compareNullableNumber(
          a.joiningMonthRevenue,
          b.joiningMonthRevenue,
          joinSortDir
        );
      } else if (joinSortField === 'totalRevenue') {
        cmp = compareNullableNumber(a.totalRevenue, b.totalRevenue, joinSortDir);
      } else if (joinSortField === 'totalClicks') {
        cmp = compareNullableNumber(a.totalClicks, b.totalClicks, joinSortDir);
      }
      if (cmp !== 0) return cmp;
      return compareNullableString(a.publisherName, b.publisherName, 'asc');
    });
  }, [joinedPublishersData, effectiveJoinMonth, joinSearch, joinSortField, joinSortDir]);

  const handleExportJoinedCsv = () => {
    if (!joinedPublishersData || displayedJoinedPublishers.length === 0) return;
    const headers = [
      'Publisher Name',
      'Publisher ID',
      'Date of Joining',
      'Joining Month',
      'Network',
      'Region',
      'Joining Month Sales',
      'Total Sales',
      'Total Clicks',
      'Email',
    ];
    const csvRows = displayedJoinedPublishers.map((p) => [
      p.publisherName,
      p.publisherId || '',
      p.joinDate || p.joiningMonthLabel,
      p.joiningMonthLabel,
      p.network,
      p.region,
      p.joiningMonthRevenue.toFixed(2),
      p.totalRevenue.toFixed(2),
      String(Math.round(p.totalClicks)),
      customEmails[p.uid] || p.email || '',
    ]);
    const csvContent = [headers, ...csvRows]
      .map((r) =>
        r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `new-joined-publishers-${effectiveJoinMonth}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {focusedRow && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <div>
              <div className="text-blue-700 font-medium">Focused Month</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5">
                {focusedRow.monthLabel}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Sales (Revenue)</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {formatCurrency(focusedRow.totalRevenue, currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Pub Payout</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {formatCurrency(focusedRow.totalCommission, currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Orders / Clicks</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {formatInt(focusedRow.transactions)} /{' '}
                {formatInt(focusedRow.totalClicks)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChangeMonth('all')}
            className="px-3 py-1.5 text-xs font-medium text-blue-800 bg-white border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
          >
            Show All Months
          </button>
        </div>
      )}

      {/* Monthly Matrix Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monthly Publisher Summary Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Combined month-over-month totals across {sheets.length} selected
              tracker sheet(s) · All money in USD · Click any month row to focus
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {rows.length} month(s) tracked
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Month</th>
                <th className="py-2.5 px-3 text-right">Sales (USD)</th>
                <th
                  className="py-2.5 px-3 text-right"
                  title="Commission fee paid to partners"
                >
                  Partner Payout
                </th>
                <th className="py-2.5 px-3 text-right">Clicks</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th
                  className="py-2.5 px-3 text-right"
                  title="Out of 100 clicks, how many turned into orders"
                >
                  Buy Rate
                </th>
                <th className="py-2.5 px-3 text-right">Listed</th>
                <th className="py-2.5 px-3 text-right">Made Sales</th>
                <th className="py-2.5 px-3 text-right text-blue-700">
                  New Joined
                </th>
                <th className="py-2.5 px-3 text-right">New Sales</th>
                <th className="py-2.5 px-3 text-right">Returning Sales</th>
                <th className="py-2.5 px-3 text-right">New %</th>
                <th
                  className="py-2.5 px-4 text-right"
                  title="Change compared to the month before"
                >
                  vs Last Mo
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={13}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    No monthly summary records found for the active filters.
                  </td>
                </tr>
              ) : (
                <>
                  {rows.map((r) => {
                    const cr =
                      r.totalClicks > 0
                        ? ((r.transactions / r.totalClicks) * 100).toFixed(2)
                        : '0.00';
                    const isSelected = selectedMonth === r.monthKey;
                    return (
                      <tr
                        key={r.monthKey}
                        onClick={() =>
                          onChangeMonth(isSelected ? 'all' : r.monthKey)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/80 hover:bg-blue-50'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {r.monthLabel}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatCurrency(r.totalRevenue, currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(r.totalCommission, currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatInt(r.totalClicks)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatInt(r.transactions)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                          {cr}%
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatInt(r.publishersListed)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                          {formatInt(r.publishersWithSales)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                          {formatInt(
                            joinedPublishersData?.countByMonth.get(r.monthKey) ||
                              0
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatCurrency(r.newPublishersRevenue, currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(r.oldPublishersRevenue, currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                          {r.newShareOfRevenue.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {r.revenueChangePct === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span
                              className={
                                r.revenueChangePct >= 0
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-red-600 font-medium'
                              }
                            >
                              {r.revenueChangePct >= 0 ? '+' : ''}
                              {r.revenueChangePct.toFixed(1)}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-xs">
                    <td className="py-3 px-4 text-slate-900">TOTAL</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(totals.totalRevenue, currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(totals.totalCommission, currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(totals.totalClicks)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(totals.transactions)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {totals.totalClicks > 0
                        ? `${((totals.transactions / totals.totalClicks) * 100).toFixed(2)}%`
                        : '0.00%'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatInt(totals.publishersListed)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(totals.publishersWithSales)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {formatInt(totalNewJoinedInMatrix)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(totals.newPublishersRevenue, currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(totals.oldPublishersRevenue, currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {totals.totalRevenue > 0
                        ? `${((totals.newPublishersRevenue / totals.totalRevenue) * 100).toFixed(1)}%`
                        : '0.0%'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      —
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Publishers Joined by Month (Name & ID Roster) */}
      {joinedPublishersData && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  New Publishers Joined by Month (Name &amp; ID)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Monthly breakdown of newly onboarded publishers from every
                  sheet&apos;s Date of Joining column
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={joinSearch}
                    onChange={(e) => setJoinSearch(e.target.value)}
                    placeholder="Search name, ID, region..."
                    className="h-8 pl-8 pr-6 w-44 sm:w-52 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                  {joinSearch && (
                    <button
                      type="button"
                      onClick={() => setJoinSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                  {formatInt(displayedJoinedPublishers.length)} publisher(s)
                </span>
                <button
                  type="button"
                  onClick={handleExportJoinedCsv}
                  disabled={displayedJoinedPublishers.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {joinedPublishersData.byMonth.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setJoinMonthFilter('all');
                    if (selectedMonth !== 'all') onChangeMonth('all');
                  }}
                  className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                    effectiveJoinMonth === 'all'
                      ? 'bg-blue-700 text-white border-blue-700 font-medium'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All Months ({formatInt(joinedPublishersData.allJoined.length)})
                </button>
                {joinedPublishersData.byMonth.map((grp) => (
                  <button
                    key={grp.monthKey}
                    type="button"
                    onClick={() => {
                      setJoinMonthFilter(grp.monthKey);
                      if (selectedMonth !== 'all') onChangeMonth(grp.monthKey);
                    }}
                    className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer font-mono tabular-nums ${
                      effectiveJoinMonth === grp.monthKey
                        ? 'bg-blue-700 text-white border-blue-700 font-medium'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {grp.monthLabel} ({formatInt(grp.count)})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th
                    className="py-2.5 px-4 whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'publisherName'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('publisherName')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'publisherName' ? 'text-blue-700' : ''
                      }`}
                    >
                      Publisher Name
                      {renderJoinSortIcon('publisherName')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Publisher ID</th>
                  <th
                    className="py-2.5 px-3 whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'joinDate'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('joinDate')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'joinDate' ? 'text-blue-700' : ''
                      }`}
                    >
                      Date of Joining
                      {renderJoinSortIcon('joinDate')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'joiningMonthKey'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('joiningMonthKey')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'joiningMonthKey' ? 'text-blue-700' : ''
                      }`}
                    >
                      Joining Month
                      {renderJoinSortIcon('joiningMonthKey')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'networkRegion'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('networkRegion')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'networkRegion' ? 'text-blue-700' : ''
                      }`}
                    >
                      Network &amp; Region
                      {renderJoinSortIcon('networkRegion')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'joiningMonthRevenue'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('joiningMonthRevenue')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'joiningMonthRevenue'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Joining Mo Sales
                      {renderJoinSortIcon('joiningMonthRevenue')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'totalRevenue'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('totalRevenue')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'totalRevenue' ? 'text-blue-700' : ''
                      }`}
                    >
                      Total Sales
                      {renderJoinSortIcon('totalRevenue')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-4 text-right whitespace-nowrap"
                    aria-sort={
                      joinSortField === 'totalClicks'
                        ? joinSortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleJoinSort('totalClicks')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        joinSortField === 'totalClicks' ? 'text-blue-700' : ''
                      }`}
                    >
                      Clicks
                      {renderJoinSortIcon('totalClicks')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {displayedJoinedPublishers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      No newly joined publishers found. Click &ldquo;Re-Sync
                      Sheets Now&rdquo; at the top if Date of Joining columns
                      haven&apos;t been imported yet.
                    </td>
                  </tr>
                ) : (
                  displayedJoinedPublishers.slice(0, 250).map((pub) => (
                    <tr key={pub.uid} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {pub.publisherName}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {pub.publisherId || '—'}
                      </td>
                      <td
                        className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap"
                        title={pub.joinDate || pub.joiningMonthLabel}
                      >
                        {formatDisplayDate(pub.joinDate, pub.joiningMonthLabel)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {pub.joiningMonthLabel}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 font-medium whitespace-nowrap">
                        {pub.network} {pub.region}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(pub.joiningMonthRevenue, pub.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(pub.totalRevenue, pub.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatInt(pub.totalClicks)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {displayedJoinedPublishers.length > 250 && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
              Showing top 250 of {displayedJoinedPublishers.length} newly joined
              publishers. Pick a month button above or Export CSV for the full
              list.
            </div>
          )}
        </div>
      )}

      {/* Year-over-Year (Last Year vs This Year) Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Year-over-Year Comparison (Last Year vs This Year)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare same calendar months across years automatically as new or
              prior year sheets are synced
            </p>
          </div>

          {hasTwoYears && (
            <div className="flex items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Base Year</span>
                <select
                  value={baseYear}
                  onChange={(e) => setBaseYear(e.target.value)}
                  className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 cursor-pointer"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <span className="text-slate-400">vs</span>
              <label className="inline-flex items-center gap-1.5 text-slate-600">
                <span>Compare Year</span>
                <select
                  value={compareYear}
                  onChange={(e) => setCompareYear(e.target.value)}
                  className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 cursor-pointer"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {!hasTwoYears && availableYears.length === 1 && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
            Currently <strong>1 year ({availableYears[0]})</strong> with{' '}
            <strong>{fullYearRows.length} month(s)</strong> is loaded. Add{' '}
            <strong>{Number(availableYears[0]) - 1}</strong> (or{' '}
            {Number(availableYears[0]) + 1}) monthly tabs in your Google Sheet
            and click <strong>Sync Live Sheets</strong> to unlock side-by-side
            Last Year vs This Year comparison.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Month</th>
                <th className="py-2.5 px-3 text-right">
                  {baseYear || 'Last Year'} Sales
                </th>
                <th className="py-2.5 px-3 text-right">
                  {compareYear || 'This Year'} Sales
                </th>
                <th className="py-2.5 px-3 text-right">YoY Sales Δ</th>
                <th className="py-2.5 px-3 text-right">
                  {baseYear || 'Last Year'} Clicks
                </th>
                <th className="py-2.5 px-3 text-right">
                  {compareYear || 'This Year'} Clicks
                </th>
                <th className="py-2.5 px-4 text-right">YoY Clicks Δ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {yoyMatrix.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No yearly summary data available yet.
                  </td>
                </tr>
              ) : (
                <>
                  {yoyMatrix.map((item) => (
                    <tr key={item.mm} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {item.monthName}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {item.baseRow
                          ? formatCurrency(item.baseRow.totalRevenue, currency)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {item.cmpRow
                          ? formatCurrency(item.cmpRow.totalRevenue, currency)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {item.yoyRevPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              item.yoyRevPct >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-600 font-medium'
                            }
                          >
                            {item.yoyRevPct >= 0 ? '+' : ''}
                            {item.yoyRevPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {item.baseRow
                          ? formatInt(item.baseRow.totalClicks)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        {item.cmpRow ? formatInt(item.cmpRow.totalClicks) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {item.yoyClicksPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              item.yoyClicksPct >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-600 font-medium'
                            }
                          >
                            {item.yoyClicksPct >= 0 ? '+' : ''}
                            {item.yoyClicksPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold">
                    <td className="py-3 px-4 text-slate-900">TOTAL</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {yoyTotals.baseRev > 0
                        ? formatCurrency(yoyTotals.baseRev, currency)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(yoyTotals.cmpRev, currency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {yoyTotals.yoyRevPct === null ? (
                        <span className="text-slate-400">
                          {yoyTotals.yoyPartial ? 'partial year' : '—'}
                        </span>
                      ) : (
                        <span
                          className={
                            yoyTotals.yoyRevPct >= 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }
                        >
                          {yoyTotals.yoyRevPct >= 0 ? '+' : ''}
                          {yoyTotals.yoyRevPct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {yoyTotals.baseClicks > 0
                        ? formatInt(yoyTotals.baseClicks)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatInt(yoyTotals.cmpClicks)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {yoyTotals.yoyClicksPct === null ? (
                        <span className="text-slate-400">
                          {yoyTotals.yoyPartial ? 'partial year' : '—'}
                        </span>
                      ) : (
                        <span
                          className={
                            yoyTotals.yoyClicksPct >= 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }
                        >
                          {yoyTotals.yoyClicksPct >= 0 ? '+' : ''}
                          {yoyTotals.yoyClicksPct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
          {yoyTotals.yoyPartial && (
            <div className="px-4 py-2.5 text-xs text-slate-500 border-t border-slate-100">
              Total YoY is hidden: {baseYear} has {yoyTotals.baseMonths}{' '}
              month(s) of data and {compareYear} has {yoyTotals.cmpMonths} —
              the totals cover different months. Per-month YoY rows above are
              still like-for-like.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
