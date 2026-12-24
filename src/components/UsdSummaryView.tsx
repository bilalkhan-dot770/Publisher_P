import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { FxRatesConfig, LinkedSheet } from '../types/affiliate';
import { formatCurrency } from '../utils/analyzer';

export const DEFAULT_FX_RATES: FxRatesConfig = {
  EUR: 1.08,
  PLN: 0.25,
  GBP: 1.27,
  CAD: 0.72,
};

interface UsdSummaryViewProps {
  sheets: LinkedSheet[];
  fxRates: FxRatesConfig;
  onChangeFxRates: (rates: FxRatesConfig) => void;
}

export function getRateToUsd(currency: string, rates: FxRatesConfig): number {
  const c = currency.trim().toUpperCase();
  if (c === '$' || c === 'USD') return 1;
  if (c === '€' || c === 'EUR') return rates.EUR;
  if (c === 'PLN' || c === 'ZŁ' || c === 'ZL') return rates.PLN;
  if (c === '£' || c === 'GBP') return rates.GBP;
  if (c === 'C$' || c === 'CAD') return rates.CAD;
  return 1;
}

export const UsdSummaryView: React.FC<UsdSummaryViewProps> = ({
  sheets,
  fxRates,
  onChangeFxRates,
}) => {
  const [excludedSheetIds, setExcludedSheetIds] = useState<string[]>([]);
  const [isFetchingFx, setIsFetchingFx] = useState(false);
  const [fxNote, setFxNote] = useState<string | null>(null);

  const includedSheets = useMemo(
    () => sheets.filter((s) => !excludedSheetIds.includes(s.id)),
    [sheets, excludedSheetIds]
  );

  const toggleSheet = (id: string) => {
    setExcludedSheetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleFetchLiveFx = async () => {
    setIsFetchingFx(true);
    setFxNote(null);
    try {
      const res = await fetch(
        'https://api.frankfurter.app/latest?from=USD&to=EUR,PLN,GBP,CAD'
      );
      if (!res.ok) throw new Error('FX service unavailable');
      const data = (await res.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };
      if (!data.rates) throw new Error('Invalid FX response');
      const toUsd = (perUsd?: number, fallback?: number) =>
        perUsd && perUsd > 0 ? Number((1 / perUsd).toFixed(4)) : fallback || 1;
      onChangeFxRates({
        EUR: toUsd(data.rates.EUR, fxRates.EUR),
        PLN: toUsd(data.rates.PLN, fxRates.PLN),
        GBP: toUsd(data.rates.GBP, fxRates.GBP),
        CAD: toUsd(data.rates.CAD, fxRates.CAD),
      });
      setFxNote(
        `Updated from ECB live rates (${data.date || 'latest'})`
      );
    } catch {
      setFxNote('Could not fetch live FX rates right now; edit rates manually.');
    } finally {
      setIsFetchingFx(false);
    }
  };

  const monthlyMatrix = useMemo(() => {
    const monthMap = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        perSheetUsd: Record<string, number>;
        perSheetOrig: Record<string, number>;
        totalUsd: number;
        momPct: number | null;
      }
    >();

    for (const sheet of includedSheets) {
      const rate = getRateToUsd(sheet.currency, fxRates);
      for (const r of sheet.summaryRows) {
        if (
          r.totalRevenue === 0 &&
          r.totalCommission === 0 &&
          r.totalClicks === 0 &&
          r.transactions === 0
        ) {
          continue;
        }
        const usdVal = r.totalRevenue * rate;
        const entry = monthMap.get(r.monthKey) || {
          monthKey: r.monthKey,
          monthLabel: r.monthLabel,
          perSheetUsd: {},
          perSheetOrig: {},
          totalUsd: 0,
          momPct: null,
        };
        entry.perSheetOrig[sheet.id] =
          (entry.perSheetOrig[sheet.id] || 0) + r.totalRevenue;
        entry.perSheetUsd[sheet.id] =
          (entry.perSheetUsd[sheet.id] || 0) + usdVal;
        entry.totalUsd += usdVal;
        monthMap.set(r.monthKey, entry);
      }
    }

    const sorted = Array.from(monthMap.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i - 1].totalUsd > 0) {
        sorted[i].momPct = Number(
          (
            ((sorted[i].totalUsd - sorted[i - 1].totalUsd) /
              sorted[i - 1].totalUsd) *
            100
          ).toFixed(1)
        );
      }
    }
    return sorted;
  }, [includedSheets, fxRates]);

  const totals = useMemo(() => {
    const grandTotalUsd = monthlyMatrix.reduce((a, m) => a + m.totalUsd, 0);
    const perSheetTotalUsd: Record<string, number> = {};
    const perSheetTotalOrig: Record<string, number> = {};
    for (const m of monthlyMatrix) {
      for (const s of includedSheets) {
        perSheetTotalUsd[s.id] =
          (perSheetTotalUsd[s.id] || 0) + (m.perSheetUsd[s.id] || 0);
        perSheetTotalOrig[s.id] =
          (perSheetTotalOrig[s.id] || 0) + (m.perSheetOrig[s.id] || 0);
      }
    }
    const latest = monthlyMatrix[monthlyMatrix.length - 1] || null;
    let bestMonth = latest;
    for (const m of monthlyMatrix) {
      if (!bestMonth || m.totalUsd > bestMonth.totalUsd) {
        bestMonth = m;
      }
    }
    return {
      grandTotalUsd,
      perSheetTotalUsd,
      perSheetTotalOrig,
      latest,
      bestMonth,
    };
  }, [monthlyMatrix, includedSheets]);

  const handleExportCsv = () => {
    const headers = [
      'Month',
      ...includedSheets.map((s) => `${s.name} (${s.currency} -> USD)`),
      'Total Sales (USD)',
      'MoM Change %',
    ];
    const rows = monthlyMatrix.map((m) => [
      m.monthLabel,
      ...includedSheets.map((s) => (m.perSheetUsd[s.id] || 0).toFixed(2)),
      m.totalUsd.toFixed(2),
      m.momPct !== null ? `${m.momPct}%` : '',
    ]);
    rows.push([
      'TOTAL',
      ...includedSheets.map((s) =>
        (totals.perSheetTotalUsd[s.id] || 0).toFixed(2)
      ),
      totals.grandTotalUsd.toFixed(2),
      '',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monthly-sales-all-sheets-usd-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Combined Brand Sales (All Months · USD)
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(totals.grandTotalUsd, '$')}
            </span>
            {totals.latest && totals.latest.momPct !== null && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-mono font-medium tabular-nums ${
                  totals.latest.momPct >= 0
                    ? 'text-emerald-700'
                    : 'text-red-600'
                }`}
              >
                {totals.latest.momPct >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {totals.latest.momPct >= 0 ? '+' : ''}
                {totals.latest.momPct.toFixed(1)}% vs last mo
              </span>
            )}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Across {includedSheets.length} of {sheets.length} sheet(s) ·{' '}
            {monthlyMatrix.length} month(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Latest Month Sales (USD)
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {totals.latest ? formatCurrency(totals.latest.totalUsd, '$') : '$0.00'}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {totals.latest ? totals.latest.monthLabel : 'No monthly data'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Peak Month (USD)
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {totals.bestMonth
              ? formatCurrency(totals.bestMonth.totalUsd, '$')
              : '$0.00'}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {totals.bestMonth ? totals.bestMonth.monthLabel : '—'}
          </div>
        </div>
      </div>

      {/* Currency Conversion & Sheet Selection Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              USD Conversion Rates
            </h2>
            <p className="text-xs text-slate-500">
              Non-USD sheets (EUR, PLN, GBP, CAD) are converted to USD using these
              rates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleFetchLiveFx}
              disabled={isFetchingFx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isFetchingFx ? 'animate-spin' : ''}`}
              />
              {isFetchingFx ? 'Updating FX...' : 'Refresh Live FX'}
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeFxRates(DEFAULT_FX_RATES);
                setFxNote('Reset to default rates.');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Defaults
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={monthlyMatrix.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export USD CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {(
            [
              ['EUR', '1 EUR (€) → USD'],
              ['PLN', '1 PLN → USD'],
              ['GBP', '1 GBP (£) → USD'],
              ['CAD', '1 CAD (C$) → USD'],
            ] as const
          ).map(([code, label]) => (
            <label key={code} className="space-y-1">
              <span className="text-slate-600 block">{label}</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={fxRates[code]}
                onChange={(e) =>
                  onChangeFxRates({
                    ...fxRates,
                    [code]: Math.max(0.0001, Number(e.target.value) || 0),
                  })
                }
                className="w-full h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </label>
          ))}
        </div>

        {fxNote && <div className="text-xs text-slate-500">{fxNote}</div>}

        {sheets.length > 1 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <span className="text-slate-500 font-medium">Sheets included:</span>
            {sheets.map((s) => {
              const checked = !excludedSheetIds.includes(s.id);
              return (
                <label
                  key={s.id}
                  className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSheet(s.id)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    {s.name}{' '}
                    <span className="text-slate-400">({s.currency})</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Monthly Total Sales in USD Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Monthly Sales Total Across All Sheets (USD)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every sheet&apos;s monthly revenue converted to USD and summed per
              month
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {monthlyMatrix.length} month(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Month</th>
                {includedSheets.map((s) => (
                  <th key={s.id} className="py-2.5 px-3 text-right">
                    <div className="truncate max-w-[170px] ml-auto">
                      {s.name}
                    </div>
                    <div className="text-[10px] font-normal text-slate-400">
                      {s.network} {s.region} ({s.currency} → USD)
                    </div>
                  </th>
                ))}
                <th className="py-2.5 px-4 text-right bg-blue-50/70 text-blue-900">
                  Total Sales (USD)
                </th>
                <th
                  className="py-2.5 px-4 text-right"
                  title="Percentage up (+) or down (-) compared to the month before"
                >
                  vs Last Mo
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {monthlyMatrix.length === 0 ? (
                <tr>
                  <td
                    colSpan={includedSheets.length + 3}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No monthly sales data available. Select at least one sheet
                    above.
                  </td>
                </tr>
              ) : (
                <>
                  {monthlyMatrix.map((m) => (
                    <tr
                      key={m.monthKey}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {m.monthLabel}
                      </td>
                      {includedSheets.map((s) => {
                        const usdVal = m.perSheetUsd[s.id] || 0;
                        const origVal = m.perSheetOrig[s.id] || 0;
                        const isForeign =
                          s.currency !== '$' && s.currency !== 'USD';
                        return (
                          <td
                            key={s.id}
                            className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap"
                          >
                            <div>{formatCurrency(usdVal, '$')}</div>
                            {isForeign && origVal > 0 && (
                              <div className="text-[10px] text-slate-400">
                                {formatCurrency(origVal, s.currency)}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 bg-blue-50/40 whitespace-nowrap">
                        {formatCurrency(m.totalUsd, '$')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {m.momPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              m.momPct >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-600 font-medium'
                            }
                          >
                            {m.momPct >= 0 ? '+' : ''}
                            {m.momPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-xs">
                    <td className="py-3 px-4 text-slate-900">TOTAL (USD)</td>
                    {includedSheets.map((s) => {
                      const totalUsd = totals.perSheetTotalUsd[s.id] || 0;
                      const totalOrig = totals.perSheetTotalOrig[s.id] || 0;
                      const isForeign =
                        s.currency !== '$' && s.currency !== 'USD';
                      return (
                        <td
                          key={s.id}
                          className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap"
                        >
                          <div>{formatCurrency(totalUsd, '$')}</div>
                          {isForeign && totalOrig > 0 && (
                            <div className="text-[10px] font-normal text-slate-500">
                              {formatCurrency(totalOrig, s.currency)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-blue-900 bg-blue-100/60 whitespace-nowrap">
                      {formatCurrency(totals.grandTotalUsd, '$')}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-400">—</td>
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
