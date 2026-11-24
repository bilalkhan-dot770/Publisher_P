import React, { useMemo } from 'react';
import { LinkedSheet, MonthlySummaryRow } from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';

interface MonthlyTrendsViewProps {
  sheets: LinkedSheet[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
}

export const MonthlyTrendsView: React.FC<MonthlyTrendsViewProps> = ({
  sheets,
  selectedMonth,
  onChangeMonth,
}) => {
  const currency = sheets[0]?.currency || '$';

  const rows = useMemo(() => {
    const map = new Map<string, MonthlySummaryRow>();
    for (const s of sheets) {
      for (const r of s.summaryRows) {
        const cur = map.get(r.monthKey);
        if (!cur) {
          map.set(r.monthKey, { ...r });
        } else {
          cur.totalRevenue += r.totalRevenue;
          cur.totalCommission += r.totalCommission;
          cur.totalClicks += r.totalClicks;
          cur.transactions += r.transactions;
          cur.publishersListed += r.publishersListed;
          cur.publishersWithSales += r.publishersWithSales;
          cur.newPublishersRevenue += r.newPublishersRevenue;
          cur.oldPublishersRevenue += r.oldPublishersRevenue;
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
  }, [sheets]);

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

  return (
    <div className="space-y-4">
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monthly Publisher Summary Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Combined month-over-month totals across {sheets.length} selected
              tracker sheet(s) · Click any month row to focus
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
              <th className="py-2.5 px-3 text-right">Sales (Revenue)</th>
              <th className="py-2.5 px-3 text-right">Pub Payout (Comm.)</th>
              <th className="py-2.5 px-3 text-right">Clicks</th>
              <th className="py-2.5 px-3 text-right">Orders</th>
              <th className="py-2.5 px-3 text-right">CR %</th>
              <th className="py-2.5 px-3 text-right">Listed</th>
              <th className="py-2.5 px-3 text-right">With Sales</th>
              <th className="py-2.5 px-3 text-right">New Pub Rev</th>
              <th className="py-2.5 px-3 text-right">Old Pub Rev</th>
              <th className="py-2.5 px-3 text-right">New Share</th>
              <th className="py-2.5 px-4 text-right">MoM Change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={12}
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
    </div>
  );
};
