import * as XLSX from 'xlsx';
import { getRateToUsd } from '../components/UsdSummaryView';
import {
  FxRatesConfig,
  PublisherInsight,
  PublisherSegment,
} from '../types/affiliate';

export type ExcelSegmentOption =
  | 'dropped'
  | 'high_clicks'
  | 'top'
  | 'rising'
  | 'consistent'
  | 'all';

export interface ExcelExportOptions {
  filenamePrefix?: string;
  monthKeys?: string[];
  networkRegionTabs?: string[];
  segmentFilter?: ExcelSegmentOption;
  customEmails?: Record<string, string>;
}

export interface ExcelTabOption {
  label: string;
  currency: string;
  totalCount: number;
  droppedCount: number;
  highClicksCount: number;
  topCount: number;
  risingCount: number;
  consistentCount: number;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned =
    raw
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Sheet';
  let candidate = cleaned.slice(0, 31);
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function getCurrencyNumFmt(currency: string): string {
  const c = currency.trim().toUpperCase();
  if (c === '€' || c === 'EUR') return '"€"#,##0.00';
  if (c === 'PLN' || c === 'ZŁ' || c === 'ZL') return '#,##0.00" PLN"';
  if (c === '£' || c === 'GBP') return '"£"#,##0.00';
  if (c === 'C$' || c === 'CAD') return '"C$"#,##0.00';
  return '"$"#,##0.00';
}

function shortMonthHeader(monthLabel: string): string {
  return monthLabel.replace(/^(\w{3})\w+\s+(\d{4})$/, '$1 $2');
}

export function resolveExportMeta(pub: PublisherInsight): {
  label: string;
  currency: string;
} {
  let region = pub.region;
  let currency = pub.currency;

  if (pub.network === 'AWIN' && region === 'DE') {
    currency = '€';
  } else if (
    pub.network === 'AWIN' &&
    region === 'Global' &&
    (/\bgmbh\b|\-\s*de\b|atolls\s*de|alleaktionscode/i.test(pub.publisherName) ||
      pub.country === 'DE' ||
      pub.country === 'Germany')
  ) {
    region = 'DE';
    currency = '€';
  }

  const label = `${pub.network} ${region}`.trim() || pub.sheetName;
  return { label, currency };
}

export function getExcelTabOptions(
  allInsights: PublisherInsight[]
): ExcelTabOption[] {
  const map = new Map<string, ExcelTabOption>();
  for (const p of allInsights) {
    const meta = resolveExportMeta(p);
    const cur = map.get(meta.label) || {
      label: meta.label,
      currency: meta.currency,
      totalCount: 0,
      droppedCount: 0,
      highClicksCount: 0,
      topCount: 0,
      risingCount: 0,
      consistentCount: 0,
    };
    if (cur.currency === '$' && meta.currency !== '$') {
      cur.currency = meta.currency;
    }
    cur.totalCount += 1;
    if (p.segment === 'dropped') cur.droppedCount += 1;
    if (
      p.segment === 'high_clicks' ||
      p.secondaryFlags.includes('high_clicks')
    ) {
      cur.highClicksCount += 1;
    }
    if (p.segment === 'top') cur.topCount += 1;
    if (p.segment === 'rising') cur.risingCount += 1;
    if (p.segment === 'consistent' || p.secondaryFlags.includes('consistent')) {
      cur.consistentCount += 1;
    }
    map.set(meta.label, cur);
  }
  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  );
}

export function matchesExcelSegment(
  segment: PublisherSegment,
  filter: ExcelSegmentOption,
  secondaryFlags?: PublisherSegment[]
): boolean {
  if (filter === 'all') return true;
  if (filter === 'high_clicks') {
    return (
      segment === 'high_clicks' ||
      Boolean(secondaryFlags && secondaryFlags.includes('high_clicks'))
    );
  }
  if (filter === 'consistent') {
    return (
      segment === 'consistent' ||
      Boolean(secondaryFlags && secondaryFlags.includes('consistent'))
    );
  }
  return segment === filter;
}

function segmentTitle(filter: ExcelSegmentOption): string {
  switch (filter) {
    case 'high_clicks':
      return 'High Clicks (Zero or Low Sales)';
    case 'top':
      return 'Top VIP Publishers';
    case 'rising':
      return 'Rising Publishers';
    case 'consistent':
      return 'Consistent Long-Term Publishers';
    case 'all':
      return 'All Publishers';
    default:
      return 'Dropped & Zero Publishers';
  }
}

export function exportDroppedPublishersExcel(
  allInsights: PublisherInsight[],
  options?: ExcelExportOptions
): { exportedCount: number; tabCount: number } {
  const segmentFilter: ExcelSegmentOption = options?.segmentFilter || 'dropped';
  const monthFilterSet =
    options?.monthKeys && options.monthKeys.length > 0
      ? new Set(options.monthKeys)
      : null;
  const tabFilterSet =
    options?.networkRegionTabs && options.networkRegionTabs.length > 0
      ? new Set(options.networkRegionTabs)
      : null;

  const selectedPubs = allInsights.filter((p) => {
    if (!matchesExcelSegment(p.segment, segmentFilter, p.secondaryFlags)) {
      return false;
    }
    if (tabFilterSet) {
      const meta = resolveExportMeta(p);
      if (!tabFilterSet.has(meta.label)) return false;
    }
    return true;
  });

  if (selectedPubs.length === 0) {
    return { exportedCount: 0, tabCount: 0 };
  }

  // Group by Network + Region (no Summary tab)
  const groupMap = new Map<
    string,
    {
      label: string;
      currency: string;
      publishers: PublisherInsight[];
    }
  >();

  for (const pub of selectedPubs) {
    const meta = resolveExportMeta(pub);
    const existing = groupMap.get(meta.label) || {
      label: meta.label,
      currency: meta.currency,
      publishers: [],
    };
    if (existing.currency === '$' && meta.currency !== '$') {
      existing.currency = meta.currency;
    }
    existing.publishers.push(pub);
    groupMap.set(meta.label, existing);
  }

  const groups = Array.from(groupMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  );

  // Pre-compute filtered totals per publisher so sorting matches selected months
  const getFilteredTotals = (p: PublisherInsight) => {
    const pts = monthFilterSet
      ? p.history.filter((h) => monthFilterSet.has(h.monthKey))
      : p.history;
    const totalSales = pts.reduce((s, h) => s + h.revenue, 0);
    const totalClicks = pts.reduce((s, h) => s + h.clicks, 0);
    return { pts, totalSales, totalClicks };
  };

  for (const g of groups) {
    g.publishers.sort((a, b) => {
      const ta = getFilteredTotals(a);
      const tb = getFilteredTotals(b);
      if (segmentFilter === 'high_clicks') {
        if (b.latestClicks !== a.latestClicks) {
          return b.latestClicks - a.latestClicks;
        }
        if (tb.totalClicks !== ta.totalClicks) {
          return tb.totalClicks - ta.totalClicks;
        }
        return ta.totalSales - tb.totalSales;
      }
      if (tb.totalSales !== ta.totalSales) {
        return tb.totalSales - ta.totalSales;
      }
      if (b.totalRevenue !== a.totalRevenue) {
        return b.totalRevenue - a.totalRevenue;
      }
      return b.avgPriorRevenue - a.avgPriorRevenue;
    });
  }

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const titleSuffix = segmentTitle(segmentFilter);

  // One clean tab per Region & Network (no Summary tab)
  for (const g of groups) {
    const tabName = sanitizeSheetName(g.label, usedNames);
    const curFmt = getCurrencyNumFmt(g.currency);

    const monthMap = new Map<string, string>();
    for (const p of g.publishers) {
      for (const h of p.history) {
        if (!monthFilterSet || monthFilterSet.has(h.monthKey)) {
          monthMap.set(h.monthKey, h.monthLabel);
        }
      }
    }
    const months = Array.from(monthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([monthKey, monthLabel]) => ({
        monthKey,
        monthLabel,
        shortLabel: shortMonthHeader(monthLabel),
      }));

    if (months.length === 0) continue;

    const headers: string[] = [
      'Publisher Name',
      'Publisher ID',
      'Total Sales',
      'Total Clicks',
    ];
    for (const m of months) {
      headers.push(`${m.shortLabel} Sales`);
      headers.push(`${m.shortLabel} Clicks`);
    }
    headers.push('Email');
    headers.push('Publisher Type');

    const aoa: Array<Array<string | number>> = [
      [`${g.label} — ${titleSuffix} (${g.currency})`],
      headers,
    ];

    const monthSalesTotals = new Array<number>(months.length).fill(0);
    const monthClicksTotals = new Array<number>(months.length).fill(0);
    let grandTotalSales = 0;
    let grandTotalClicks = 0;

    for (const p of g.publishers) {
      const { pts, totalSales, totalClicks } = getFilteredTotals(p);
      const byMonth = new Map(pts.map((h) => [h.monthKey, h]));
      const row: Array<string | number> = [
        p.publisherName,
        p.publisherId || '',
        Number(totalSales.toFixed(2)),
        Math.round(totalClicks),
      ];
      grandTotalSales += totalSales;
      grandTotalClicks += totalClicks;

      months.forEach((m, idx) => {
        const pt = byMonth.get(m.monthKey);
        const rev = pt ? Number(pt.revenue.toFixed(2)) : 0;
        const clk = pt ? Math.round(pt.clicks) : 0;
        monthSalesTotals[idx] += rev;
        monthClicksTotals[idx] += clk;
        row.push(rev);
        row.push(clk);
      });

      const resolvedEmail = options?.customEmails?.[p.uid] || p.email || '';
      row.push(resolvedEmail);
      row.push(p.mediaType || '');

      aoa.push(row);
    }

    const totalRow: Array<string | number> = [
      `TOTAL (${g.publishers.length} Publishers)`,
      '',
      Number(grandTotalSales.toFixed(2)),
      Math.round(grandTotalClicks),
    ];
    months.forEach((_, idx) => {
      totalRow.push(Number(monthSalesTotals[idx].toFixed(2)));
      totalRow.push(Math.round(monthClicksTotals[idx]));
    });
    totalRow.push('');
    totalRow.push('');
    aoa.push(totalRow);

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    for (let r = 2; r < aoa.length; r++) {
      const totalSalesCell = ws[XLSX.utils.encode_cell({ r, c: 2 })];
      const totalClicksCell = ws[XLSX.utils.encode_cell({ r, c: 3 })];
      if (totalSalesCell) totalSalesCell.z = curFmt;
      if (totalClicksCell) totalClicksCell.z = '#,##0';

      for (let mIdx = 0; mIdx < months.length; mIdx++) {
        const sCol = 4 + mIdx * 2;
        const cCol = 5 + mIdx * 2;
        const sCell = ws[XLSX.utils.encode_cell({ r, c: sCol })];
        const cCell = ws[XLSX.utils.encode_cell({ r, c: cCol })];
        if (sCell) sCell.z = curFmt;
        if (cCell) cCell.z = '#,##0';
      }
    }

    const colWidths = [
      { wch: 32 },
      { wch: 15 },
      { wch: 16 },
      { wch: 14 },
    ];
    for (let mIdx = 0; mIdx < months.length; mIdx++) {
      colWidths.push({ wch: 15 });
      colWidths.push({ wch: 14 });
    }
    colWidths.push({ wch: 28 });
    colWidths.push({ wch: 24 });
    ws['!cols'] = colWidths;

    XLSX.utils.book_append_sheet(wb, ws, tabName);
  }

  if (wb.SheetNames.length === 0) {
    return { exportedCount: 0, tabCount: 0 };
  }

  const defaultPrefix =
    segmentFilter === 'high_clicks'
      ? 'high-clicks-zero-low-sales-by-network'
      : `${segmentFilter}-publishers-by-network`;
  const prefix = options?.filenamePrefix || defaultPrefix;
  const fileName = `${prefix}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);

  return { exportedCount: selectedPubs.length, tabCount: wb.SheetNames.length };
}

export function exportCustomPublishersCsv(
  allInsights: PublisherInsight[],
  options?: ExcelExportOptions
): { exportedCount: number; tabCount: number } {
  const segmentFilter: ExcelSegmentOption = options?.segmentFilter || 'all';
  const monthFilterSet =
    options?.monthKeys && options.monthKeys.length > 0
      ? new Set(options.monthKeys)
      : null;
  const tabFilterSet =
    options?.networkRegionTabs && options.networkRegionTabs.length > 0
      ? new Set(options.networkRegionTabs)
      : null;

  const selectedPubs = allInsights.filter((p) => {
    if (!matchesExcelSegment(p.segment, segmentFilter, p.secondaryFlags)) {
      return false;
    }
    if (tabFilterSet) {
      const meta = resolveExportMeta(p);
      if (!tabFilterSet.has(meta.label)) return false;
    }
    return true;
  });

  if (selectedPubs.length === 0) {
    return { exportedCount: 0, tabCount: 0 };
  }

  const monthMap = new Map<string, string>();
  const usedTabs = new Set<string>();
  for (const p of selectedPubs) {
    usedTabs.add(resolveExportMeta(p).label);
    for (const h of p.history) {
      if (!monthFilterSet || monthFilterSet.has(h.monthKey)) {
        monthMap.set(h.monthKey, h.monthLabel);
      }
    }
  }
  const months = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, monthLabel]) => ({
      monthKey,
      shortLabel: shortMonthHeader(monthLabel),
    }));

  if (months.length === 0) {
    return { exportedCount: 0, tabCount: 0 };
  }

  const getTotals = (p: PublisherInsight) => {
    const pts = monthFilterSet
      ? p.history.filter((h) => monthFilterSet.has(h.monthKey))
      : p.history;
    const totalSales = pts.reduce((s, h) => s + h.revenue, 0);
    const totalClicks = pts.reduce((s, h) => s + h.clicks, 0);
    return { pts, totalSales, totalClicks };
  };

  const sortedPubs = [...selectedPubs].sort((a, b) => {
    const metaA = resolveExportMeta(a).label;
    const metaB = resolveExportMeta(b).label;
    if (metaA !== metaB) return metaA.localeCompare(metaB);
    const ta = getTotals(a);
    const tb = getTotals(b);
    if (segmentFilter === 'high_clicks') {
      return tb.totalClicks - ta.totalClicks || ta.totalSales - tb.totalSales;
    }
    return tb.totalSales - ta.totalSales;
  });

  const headers: string[] = [
    'Network / Region',
    'Sheet',
    'Currency',
    'Publisher Name',
    'Publisher ID',
    'Status',
    'Total Sales',
    'Total Clicks',
  ];
  for (const m of months) {
    headers.push(`${m.shortLabel} Sales`);
    headers.push(`${m.shortLabel} Clicks`);
  }
  headers.push('Email');
  headers.push('Publisher Type');

  const escapeCsv = (val: string | number) =>
    `"${String(val).replace(/"/g, '""')}"`;

  const monthSalesTotals = new Array<number>(months.length).fill(0);
  const monthClicksTotals = new Array<number>(months.length).fill(0);
  let grandTotalSales = 0;
  let grandTotalClicks = 0;

  const lines: string[] = [headers.map(escapeCsv).join(',')];

  for (const p of sortedPubs) {
    const meta = resolveExportMeta(p);
    const { pts, totalSales, totalClicks } = getTotals(p);
    const byMonth = new Map(pts.map((h) => [h.monthKey, h]));
    grandTotalSales += totalSales;
    grandTotalClicks += totalClicks;

    const row: Array<string | number> = [
      meta.label,
      p.sheetName,
      meta.currency,
      p.publisherName,
      p.publisherId || '',
      p.segment,
      Number(totalSales.toFixed(2)),
      Math.round(totalClicks),
    ];

    months.forEach((m, idx) => {
      const pt = byMonth.get(m.monthKey);
      const rev = pt ? Number(pt.revenue.toFixed(2)) : 0;
      const clk = pt ? Math.round(pt.clicks) : 0;
      monthSalesTotals[idx] += rev;
      monthClicksTotals[idx] += clk;
      row.push(rev);
      row.push(clk);
    });

    row.push(options?.customEmails?.[p.uid] || p.email || '');
    row.push(p.mediaType || '');
    lines.push(row.map(escapeCsv).join(','));
  }

  const totalRow: Array<string | number> = [
    `TOTAL (${sortedPubs.length} Publishers)`,
    `${usedTabs.size} tab(s)`,
    '',
    '',
    '',
    '',
    Number(grandTotalSales.toFixed(2)),
    Math.round(grandTotalClicks),
  ];
  months.forEach((_, idx) => {
    totalRow.push(Number(monthSalesTotals[idx].toFixed(2)));
    totalRow.push(Math.round(monthClicksTotals[idx]));
  });
  totalRow.push('');
  totalRow.push('');
  lines.push(totalRow.map(escapeCsv).join(','));

  const blob = new Blob([lines.join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const defaultPrefix =
    segmentFilter === 'high_clicks'
      ? 'high-clicks-zero-low-sales'
      : `${segmentFilter}-publishers`;
  const prefix = options?.filenamePrefix || defaultPrefix;
  link.href = url;
  link.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);

  return { exportedCount: sortedPubs.length, tabCount: usedTabs.size };
}

export function exportConsistentPublishersExcel(params: {
  rows: PublisherInsight[];
  fxRates: FxRatesConfig;
  customEmails?: Record<string, string>;
  filterSummary?: string;
}): void {
  const { rows, fxRates, customEmails, filterSummary } = params;
  if (rows.length === 0) return;

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const usdFmt = '"$"#,##0.00';
  const intFmt = '#,##0';
  const pctFmt = '0.0%';

  // Sheet 1: Combined Consistency Ranking (with USD + Native metrics)
  const headers = [
    '#',
    'Publisher Name',
    'Publisher ID',
    'Network',
    'Region',
    'Sheet',
    'Active Sales Months',
    'Tenure Months',
    'Consistency %',
    'Current Streak (Mo)',
    'Longest Streak (Mo)',
    'Stability',
    'First Sale Month',
    'Latest Sale Month',
    'Currency',
    'Avg Monthly Sales (Native)',
    'Avg Monthly Sales (USD)',
    'Latest Month Sales (Native)',
    'Latest Month Sales (USD)',
    'Total Sales (Native)',
    'Total Sales (USD)',
    'Total Orders',
    'Total Clicks',
    'Email',
    'Publisher Type',
  ];

  const totalUsd = rows.reduce(
    (s, p) => s + p.totalRevenue * getRateToUsd(p.currency, fxRates),
    0
  );
  const totalLatestUsd = rows.reduce(
    (s, p) => s + p.latestRevenue * getRateToUsd(p.currency, fxRates),
    0
  );
  const totalAvgUsd = rows.reduce(
    (s, p) =>
      s +
      (p.consistency?.avgActiveMonthlyRevenue ?? 0) *
        getRateToUsd(p.currency, fxRates),
    0
  );
  const totalOrders = rows.reduce((s, p) => s + p.totalTransactions, 0);
  const totalClicks = rows.reduce((s, p) => s + p.totalClicks, 0);

  const aoa: Array<Array<string | number>> = [
    ['Consistent Long-Term Publishers — Multi-Year Performance Report'],
    [
      `Generated: ${new Date().toISOString().slice(0, 10)}${filterSummary ? ` | ${filterSummary}` : ''} | Partners: ${rows.length}`,
    ],
    [],
    headers,
    [
      '',
      `TOTAL (${rows.length} consistent partners)`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'USD',
      '',
      Number(totalAvgUsd.toFixed(2)),
      '',
      Number(totalLatestUsd.toFixed(2)),
      '',
      Number(totalUsd.toFixed(2)),
      Math.round(totalOrders),
      Math.round(totalClicks),
      '',
      '',
    ],
  ];

  rows.forEach((p, idx) => {
    const c = p.consistency;
    const rate = getRateToUsd(p.currency, fxRates);
    const avgNative = c?.avgActiveMonthlyRevenue ?? 0;
    const avgUsd = avgNative * rate;
    const latestUsd = p.latestRevenue * rate;
    const totUsd = p.totalRevenue * rate;
    const gradeLabel =
      c?.stabilityGrade === 'steady'
        ? 'Very Steady'
        : c?.stabilityGrade === 'consistent'
          ? 'Consistent'
          : 'Periodic';

    aoa.push([
      idx + 1,
      p.publisherName,
      p.publisherId || '',
      p.network,
      p.region,
      p.sheetName,
      c?.activeSalesMonths ?? 0,
      c?.tenureMonths ?? p.history.length,
      Number(((c?.consistencyPct ?? 0) / 100).toFixed(4)),
      c?.currentSalesStreak ?? 0,
      c?.longestSalesStreak ?? 0,
      gradeLabel,
      c?.firstActiveMonthLabel || '',
      c?.lastActiveMonthLabel || p.latestMonthLabel,
      p.currency,
      Number(avgNative.toFixed(2)),
      Number(avgUsd.toFixed(2)),
      Number(p.latestRevenue.toFixed(2)),
      Number(latestUsd.toFixed(2)),
      Number(p.totalRevenue.toFixed(2)),
      Number(totUsd.toFixed(2)),
      Math.round(p.totalTransactions),
      Math.round(p.totalClicks),
      customEmails?.[p.uid] || p.email || '',
      p.mediaType || 'Unspecified',
    ]);
  });

  const ws1 = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 4; r < aoa.length; r++) {
    const rowPub = r >= 5 ? rows[r - 5] : null;
    const curFmt = rowPub ? getCurrencyNumFmt(rowPub.currency) : usdFmt;
    const setFmt = (c: number, fmt: string) => {
      const cell = ws1[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === 'n') cell.z = fmt;
    };
    setFmt(6, intFmt);
    setFmt(7, intFmt);
    setFmt(8, pctFmt);
    setFmt(9, intFmt);
    setFmt(10, intFmt);
    setFmt(15, curFmt);
    setFmt(16, usdFmt);
    setFmt(17, curFmt);
    setFmt(18, usdFmt);
    setFmt(19, curFmt);
    setFmt(20, usdFmt);
    setFmt(21, intFmt);
    setFmt(22, intFmt);
  }
  ws1['!cols'] = [
    { wch: 6 },
    { wch: 30 },
    { wch: 14 },
    { wch: 13 },
    { wch: 9 },
    { wch: 24 },
    { wch: 14 },
    { wch: 12 },
    { wch: 13 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 15 },
    { wch: 15 },
    { wch: 9 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 26 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    sanitizeSheetName('Consistent Overview', usedNames)
  );

  // Sheet 2: By Publisher Type Breakdown (shows which publisher types are most consistent)
  const typeAggMap = new Map<
    string,
    {
      type: string;
      count: number;
      twelvePlus: number;
      consistencySum: number;
      avgUsdSum: number;
      totalUsd: number;
      orders: number;
      clicks: number;
    }
  >();
  for (const p of rows) {
    const typeLabel = (p.mediaType || '').trim() || 'Unspecified';
    const c = p.consistency;
    const rate = getRateToUsd(p.currency, fxRates);
    const prev = typeAggMap.get(typeLabel) || {
      type: typeLabel,
      count: 0,
      twelvePlus: 0,
      consistencySum: 0,
      avgUsdSum: 0,
      totalUsd: 0,
      orders: 0,
      clicks: 0,
    };
    prev.count += 1;
    if ((c?.activeSalesMonths ?? 0) >= 12) prev.twelvePlus += 1;
    prev.consistencySum += c?.consistencyPct ?? 0;
    prev.avgUsdSum += (c?.avgActiveMonthlyRevenue ?? 0) * rate;
    prev.totalUsd += p.totalRevenue * rate;
    prev.orders += p.totalTransactions;
    prev.clicks += p.totalClicks;
    typeAggMap.set(typeLabel, prev);
  }
  const typeGroups = Array.from(typeAggMap.values()).sort((a, b) =>
    b.count !== a.count ? b.count - a.count : b.totalUsd - a.totalUsd
  );
  const overallAvgConsistency =
    rows.length > 0
      ? rows.reduce((s, p) => s + (p.consistency?.consistencyPct ?? 0), 0) /
        rows.length
      : 0;
  const totalTwelvePlus = typeGroups.reduce((s, g) => s + g.twelvePlus, 0);

  const typeHeaders = [
    '#',
    'Publisher Type',
    'Consistent Partners',
    'Share %',
    '12+ Mo Partners',
    'Avg Consistency %',
    'Avg Monthly Sales (USD)',
    'Total Sales (USD)',
    'Total Orders',
    'Total Clicks',
  ];
  const typeAoa: Array<Array<string | number>> = [
    ['Consistent Long-Term Publishers — Breakdown by Publisher Type'],
    [
      `Generated: ${new Date().toISOString().slice(0, 10)}${filterSummary ? ` | ${filterSummary}` : ''} | Partners: ${rows.length}`,
    ],
    [],
    typeHeaders,
    [
      '',
      `TOTAL (${typeGroups.length} types)`,
      rows.length,
      1,
      totalTwelvePlus,
      Number((overallAvgConsistency / 100).toFixed(4)),
      Number(totalAvgUsd.toFixed(2)),
      Number(totalUsd.toFixed(2)),
      Math.round(totalOrders),
      Math.round(totalClicks),
    ],
  ];
  typeGroups.forEach((g, idx) => {
    const share = rows.length > 0 ? g.count / rows.length : 0;
    const avgCons = g.count > 0 ? g.consistencySum / g.count / 100 : 0;
    typeAoa.push([
      idx + 1,
      g.type,
      g.count,
      Number(share.toFixed(4)),
      g.twelvePlus,
      Number(avgCons.toFixed(4)),
      Number(g.avgUsdSum.toFixed(2)),
      Number(g.totalUsd.toFixed(2)),
      Math.round(g.orders),
      Math.round(g.clicks),
    ]);
  });
  const wsType = XLSX.utils.aoa_to_sheet(typeAoa);
  for (let r = 4; r < typeAoa.length; r++) {
    const setTypeFmt = (c: number, fmt: string) => {
      const cell = wsType[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === 'n') cell.z = fmt;
    };
    setTypeFmt(2, intFmt);
    setTypeFmt(3, pctFmt);
    setTypeFmt(4, intFmt);
    setTypeFmt(5, pctFmt);
    setTypeFmt(6, usdFmt);
    setTypeFmt(7, usdFmt);
    setTypeFmt(8, intFmt);
    setTypeFmt(9, intFmt);
  }
  wsType['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 20 },
    { wch: 11 },
    { wch: 16 },
    { wch: 18 },
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsType,
    sanitizeSheetName('By Publisher Type', usedNames)
  );

  // Per Network + Region monthly matrix tabs
  const groupMap = new Map<
    string,
    { label: string; currency: string; publishers: PublisherInsight[] }
  >();
  for (const p of rows) {
    const meta = resolveExportMeta(p);
    const grp = groupMap.get(meta.label) || {
      label: meta.label,
      currency: meta.currency,
      publishers: [],
    };
    grp.publishers.push(p);
    groupMap.set(meta.label, grp);
  }

  for (const g of Array.from(groupMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  )) {
    const monthMap = new Map<string, string>();
    for (const p of g.publishers) {
      for (const h of p.history) {
        monthMap.set(h.monthKey, h.monthLabel);
      }
    }
    const months = Array.from(monthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([monthKey, monthLabel]) => ({
        monthKey,
        shortLabel: shortMonthHeader(monthLabel),
      }));
    if (months.length === 0) continue;

    const curFmt = getCurrencyNumFmt(g.currency);
    const mHeaders = [
      'Publisher Name',
      'Publisher ID',
      'Active Months',
      'Consistency %',
      'Avg / Mo',
      'Total Sales',
      ...months.map((m) => `${m.shortLabel} Sales`),
      'Email',
      'Publisher Type',
    ];
    const mAoa: Array<Array<string | number>> = [
      [`${g.label} — Consistent Monthly History (${g.currency})`],
      mHeaders,
    ];
    for (const p of g.publishers) {
      const byM = new Map(p.history.map((h) => [h.monthKey, h.revenue]));
      const c = p.consistency;
      mAoa.push([
        p.publisherName,
        p.publisherId || '',
        c?.activeSalesMonths ?? 0,
        Number(((c?.consistencyPct ?? 0) / 100).toFixed(4)),
        Number((c?.avgActiveMonthlyRevenue ?? 0).toFixed(2)),
        Number(p.totalRevenue.toFixed(2)),
        ...months.map((m) => Number((byM.get(m.monthKey) ?? 0).toFixed(2))),
        customEmails?.[p.uid] || p.email || '',
        p.mediaType || 'Unspecified',
      ]);
    }
    const mWs = XLSX.utils.aoa_to_sheet(mAoa);
    for (let r = 2; r < mAoa.length; r++) {
      const setFmt = (c: number, fmt: string) => {
        const cell = mWs[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = fmt;
      };
      setFmt(2, intFmt);
      setFmt(3, pctFmt);
      setFmt(4, curFmt);
      setFmt(5, curFmt);
      for (let mi = 0; mi < months.length; mi++) {
        setFmt(6 + mi, curFmt);
      }
    }
    mWs['!cols'] = [
      { wch: 30 },
      { wch: 14 },
      { wch: 13 },
      { wch: 13 },
      { wch: 15 },
      { wch: 15 },
      ...months.map(() => ({ wch: 13 })),
      { wch: 26 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, mWs, sanitizeSheetName(g.label, usedNames));
  }

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `consistent-long-term-publishers-${today}.xlsx`);
}
