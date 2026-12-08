import * as XLSX from 'xlsx';
import { BonusProgramConfig } from '../types/affiliate';
import { BonusCandidateRow, BonusEvaluationSummary } from './bonusProgram';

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

function autoFitColumns(
  aoa: Array<Array<string | number>>,
  minWidth = 10,
  maxWidth = 40
): Array<{ wch: number }> {
  const colCount = aoa.reduce((max, row) => Math.max(max, row.length), 0);
  const widths: number[] = new Array(colCount).fill(minWidth);
  for (let r = 0; r < aoa.length; r++) {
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
  rowIdx: number,
  colIdx: number,
  numFmt: string
) {
  const addr = XLSX.utils.encode_cell({ r: rowIdx, c: colIdx });
  const cell = ws[addr];
  if (cell && cell.t === 'n') {
    cell.z = numFmt;
  }
}

export interface BonusExcelExportInput {
  rows: BonusCandidateRow[];
  summary: BonusEvaluationSummary;
  config: BonusProgramConfig;
  filterSummary: string;
}

function formatStatusLabel(status: BonusCandidateRow['status']): string {
  switch (status) {
    case 'eligible':
      return 'Eligible';
    case 'close_to_target':
      return 'Close to Target';
    case 'in_progress':
      return 'In Progress';
    case 'missed':
      return 'Window Ended';
    default:
      return 'No Activity';
  }
}

function formatPayoutLabel(
  row: BonusCandidateRow
): string {
  if (row.status !== 'eligible') return '—';
  if (row.payoutStatus === 'paid') return 'Paid';
  if (row.payoutStatus === 'approved') return 'Approved';
  return 'Pending Payout';
}

export function exportBonusProgramExcel(input: BonusExcelExportInput): void {
  const { rows, summary, config, filterSummary } = input;
  const usedNames = new Set<string>();
  const wb = XLSX.utils.book_new();

  // Sheet 1: Publishers Tracker
  const headers = [
    '#',
    'Publisher',
    'Publisher ID',
    'Network',
    'Region',
    'Sheet',
    'Join Date',
    'Joining Month',
    'Eligibility Status',
    'Qualified Tier',
    'Bonus Reward',
    'Payout Status',
    '30d / Month 1 Period',
    '30d / Month 1 Sales (Local)',
    'Currency',
    '30d / Month 1 Sales (USD)',
    '2-Mo / 60d Period',
    '2-Mo / 60d Sales (Local)',
    '2-Mo / 60d Sales (USD)',
    '2-Mo Clicks',
    '2-Mo Orders',
    'Next Tier Progress',
    'Remaining to Next (USD)',
    'Email',
  ];

  const total30dUsd = rows.reduce((s, r) => s + r.sales30dUsd, 0);
  const total60dUsd = rows.reduce((s, r) => s + r.sales60dUsd, 0);
  const totalClicks = rows.reduce((s, r) => s + r.clicks60d, 0);
  const totalOrders = rows.reduce((s, r) => s + r.orders60d, 0);

  const aoa: Array<Array<string | number>> = [
    ['New Publisher Bonus Program — Eligibility & Payout Tracker'],
    [
      `Generated: ${new Date().toISOString().slice(0, 10)} | Filters: ${filterSummary} | Eligible: ${rows.filter((r) => r.status === 'eligible').length} of ${rows.length}`,
    ],
    [],
    headers,
    [
      '',
      `TOTAL (${rows.length} publishers)`,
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
      Number(total30dUsd.toFixed(2)),
      '',
      '',
      Number(total60dUsd.toFixed(2)),
      Math.round(totalClicks),
      Math.round(totalOrders),
      '',
      '',
      '',
    ],
  ];

  rows.forEach((row, idx) => {
    aoa.push([
      idx + 1,
      row.publisherName,
      row.publisherId || '',
      row.network,
      row.region,
      row.sheetName,
      row.joinDateDisplay,
      row.joiningMonthLabel,
      formatStatusLabel(row.status),
      row.highestQualifiedTier ? row.highestQualifiedTier.name : '—',
      row.earnedRewardLabel || '—',
      formatPayoutLabel(row),
      row.period30dLabel,
      Number(row.sales30dLocal.toFixed(2)),
      row.currency,
      Number(row.sales30dUsd.toFixed(2)),
      row.period60dLabel,
      Number(row.sales60dLocal.toFixed(2)),
      Number(row.sales60dUsd.toFixed(2)),
      Math.round(row.clicks60d),
      Math.round(row.orders60d),
      row.nextTier
        ? `${Number((row.progressToNextPct / 100).toFixed(3))}`
        : 1,
      row.nextTier ? Number(row.remainingUsdToNext.toFixed(2)) : 0,
      row.email || '',
    ]);
  });

  // Fix numeric Next Tier Progress column for proper percentage format
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    aoa[5 + i][21] = r.nextTier
      ? Number((r.progressToNextPct / 100).toFixed(4))
      : 1;
  }

  const ws1 = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 4; r < aoa.length; r++) {
    const row = r >= 5 ? rows[r - 5] : null;
    if (row) {
      setCellFormat(ws1, r, 13, getCurrencyNumFmt(row.currency));
      setCellFormat(ws1, r, 17, getCurrencyNumFmt(row.currency));
    }
    setCellFormat(ws1, r, 15, USD_FMT);
    setCellFormat(ws1, r, 18, USD_FMT);
    setCellFormat(ws1, r, 19, INT_FMT);
    setCellFormat(ws1, r, 20, INT_FMT);
    setCellFormat(ws1, r, 21, PCT_FMT);
    setCellFormat(ws1, r, 22, USD_FMT);
  }
  ws1['!cols'] = autoFitColumns(aoa);
  XLSX.utils.book_append_sheet(
    wb,
    ws1,
    sanitizeSheetName('Bonus Tracker', usedNames)
  );

  // Sheet 2: Program Tier Rules & Summary
  const cohortDesc =
    config.cohortScope === 'from_month'
      ? config.earliestJoinMonthKey
        ? `From ${config.earliestJoinMonthKey} onwards`
        : 'All Joined Months'
      : config.cohortScope === 'latest_1_month'
        ? `Latest Month (${summary.activeCohortMonths.map((m) => m.monthLabel).join(', ') || 'Latest'})`
        : `Latest 2 Months (${summary.activeCohortMonths.map((m) => m.monthLabel).join(' – ') || 'Latest 2 Mo'})`;

  const rulesAoa: Array<Array<string | number>> = [
    ['New Publisher Bonus Program — Configured Tiers & Summary'],
    [
      `Award Mode: ${config.awardMode === 'cumulative' ? 'Cumulative (All Reached Tiers)' : 'Highest Tier Reached'} | Eligible Cohort: ${cohortDesc}`,
    ],
    [],
    ['Tier', 'Tier Name', 'Status', 'Window', 'Target Sales (USD)', 'Bonus Reward', 'Eligible Publishers'],
    ...config.tiers.map((t, idx) => [
      `Bonus ${idx + 1}`,
      t.name,
      t.enabled ? 'Active' : 'Disabled',
      t.windowType === '30d' ? 'Within 30 Days (Month 1)' : 'Within 2 Months (60 Days)',
      Number(t.targetSalesUsd.toFixed(2)),
      t.bonusReward,
      summary.tierCounts[t.id],
    ]),
    [],
    ['Summary Metric', 'Count / Value'],
    ['Total Eligible Publishers', summary.eligibleCount],
    ['Pending Payout Review', summary.pendingPayoutCount],
    ['Approved for Payout', summary.approvedCount],
    ['Paid', summary.paidCount],
    ['Close to Target (>=60%)', summary.closeToTargetCount],
    ['Qualified Sales (USD)', Number(summary.totalQualifiedSalesUsd.toFixed(2))],
  ];

  const ws2 = XLSX.utils.aoa_to_sheet(rulesAoa);
  for (let r = 4; r < 4 + config.tiers.length; r++) {
    setCellFormat(ws2, r, 4, USD_FMT);
    setCellFormat(ws2, r, 6, INT_FMT);
  }
  setCellFormat(ws2, 4 + config.tiers.length + 7, 1, USD_FMT);
  ws2['!cols'] = autoFitColumns(rulesAoa);
  XLSX.utils.book_append_sheet(
    wb,
    ws2,
    sanitizeSheetName('Bonus Tiers & Summary', usedNames)
  );

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `new_publisher_bonus_program_${today}.xlsx`);
}
