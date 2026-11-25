import * as XLSX from 'xlsx';
import { PublisherInsight, PublisherSegment } from '../types/affiliate';

export type ExcelSegmentOption = 'dropped' | 'top' | 'rising' | 'all';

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
  topCount: number;
  risingCount: number;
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
      topCount: 0,
      risingCount: 0,
    };
    if (cur.currency === '$' && meta.currency !== '$') {
      cur.currency = meta.currency;
    }
    cur.totalCount += 1;
    if (p.segment === 'dropped') cur.droppedCount += 1;
    if (p.segment === 'top') cur.topCount += 1;
    if (p.segment === 'rising') cur.risingCount += 1;
    map.set(meta.label, cur);
  }
  return Array.from(map.values()).sort((a, b) =>
    a.label.localeCompare(b.label)
  );
}

export function matchesExcelSegment(
  segment: PublisherSegment,
  filter: ExcelSegmentOption
): boolean {
  if (filter === 'all') return true;
  return segment === filter;
}

function segmentTitle(filter: ExcelSegmentOption): string {
  switch (filter) {
    case 'top':
      return 'Top VIP Publishers';
    case 'rising':
      return 'Rising Publishers';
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
    if (!matchesExcelSegment(p.segment, segmentFilter)) return false;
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
    ws['!cols'] = colWidths;

    XLSX.utils.book_append_sheet(wb, ws, tabName);
  }

  if (wb.SheetNames.length === 0) {
    return { exportedCount: 0, tabCount: 0 };
  }

  const prefix =
    options?.filenamePrefix ||
    `${segmentFilter}-publishers-by-network`;
  const fileName = `${prefix}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);

  return { exportedCount: selectedPubs.length, tabCount: wb.SheetNames.length };
}
