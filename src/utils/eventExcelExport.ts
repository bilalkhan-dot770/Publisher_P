import * as XLSX from 'xlsx';
import { formatJoinDate } from '../utils/dateFormat';
import {
  BestRegionEventRow,
  EventBreakdownMode,
  EventDataSource,
  EventRegionMetric,
  EventScopeMode,
  EventTopPublisherYoY,
} from './eventsCalendar';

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
  const c = (currency || '$').trim().toUpperCase();
  if (c === '€' || c === 'EUR') return '"€"#,##0.00';
  if (c === 'PLN' || c === 'ZŁ' || c === 'ZL') return '#,##0.00" PLN"';
  if (c === '£' || c === 'GBP') return '"£"#,##0.00';
  if (c === 'C$' || c === 'CAD') return '"C$"#,##0.00';
  if (c === 'A$' || c === 'AUD') return '"A$"#,##0.00';
  return '"$"#,##0.00';
}

const USD_FMT = '"$"#,##0.00';
const INT_FMT = '#,##0';
const PCT_FMT = '0.0%';
const CR_FMT = '0.00%';
const SIGNED_PCT_FMT = '+0.0%;-0.0%;0.0%';
const ROAS_FMT = '0.0"x"';

function autoFitColumns(
  aoa: Array<Array<string | number>>,
  minWidth = 10,
  maxWidth = 42
): Array<{ wch: number }> {
  const colCount = aoa.reduce((max, row) => Math.max(max, row.length), 0);
  const widths: number[] = new Array(colCount).fill(minWidth);
  for (let r = 0; r < aoa.length; r++) {
    // Row 0 and 1 are wide title / filter summary banners — don't blow up column 0 width for them
    if (r <= 1) continue;
    const row = aoa[r];
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      if (val === '' || val === null || val === undefined) continue;
      const len =
        typeof val === 'number'
          ? Math.max(String(Math.round(val)).length + 5, 10)
          : String(val).length + 3;
      if (len > widths[c]) {
        widths[c] = Math.min(maxWidth, len);
      }
    }
  }
  return widths.map((wch) => ({ wch }));
}

function setCellFormat(
  ws: XLSX.WorkSheet,
  r: number,
  c: number,
  numFmt: string
): void {
  const ref = XLSX.utils.encode_cell({ r, c });
  const cell = ws[ref];
  if (cell && cell.t === 'n') {
    cell.z = numFmt;
  }
}

function formatDataSourceLabel(src: EventDataSource): string {
  switch (src) {
    case 'exact_date':
      return 'Exact Date';
    case 'event_window':
      return 'Event Window';
    case 'month_fallback':
      return 'Month Total';
    default:
      return 'No Data Yet';
  }
}

function formatScopeLabel(scope: EventScopeMode): string {
  if (scope === 'exact') return 'Exact Event Date (Month fallback)';
  if (scope === 'window') return 'Event Window';
  return 'Full Event Month';
}

function slugPart(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface RegionSheetInput {
  eventName: string;
  eventId: string;
  year: number;
  scope: EventScopeMode;
  breakdown?: EventBreakdownMode;
  periodTab: 'current' | 'prev';
  currentPeriodLabel: string;
  prevPeriodLabel: string;
  filterSummary: string;
  regions: EventRegionMetric[];
}

function buildRegionComparisonSheet(input: RegionSheetInput): XLSX.WorkSheet {
  const {
    eventName,
    year,
    scope,
    breakdown = 'region',
    periodTab,
    currentPeriodLabel,
    prevPeriodLabel,
    filterSummary,
    regions,
  } = input;

  const isPrev = periodTab === 'prev';
  const isNetworkMode = breakdown === 'network_region';
  const sectionName = isNetworkMode
    ? 'Network & Region Comparison'
    : 'Region Comparison';
  const title = isPrev
    ? `${eventName} — ${sectionName} (${prevPeriodLabel})`
    : `${eventName} — ${sectionName} (${currentPeriodLabel} vs ${prevPeriodLabel})`;

  const firstColHeader = isNetworkMode ? 'Network · Region' : 'Region';
  const headers = isPrev
    ? [
        firstColHeader,
        'Event Date',
        'Data Source',
        `Sales ${year - 1} (USD)`,
        'Share %',
        'Clicks',
        'Orders',
        'CR %',
        'AOV (USD)',
        'EPC (USD)',
        `Commission ${year - 1} (USD)`,
        'ROAS',
        'Sheets',
      ]
    : [
        firstColHeader,
        'Event Date',
        'Data Source',
        `Sales ${year} (Local)`,
        'Currency',
        `Sales ${year} (USD)`,
        `Sales ${year - 1} (USD)`,
        'YoY Change %',
        'Share %',
        'Clicks',
        'Orders',
        'CR %',
        'AOV (USD)',
        'EPC (USD)',
        `Commission ${year} (USD)`,
        'ROAS',
        'Sheets',
      ];

  const modeLabel = isNetworkMode
    ? 'Network-wise (Separate)'
    : 'Region-wise (Combined)';
  const aoa: Array<Array<string | number>> = [
    [title],
    [
      `Filters: ${filterSummary} | View: ${modeLabel} | Data Mode: ${formatScopeLabel(scope)}`,
    ],
    [],
    headers,
  ];

  let totalUsd = 0;
  let totalPrevUsd = 0;
  let totalClicks = 0;
  let totalOrders = 0;
  let totalCommUsd = 0;

  for (const reg of regions) {
    totalUsd += reg.usdRevenue;
    totalPrevUsd += reg.prevUsdRevenue;
    totalClicks += reg.clicks;
    totalOrders += reg.orders;
    totalCommUsd += reg.usdCommission;

    if (isPrev) {
      aoa.push([
        reg.region,
        reg.eventDate,
        formatDataSourceLabel(reg.dataSource),
        Number(reg.usdRevenue.toFixed(2)),
        Number((reg.sharePct / 100).toFixed(4)),
        Math.round(reg.clicks),
        Math.round(reg.orders),
        reg.clicks > 0 ? Number((reg.orders / reg.clicks).toFixed(4)) : 0,
        reg.orders > 0 ? Number(reg.aovUsd.toFixed(2)) : 0,
        reg.clicks > 0 ? Number(reg.epcUsd.toFixed(2)) : 0,
        Number(reg.usdCommission.toFixed(2)),
        reg.roas !== null ? Number(reg.roas.toFixed(1)) : '',
        reg.sheetNames.join(', '),
      ]);
    } else {
      aoa.push([
        reg.region,
        reg.eventDate,
        formatDataSourceLabel(reg.dataSource),
        Number(reg.localRevenue.toFixed(2)),
        reg.currency,
        Number(reg.usdRevenue.toFixed(2)),
        reg.prevDataSource === 'no_data'
          ? ''
          : Number(reg.prevUsdRevenue.toFixed(2)),
        reg.yoyPct !== null ? Number((reg.yoyPct / 100).toFixed(4)) : '',
        Number((reg.sharePct / 100).toFixed(4)),
        Math.round(reg.clicks),
        Math.round(reg.orders),
        reg.clicks > 0 ? Number((reg.orders / reg.clicks).toFixed(4)) : 0,
        reg.orders > 0 ? Number(reg.aovUsd.toFixed(2)) : 0,
        reg.clicks > 0 ? Number(reg.epcUsd.toFixed(2)) : 0,
        Number(reg.usdCommission.toFixed(2)),
        reg.roas !== null ? Number(reg.roas.toFixed(1)) : '',
        reg.sheetNames.join(', '),
      ]);
    }
  }

  const totalYoy =
    totalPrevUsd > 0 && totalUsd > 0
      ? (totalUsd - totalPrevUsd) / totalPrevUsd
      : null;
  const totalCr = totalClicks > 0 ? totalOrders / totalClicks : 0;
  const totalAov = totalOrders > 0 ? totalUsd / totalOrders : 0;
  const totalEpc = totalClicks > 0 ? totalUsd / totalClicks : 0;
  const totalRoas = totalCommUsd > 0 ? totalUsd / totalCommUsd : null;

  if (regions.length > 0) {
    const unitLabel = isNetworkMode ? 'Network Regions' : 'Regions';
    if (isPrev) {
      aoa.push([
        `TOTAL (${regions.length} ${unitLabel})`,
        '',
        '',
        Number(totalUsd.toFixed(2)),
        totalUsd > 0 ? 1 : 0,
        Math.round(totalClicks),
        Math.round(totalOrders),
        Number(totalCr.toFixed(4)),
        Number(totalAov.toFixed(2)),
        Number(totalEpc.toFixed(2)),
        Number(totalCommUsd.toFixed(2)),
        totalRoas !== null ? Number(totalRoas.toFixed(1)) : '',
        '',
      ]);
    } else {
      aoa.push([
        `TOTAL (${regions.length} ${unitLabel})`,
        '',
        '',
        '',
        'USD',
        Number(totalUsd.toFixed(2)),
        Number(totalPrevUsd.toFixed(2)),
        totalYoy !== null ? Number(totalYoy.toFixed(4)) : '',
        totalUsd > 0 ? 1 : 0,
        Math.round(totalClicks),
        Math.round(totalOrders),
        Number(totalCr.toFixed(4)),
        Number(totalAov.toFixed(2)),
        Number(totalEpc.toFixed(2)),
        Number(totalCommUsd.toFixed(2)),
        totalRoas !== null ? Number(totalRoas.toFixed(1)) : '',
        '',
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const dataStartRow = 4;
  for (let r = dataStartRow; r < aoa.length; r++) {
    const regRow = regions[r - dataStartRow];
    if (isPrev) {
      setCellFormat(ws, r, 3, USD_FMT);
      setCellFormat(ws, r, 4, PCT_FMT);
      setCellFormat(ws, r, 5, INT_FMT);
      setCellFormat(ws, r, 6, INT_FMT);
      setCellFormat(ws, r, 7, CR_FMT);
      setCellFormat(ws, r, 8, USD_FMT);
      setCellFormat(ws, r, 9, USD_FMT);
      setCellFormat(ws, r, 10, USD_FMT);
      setCellFormat(ws, r, 11, ROAS_FMT);
    } else {
      if (regRow) {
        setCellFormat(ws, r, 3, getCurrencyNumFmt(regRow.currency));
      }
      setCellFormat(ws, r, 5, USD_FMT);
      setCellFormat(ws, r, 6, USD_FMT);
      setCellFormat(ws, r, 7, SIGNED_PCT_FMT);
      setCellFormat(ws, r, 8, PCT_FMT);
      setCellFormat(ws, r, 9, INT_FMT);
      setCellFormat(ws, r, 10, INT_FMT);
      setCellFormat(ws, r, 11, CR_FMT);
      setCellFormat(ws, r, 12, USD_FMT);
      setCellFormat(ws, r, 13, USD_FMT);
      setCellFormat(ws, r, 14, USD_FMT);
      setCellFormat(ws, r, 15, ROAS_FMT);
    }
  }

  ws['!cols'] = autoFitColumns(aoa);
  return ws;
}

export interface PublishersSheetInput {
  eventName: string;
  eventId: string;
  year: number;
  scope: EventScopeMode;
  hasRegionalDates?: boolean;
  currentPeriodLabel: string;
  prevPeriodLabel: string;
  pubYoYFilter: 'all' | 'both' | 'dropped';
  regionFilter: string;
  sheetFilter: string;
  sheetFilterLabel: string;
  globalFilterSummary: string;
  publishers: EventTopPublisherYoY[];
  totals: {
    curUsd: number;
    prevUsd: number;
    curClicks: number;
    prevClicks: number;
    curOrders: number;
    prevOrders: number;
    changePct: number | null;
    curCr: number | null;
    prevCr: number | null;
  };
  getCurrentPeriodLabel: (pub: NonNullable<EventTopPublisherYoY['current']>) => string;
  getPrevPeriodLabel: (pub: NonNullable<EventTopPublisherYoY['prev']>) => string;
}

function buildTopPublishersSheet(input: PublishersSheetInput): XLSX.WorkSheet {
  const {
    eventName,
    year,
    scope,
    hasRegionalDates = false,
    currentPeriodLabel,
    prevPeriodLabel,
    pubYoYFilter,
    regionFilter,
    sheetFilter,
    sheetFilterLabel,
    globalFilterSummary,
    publishers,
    totals,
    getCurrentPeriodLabel,
    getPrevPeriodLabel,
  } = input;

  const yoyLabel =
    pubYoYFilter === 'both'
      ? 'Both Years Active'
      : pubYoYFilter === 'dropped'
        ? `Dropped in ${year}`
        : 'All Publishers';

  const periodSummaryCur = hasRegionalDates ? `${year} (Regional)` : currentPeriodLabel;
  const periodSummaryPrev = hasRegionalDates ? `${year - 1} (Regional)` : prevPeriodLabel;

  const headers = [
    '#',
    'Publisher',
    'Publisher ID',
    'Status',
    'Region',
    'Network',
    'Sheet',
    `Period (${year})`,
    `Sales ${year} (Local)`,
    'Currency',
    `Sales ${year} (USD)`,
    `Clicks ${year}`,
    `Orders ${year}`,
    `CR ${year} %`,
    `Period (${year - 1})`,
    `Sales ${year - 1} (Local)`,
    'Prev Currency',
    `Sales ${year - 1} (USD)`,
    `Clicks ${year - 1}`,
    `Orders ${year - 1}`,
    `CR ${year - 1} %`,
    'YoY Change %',
    'Join Date',
  ];

  const aoa: Array<Array<string | number>> = [
    [`${eventName} — Top Publishers (${periodSummaryCur} vs ${periodSummaryPrev})`],
    [
      `Filters: View: ${yoyLabel} | Region: ${
        regionFilter === 'all' ? 'All' : regionFilter
      } | Sheet: ${
        sheetFilter === 'all' ? 'All Sheets' : sheetFilterLabel
      } | Global: ${globalFilterSummary} | Data Mode: ${formatScopeLabel(scope)}`,
    ],
    [],
    headers,
    [
      '',
      `TOTAL (${publishers.length} publishers)`,
      '',
      yoyLabel,
      regionFilter === 'all' ? 'All' : regionFilter,
      '',
      sheetFilter === 'all' ? 'All Sheets' : sheetFilterLabel,
      periodSummaryCur,
      '',
      'USD',
      Number(totals.curUsd.toFixed(2)),
      Math.round(totals.curClicks),
      Math.round(totals.curOrders),
      totals.curCr !== null ? Number((totals.curCr / 100).toFixed(4)) : '',
      periodSummaryPrev,
      '',
      'USD',
      Number(totals.prevUsd.toFixed(2)),
      Math.round(totals.prevClicks),
      Math.round(totals.prevOrders),
      totals.prevCr !== null ? Number((totals.prevCr / 100).toFixed(4)) : '',
      totals.changePct !== null
        ? Number((totals.changePct / 100).toFixed(4))
        : '',
      '',
    ],
  ];

  publishers.forEach((row, idx) => {
    const status =
      row.current && row.prev
        ? 'Both Years'
        : row.current
          ? `New in ${year}`
          : `Dropped in ${year}`;
    aoa.push([
      idx + 1,
      row.publisherName,
      row.publisherId || '',
      status,
      row.region,
      row.network,
      row.sheetName,
      row.current ? getCurrentPeriodLabel(row.current) : '',
      row.current ? Number(row.current.localRevenue.toFixed(2)) : '',
      row.current ? row.current.currency : '',
      row.current ? Number(row.current.usdRevenue.toFixed(2)) : '',
      row.current ? Math.round(row.current.clicks) : '',
      row.current ? Math.round(row.current.orders) : '',
      row.current ? Number((row.current.conversionRate / 100).toFixed(4)) : '',
      row.prev ? getPrevPeriodLabel(row.prev) : '',
      row.prev ? Number(row.prev.localRevenue.toFixed(2)) : '',
      row.prev ? row.prev.currency : '',
      row.prev ? Number(row.prev.usdRevenue.toFixed(2)) : '',
      row.prev ? Math.round(row.prev.clicks) : '',
      row.prev ? Math.round(row.prev.orders) : '',
      row.prev ? Number((row.prev.conversionRate / 100).toFixed(4)) : '',
      row.salesChangePct !== null
        ? Number((row.salesChangePct / 100).toFixed(4))
        : '',
      formatJoinDate(row.joinDate),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Format total row (row 4) + all publisher rows (row 5+)
  for (let r = 4; r < aoa.length; r++) {
    const pub = r >= 5 ? publishers[r - 5] : null;
    if (pub?.current) {
      setCellFormat(ws, r, 8, getCurrencyNumFmt(pub.current.currency));
    }
    setCellFormat(ws, r, 10, USD_FMT);
    setCellFormat(ws, r, 11, INT_FMT);
    setCellFormat(ws, r, 12, INT_FMT);
    setCellFormat(ws, r, 13, CR_FMT);
    if (pub?.prev) {
      setCellFormat(ws, r, 15, getCurrencyNumFmt(pub.prev.currency));
    }
    setCellFormat(ws, r, 17, USD_FMT);
    setCellFormat(ws, r, 18, INT_FMT);
    setCellFormat(ws, r, 19, INT_FMT);
    setCellFormat(ws, r, 20, CR_FMT);
    setCellFormat(ws, r, 21, SIGNED_PCT_FMT);
  }

  ws['!cols'] = autoFitColumns(aoa);
  return ws;
}

export interface BestPerEventSheetInput {
  y1: number;
  y2?: number;
  scope: EventScopeMode;
  breakdown?: EventBreakdownMode;
  currencyMode?: 'native' | 'usd';
  regionFilter: string;
  networkFilter: string;
  regionsList: string[];
  rows: BestRegionEventRow[];
  getBestForEvent: (row: BestRegionEventRow) => {
    region: string;
    changePct: number | null;
    usdRevenue: number;
    localRevenue?: number;
    currency?: string;
  } | null;
}

function buildBestRegionPerEventSheet(
  input: BestPerEventSheetInput
): XLSX.WorkSheet {
  const {
    y1,
    y2,
    scope,
    breakdown = 'region',
    currencyMode = 'native',
    regionFilter,
    networkFilter,
    regionsList,
    rows,
    getBestForEvent,
  } = input;

  const isNetworkMode = breakdown === 'network_region';
  const isUsdMode = currencyMode === 'usd';
  const title = `${isNetworkMode ? 'Best Network & Region' : 'Best Region'} per Event — ${y1}${y2 ? ` vs ${y2}` : ''}`;
  const filterLine = `Filters: ${isNetworkMode ? 'Network · Region' : 'Region'}: ${
    regionFilter === 'all' ? 'All' : regionFilter
  } | Network: ${
    networkFilter === 'all' ? 'All networks' : networkFilter
  } | Currency: ${isUsdMode ? 'USD ($)' : 'Native'} | View: ${isNetworkMode ? 'Network-wise (Separate)' : 'Region-wise (Combined)'} | Data Mode: ${formatScopeLabel(scope)}`;

  const headers =
    regionFilter === 'all'
      ? [
          'Event',
          'Category',
          isNetworkMode ? 'Best Network · Region' : 'Best Region',
          y2 ? `Best Change % (${y1} vs ${y2})` : `Best Sales ${y1} (USD)`,
          `Total ${y1} (USD)`,
          ...(y2 ? [`Total ${y2} (USD)`, `Total YoY %`] : []),
          ...regionsList.flatMap((r) =>
            isUsdMode
              ? [
                  `${r} Sales ${y1} (USD)`,
                  ...(y2 ? [`${r} Sales ${y2} (USD)`, `${r} YoY %`] : []),
                ]
              : [
                  `${r} Sales ${y1} (Local)`,
                  `${r} Currency`,
                  ...(y2 ? [`${r} Sales ${y2} (Local)`, `${r} YoY %`] : []),
                ]
          ),
        ]
      : [
          'Event',
          'Category',
          isNetworkMode ? 'Network · Region' : 'Region',
          `Sales ${y1} (Local)`,
          'Currency',
          `Sales ${y1} (USD)`,
          ...(y2
            ? [
                `Sales ${y2} (Local)`,
                `Sales ${y2} (USD)`,
                'YoY Change %',
                `Orders ${y1}`,
                `Orders ${y2}`,
                `Clicks ${y1}`,
                `Clicks ${y2}`,
              ]
            : [`Orders ${y1}`, `Clicks ${y1}`]),
        ];

  const aoa: Array<Array<string | number>> = [[title], [filterLine], [], headers];

  let grandTotalY1Usd = 0;
  let grandTotalY2Usd = 0;
  let grandSingleY1Local = 0;
  let grandSingleY2Local = 0;
  let grandSingleOrders1 = 0;
  let grandSingleOrders2 = 0;
  let grandSingleClicks1 = 0;
  let grandSingleClicks2 = 0;
  let singleCurrency = '$';

  for (const row of rows) {
    const best = getBestForEvent(row);
    const yr1 = row.years[0];
    const yr2 = row.years[1];

    if (regionFilter === 'all') {
      const totalY1Usd = yr1.regions
        .filter((r) => regionsList.includes(r.region))
        .reduce((s, r) => s + r.usdRevenue, 0);
      const totalY2Usd = yr2
        ? yr2.regions
            .filter((r) => regionsList.includes(r.region))
            .reduce((s, r) => s + r.usdRevenue, 0)
        : 0;
      const totalChange =
        y2 && totalY2Usd > 0 && totalY1Usd > 0
          ? (totalY1Usd - totalY2Usd) / totalY2Usd
          : null;

      grandTotalY1Usd += totalY1Usd;
      grandTotalY2Usd += totalY2Usd;

      const cells: Array<string | number> = [
        row.eventName,
        row.category,
        best?.region ?? '',
        best
          ? best.changePct !== null
            ? Number((best.changePct / 100).toFixed(4))
            : Number(best.usdRevenue.toFixed(2))
          : '',
        Number(totalY1Usd.toFixed(2)),
      ];
      if (y2) {
        cells.push(
          Number(totalY2Usd.toFixed(2)),
          totalChange !== null ? Number(totalChange.toFixed(4)) : ''
        );
      }

      for (const region of regionsList) {
        const m1 = yr1.regions.find((r) => r.region === region);
        const m2 = yr2?.regions.find((r) => r.region === region);
        if (isUsdMode) {
          cells.push(
            m1 && m1.usdRevenue > 0 ? Number(m1.usdRevenue.toFixed(2)) : ''
          );
          if (y2) {
            const change =
              m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
                ? (m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue
                : null;
            cells.push(
              m2 && m2.usdRevenue > 0 ? Number(m2.usdRevenue.toFixed(2)) : '',
              change !== null ? Number(change.toFixed(4)) : ''
            );
          }
        } else {
          cells.push(
            m1 && m1.usdRevenue > 0 ? Number(m1.localRevenue.toFixed(2)) : '',
            m1 ? m1.currency : ''
          );
          if (y2) {
            const change =
              m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
                ? (m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue
                : null;
            cells.push(
              m2 && m2.usdRevenue > 0 ? Number(m2.localRevenue.toFixed(2)) : '',
              change !== null ? Number(change.toFixed(4)) : ''
            );
          }
        }
      }
      aoa.push(cells);
    } else {
      const m1 = yr1.regions.find((r) => r.region === regionFilter);
      const m2 = yr2?.regions.find((r) => r.region === regionFilter);
      if (m1?.currency) singleCurrency = m1.currency;
      else if (m2?.currency) singleCurrency = m2.currency;

      const y1Local = m1 && m1.usdRevenue > 0 ? m1.localRevenue : 0;
      const y1Usd = m1 && m1.usdRevenue > 0 ? m1.usdRevenue : 0;
      const y2Local = m2 && m2.usdRevenue > 0 ? m2.localRevenue : 0;
      const y2Usd = m2 && m2.usdRevenue > 0 ? m2.usdRevenue : 0;

      grandSingleY1Local += y1Local;
      grandTotalY1Usd += y1Usd;
      grandSingleY2Local += y2Local;
      grandTotalY2Usd += y2Usd;
      grandSingleOrders1 += m1?.orders || 0;
      grandSingleOrders2 += m2?.orders || 0;
      grandSingleClicks1 += m1?.clicks || 0;
      grandSingleClicks2 += m2?.clicks || 0;

      const change =
        m1 && m2 && m2.usdRevenue > 0 && m1.usdRevenue > 0
          ? (m1.usdRevenue - m2.usdRevenue) / m2.usdRevenue
          : null;

      aoa.push([
        row.eventName,
        row.category,
        regionFilter,
        y1Usd > 0 ? Number(y1Local.toFixed(2)) : '',
        m1 ? m1.currency : '',
        y1Usd > 0 ? Number(y1Usd.toFixed(2)) : '',
        ...(y2
          ? [
              y2Usd > 0 ? Number(y2Local.toFixed(2)) : '',
              y2Usd > 0 ? Number(y2Usd.toFixed(2)) : '',
              change !== null ? Number(change.toFixed(4)) : '',
              Math.round(m1 ? m1.orders : 0),
              Math.round(m2 ? m2.orders : 0),
              Math.round(m1 ? m1.clicks : 0),
              Math.round(m2 ? m2.clicks : 0),
            ]
          : [Math.round(m1 ? m1.orders : 0), Math.round(m1 ? m1.clicks : 0)]),
      ]);
    }
  }

  // Totals row
  if (rows.length > 0) {
    if (regionFilter === 'all') {
      const totalChange =
        y2 && grandTotalY2Usd > 0 && grandTotalY1Usd > 0
          ? (grandTotalY1Usd - grandTotalY2Usd) / grandTotalY2Usd
          : null;
      const totalRow: Array<string | number> = [
        `TOTAL (${rows.length} Events)`,
        '',
        '',
        '',
        Number(grandTotalY1Usd.toFixed(2)),
      ];
      if (y2) {
        totalRow.push(
          Number(grandTotalY2Usd.toFixed(2)),
          totalChange !== null ? Number(totalChange.toFixed(4)) : ''
        );
      }
      aoa.push(totalRow);
    } else {
      const totalChange =
        y2 && grandTotalY2Usd > 0 && grandTotalY1Usd > 0
          ? (grandTotalY1Usd - grandTotalY2Usd) / grandTotalY2Usd
          : null;
      aoa.push([
        `TOTAL (${rows.length} Events)`,
        '',
        regionFilter,
        Number(grandSingleY1Local.toFixed(2)),
        singleCurrency,
        Number(grandTotalY1Usd.toFixed(2)),
        ...(y2
          ? [
              Number(grandSingleY2Local.toFixed(2)),
              Number(grandTotalY2Usd.toFixed(2)),
              totalChange !== null ? Number(totalChange.toFixed(4)) : '',
              Math.round(grandSingleOrders1),
              Math.round(grandSingleOrders2),
              Math.round(grandSingleClicks1),
              Math.round(grandSingleClicks2),
            ]
          : [Math.round(grandSingleOrders1), Math.round(grandSingleClicks1)]),
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const startRow = 4;

  for (let r = startRow; r < aoa.length; r++) {
    if (regionFilter === 'all') {
      setCellFormat(ws, r, 3, y2 ? SIGNED_PCT_FMT : USD_FMT);
      setCellFormat(ws, r, 4, USD_FMT);
      if (y2) {
        setCellFormat(ws, r, 5, USD_FMT);
        setCellFormat(ws, r, 6, SIGNED_PCT_FMT);
      }
      const baseCol = y2 ? 7 : 5;
      const colsPerReg = isUsdMode ? (y2 ? 3 : 1) : y2 ? 4 : 2;
      const eventRow = r - startRow < rows.length ? rows[r - startRow] : null;
      if (eventRow) {
        regionsList.forEach((reg, idx) => {
          const c = baseCol + idx * colsPerReg;
          if (isUsdMode) {
            setCellFormat(ws, r, c, USD_FMT);
            if (y2) {
              setCellFormat(ws, r, c + 1, USD_FMT);
              setCellFormat(ws, r, c + 2, SIGNED_PCT_FMT);
            }
          } else {
            const m1 = eventRow.years[0]?.regions.find((x) => x.region === reg);
            const m2 = eventRow.years[1]?.regions.find((x) => x.region === reg);
            const curFmt = getCurrencyNumFmt(m1?.currency || m2?.currency || '$');
            setCellFormat(ws, r, c, curFmt);
            if (y2) {
              setCellFormat(ws, r, c + 2, curFmt);
              setCellFormat(ws, r, c + 3, SIGNED_PCT_FMT);
            }
          }
        });
      }
    } else {
      const eventRow = r - startRow < rows.length ? rows[r - startRow] : null;
      const m1 = eventRow?.years[0]?.regions.find((x) => x.region === regionFilter);
      const curFmt = getCurrencyNumFmt(m1?.currency || singleCurrency);
      setCellFormat(ws, r, 3, curFmt);
      setCellFormat(ws, r, 5, USD_FMT);
      if (y2) {
        setCellFormat(ws, r, 6, curFmt);
        setCellFormat(ws, r, 7, USD_FMT);
        setCellFormat(ws, r, 8, SIGNED_PCT_FMT);
        setCellFormat(ws, r, 9, INT_FMT);
        setCellFormat(ws, r, 10, INT_FMT);
        setCellFormat(ws, r, 11, INT_FMT);
        setCellFormat(ws, r, 12, INT_FMT);
      } else {
        setCellFormat(ws, r, 6, INT_FMT);
        setCellFormat(ws, r, 7, INT_FMT);
      }
    }
  }

  ws['!cols'] = autoFitColumns(aoa);
  return ws;
}

export function exportRegionComparisonExcel(input: RegionSheetInput): void {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const ws = buildRegionComparisonSheet(input);
  const tabName =
    input.breakdown === 'network_region'
      ? 'Network Comparison'
      : 'Region Comparison';
  XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(tabName, used));
  const yr = input.periodTab === 'prev' ? input.year - 1 : input.year;
  const modeSlug = input.breakdown === 'network_region' ? '-by-network' : '';
  XLSX.writeFile(
    wb,
    `event-${slugPart(input.eventId)}-${yr}${modeSlug}-regions.xlsx`
  );
}

export function exportEventPublishersExcel(input: PublishersSheetInput): void {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const ws = buildTopPublishersSheet(input);
  XLSX.utils.book_append_sheet(
    wb,
    ws,
    sanitizeSheetName('Top Publishers', used)
  );
  const sheetSlug =
    input.sheetFilter !== 'all' ? `-${slugPart(input.sheetFilterLabel)}` : '';
  const regSlug =
    input.regionFilter !== 'all' ? `-${slugPart(input.regionFilter)}` : '';
  const statusSlug =
    input.pubYoYFilter !== 'all' ? `-${input.pubYoYFilter}` : '';
  XLSX.writeFile(
    wb,
    `event-${slugPart(input.eventId)}-${input.year}${sheetSlug}${regSlug}${statusSlug}-publishers.xlsx`
  );
}

export function exportBestRegionPerEventExcel(
  input: BestPerEventSheetInput
): void {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const ws = buildBestRegionPerEventSheet(input);
  const tabName =
    input.breakdown === 'network_region'
      ? 'Best Network per Event'
      : 'Best Region per Event';
  XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(tabName, used));
  const y2Slug = input.y2 ? `-vs-${input.y2}` : '';
  const netSlug =
    input.networkFilter !== 'all' ? `-${slugPart(input.networkFilter)}` : '';
  const regSlug =
    input.regionFilter !== 'all' ? `-${slugPart(input.regionFilter)}` : '';
  const modeSlug = input.breakdown === 'network_region' ? '-by-network' : '';
  XLSX.writeFile(
    wb,
    `best-region-per-event-${input.y1}${y2Slug}${modeSlug}${netSlug}${regSlug}.xlsx`
  );
}

export function exportFullEventReportExcel(params: {
  regionSheet: RegionSheetInput;
  publishersSheet: PublishersSheetInput;
  bestPerEventSheet: BestPerEventSheetInput;
}): void {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const isNetworkMode = params.regionSheet.breakdown === 'network_region';

  XLSX.utils.book_append_sheet(
    wb,
    buildRegionComparisonSheet(params.regionSheet),
    sanitizeSheetName(
      isNetworkMode ? '1. Network Comparison' : '1. Region Comparison',
      used
    )
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildTopPublishersSheet(params.publishersSheet),
    sanitizeSheetName('2. Top Publishers', used)
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildBestRegionPerEventSheet(params.bestPerEventSheet),
    sanitizeSheetName(
      isNetworkMode ? '3. Best Network per Event' : '3. Best Region per Event',
      used
    )
  );

  const regSlug =
    params.publishersSheet.regionFilter !== 'all'
      ? `-${slugPart(params.publishersSheet.regionFilter)}`
      : '';
  const sheetSlug =
    params.publishersSheet.sheetFilter !== 'all'
      ? `-${slugPart(params.publishersSheet.sheetFilterLabel)}`
      : '';
  const modeSlug = isNetworkMode ? '-by-network' : '';

  XLSX.writeFile(
    wb,
    `event-report-${slugPart(params.regionSheet.eventId)}-${params.regionSheet.year}${modeSlug}${sheetSlug}${regSlug}.xlsx`
  );
}
