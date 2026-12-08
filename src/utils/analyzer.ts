import {
  DirectoryPublisher,
  LinkedSheet,
  PublisherConsistencyStats,
  PublisherInsight,
  PublisherMonthlyPoint,
  PublisherMonthlyRow,
  PublisherSegment,
  ThresholdConfig,
} from '../types/affiliate';
import { parseJoinDateMonth } from '../services/sheetsApi';

export const DEFAULT_THRESHOLDS: ThresholdConfig = {
  dropMinPriorRevenue: 200,
  dropMinPct: 40,
  risingMinRevenue: 50,
  risingMaxRevenue: 1500,
  highClicksMinClicks: 150,
  highClicksMaxConversionPct: 0.4,
  vipMinMonthlyRevenue: 2000,
};

export function formatCurrency(
  amount: number,
  currencySymbol = '$',
  compact = false
): string {
  const isSuffix = currencySymbol.length > 2;
  if (compact && Math.abs(amount) >= 1000) {
    const val = `${(amount / 1000).toFixed(1)}k`;
    return isSuffix ? `${val} ${currencySymbol}` : `${currencySymbol}${val}`;
  }
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return isSuffix
    ? `${formatted} ${currencySymbol}`
    : `${currencySymbol}${formatted}`;
}

export function formatInt(val: number): string {
  return Math.round(val).toLocaleString('en-US');
}

export function analyzePublishers(
  sheets: LinkedSheet[],
  thresholds: ThresholdConfig,
  focalMonthKey?: string,
  displayMonthKeys?: string[]
): PublisherInsight[] {
  const insights: PublisherInsight[] = [];
  const displaySet =
    displayMonthKeys && displayMonthKeys.length > 0
      ? new Set(displayMonthKeys)
      : null;
  const sortedDisplayKeys = displaySet
    ? Array.from(displaySet).sort()
    : null;
  const effectiveFocalKey =
    focalMonthKey && focalMonthKey !== 'all'
      ? focalMonthKey
      : sortedDisplayKeys
        ? sortedDisplayKeys[sortedDisplayKeys.length - 1]
        : 'all';

  for (const sheet of sheets) {
    if (sheet.publisherRows.length === 0) continue;

    // Determine complete chronological month list for this sheet
    const monthMap = new Map<string, string>();
    for (const s of sheet.summaryRows) {
      monthMap.set(s.monthKey, s.monthLabel);
    }
    for (const p of sheet.publisherRows) {
      monthMap.set(p.monthKey, p.monthLabel);
    }
    let orderedMonthKeys = Array.from(monthMap.keys()).sort();
    if (effectiveFocalKey && effectiveFocalKey !== 'all') {
      const idx = orderedMonthKeys.indexOf(effectiveFocalKey);
      if (idx === -1) {
        if (!displaySet) continue;
        orderedMonthKeys = orderedMonthKeys.filter(
          (k) => k <= effectiveFocalKey
        );
      } else {
        orderedMonthKeys = orderedMonthKeys.slice(0, idx + 1);
      }
    }
    if (orderedMonthKeys.length === 0) continue;

    const latestMonthKey = orderedMonthKeys[orderedMonthKeys.length - 1];
    const latestMonthLabel = monthMap.get(latestMonthKey) || latestMonthKey;
    const prevMonthKey =
      orderedMonthKeys.length > 1
        ? orderedMonthKeys[orderedMonthKeys.length - 2]
        : null;

    // Build directory fallback lookup by ID, normalized name, and compact name so Partner Details / All Partners emails always attach
    const dirById = new Map<string, DirectoryPublisher>();
    const dirByName = new Map<string, DirectoryPublisher>();
    const dirByCompact = new Map<string, DirectoryPublisher>();
    const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

    for (const d of sheet.directoryPublishers || []) {
      const norm = d.publisherName.toLowerCase().replace(/\s+/g, ' ').trim();
      if (norm) dirByName.set(norm, d);
      const cmp = compact(d.publisherName);
      if (cmp.length >= 3) dirByCompact.set(cmp, d);
      if (d.publisherId) {
        const cleanId = d.publisherId.trim().replace(/^0+/, '') || d.publisherId.trim();
        if (cleanId) dirById.set(cleanId.toLowerCase(), d);
      }
    }

    // Group rows by publisherKey within this sheet
    const byPub = new Map<string, PublisherMonthlyRow[]>();
    for (const row of sheet.publisherRows) {
      const arr = byPub.get(row.publisherKey) || [];
      arr.push(row);
      byPub.set(row.publisherKey, arr);
    }

    for (const [pubKey, rows] of byPub.entries()) {
      // Aggregate if a publisher appeared twice in the same month tab
      const rowByMonth = new Map<
        string,
        {
          revenue: number;
          commission: number;
          clicks: number;
          transactions: number;
          isNew?: boolean;
        }
      >();

      let displayName = rows[0].publisherName;
      const rowPubId = rows.find((r) => r.publisherId)?.publisherId;
      const normName = displayName.toLowerCase().replace(/\s+/g, ' ').trim();
      const cmpName = compact(displayName);
      const normId = rowPubId
        ? (rowPubId.trim().replace(/^0+/, '') || rowPubId.trim()).toLowerCase()
        : '';
      const dirMatch =
        (normId ? dirById.get(normId) : undefined) ||
        dirByName.get(normName) ||
        (cmpName.length >= 3 ? dirByCompact.get(cmpName) : undefined);

      const pubId = rowPubId || dirMatch?.publisherId;
      const email = rows.find((r) => r.email)?.email || dirMatch?.email;
      const country = rows.find((r) => r.country)?.country || dirMatch?.country;
      const mediaType = rows.find((r) => r.mediaType)?.mediaType || dirMatch?.mediaType;
      const joinDate = rows.find((r) => r.joinDate)?.joinDate || dirMatch?.joinDate;

      for (const r of rows) {
        if (r.publisherName.length > displayName.length) {
          displayName = r.publisherName;
        }
        const cur = rowByMonth.get(r.monthKey) || {
          revenue: 0,
          commission: 0,
          clicks: 0,
          transactions: 0,
          isNew: r.isNew,
        };
        cur.revenue += r.revenue;
        cur.commission += r.commission;
        cur.clicks += r.clicks;
        cur.transactions += r.transactions;
        if (r.isNew !== undefined) cur.isNew = r.isNew;
        rowByMonth.set(r.monthKey, cur);
      }

      // Build complete timeline across all sheet months from first seen onward (or full sheet range)
      const history: PublisherMonthlyPoint[] = orderedMonthKeys.map((mk) => {
        const m = rowByMonth.get(mk);
        const clicks = m?.clicks ?? 0;
        const tx = m?.transactions ?? 0;
        const rev = m?.revenue ?? 0;
        const comm = m?.commission ?? 0;
        const cr = clicks > 0 ? Number(((tx / clicks) * 100).toFixed(2)) : 0;
        return {
          monthKey: mk,
          monthLabel: monthMap.get(mk) || mk,
          revenue: rev,
          commission: comm,
          clicks,
          transactions: tx,
          conversionRate: cr,
          isNew: m?.isNew,
        };
      });

      const latestPoint = history[history.length - 1];
      const prevPoint =
        prevMonthKey && history.length > 1 ? history[history.length - 2] : null;

      const latestRevenue = latestPoint.revenue;
      const prevRevenue = prevPoint ? prevPoint.revenue : 0;
      const latestClicks = latestPoint.clicks;
      const latestTransactions = latestPoint.transactions;

      const totalRevenue = history.reduce((acc, h) => acc + h.revenue, 0);
      const totalCommission = history.reduce((acc, h) => acc + h.commission, 0);
      const totalClicks = history.reduce((acc, h) => acc + h.clicks, 0);
      const totalTransactions = history.reduce(
        (acc, h) => acc + h.transactions,
        0
      );

      // Prior points (excluding latest month)
      const priorPoints = history.slice(0, -1);
      const activePriorPoints = priorPoints.filter((p) => p.revenue > 0);
      const avgPriorRevenue =
        activePriorPoints.length > 0
          ? activePriorPoints.reduce((a, b) => a + b.revenue, 0) /
            activePriorPoints.length
          : 0;

      let peakRevenue = 0;
      let peakMonthLabel = latestMonthLabel;
      for (const h of history) {
        if (h.revenue > peakRevenue) {
          peakRevenue = h.revenue;
          peakMonthLabel = h.monthLabel;
        }
      }

      // Prior peak (before latest month)
      let priorPeakRevenue = 0;
      let priorPeakMonth = '';
      for (const h of priorPoints) {
        if (h.revenue > priorPeakRevenue) {
          priorPeakRevenue = h.revenue;
          priorPeakMonth = h.monthLabel;
        }
      }

      const momChangePct =
        prevRevenue > 0
          ? Number((((latestRevenue - prevRevenue) / prevRevenue) * 100).toFixed(1))
          : null;

      const dropFromPeakPct =
        priorPeakRevenue > 0
          ? Number(
              (((latestRevenue - priorPeakRevenue) / priorPeakRevenue) * 100).toFixed(
                1
              )
            )
          : null;

      // Consecutive zero-revenue months ending at latest
      let consecutiveZeroMonths = 0;
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].revenue === 0 && history[i].transactions === 0) {
          consecutiveZeroMonths++;
        } else {
          break;
        }
      }

      // Consecutive growth months ending at latest
      let consecutiveGrowthMonths = 0;
      for (let i = history.length - 1; i > 0; i--) {
        if (
          history[i].revenue > history[i - 1].revenue &&
          history[i - 1].revenue > 0
        ) {
          consecutiveGrowthMonths++;
        } else {
          break;
        }
      }

      const latestCr =
        latestClicks > 0
          ? Number(((latestTransactions / latestClicks) * 100).toFixed(2))
          : 0;

      const overallCr =
        totalClicks > 0
          ? Number(((totalTransactions / totalClicks) * 100).toFixed(2))
          : 0;

      // Evaluate flags
      const secondaryFlags: PublisherSegment[] = [];

      const hadMeaningfulPriorSales =
        priorPeakRevenue >= thresholds.dropMinPriorRevenue ||
        avgPriorRevenue >= thresholds.dropMinPriorRevenue;

      const prevMonthLabel = prevPoint ? prevPoint.monthLabel : 'previous month';

      const droppedFromPrev =
        prevRevenue >= thresholds.dropMinPriorRevenue &&
        momChangePct !== null &&
        momChangePct <= -thresholds.dropMinPct;

      // Only flag multi-month peak drop if the publisher isn't already rebounding strongly (> +5% MoM)
      const isReboundingMoM = momChangePct !== null && momChangePct > 5;
      const droppedFromPeak =
        hadMeaningfulPriorSales &&
        !isReboundingMoM &&
        dropFromPeakPct !== null &&
        dropFromPeakPct <= -thresholds.dropMinPct &&
        latestRevenue < avgPriorRevenue * 0.7;

      const goneZero = hadMeaningfulPriorSales && latestRevenue === 0;

      const isDropped = goneZero || droppedFromPrev || droppedFromPeak;

      const isHighClicksLowSales =
        latestClicks >= thresholds.highClicksMinClicks &&
        (latestTransactions === 0 ||
          latestCr <= thresholds.highClicksMaxConversionPct);

      const isRising =
        !isDropped &&
        latestRevenue >= thresholds.risingMinRevenue &&
        latestRevenue <= thresholds.risingMaxRevenue &&
        (consecutiveGrowthMonths >= 1 ||
          (prevRevenue > 0 && latestRevenue >= prevRevenue * 0.95) ||
          activePriorPoints.length >= 1);

      const isTop =
        !isDropped &&
        (latestRevenue >= thresholds.vipMinMonthlyRevenue ||
          (avgPriorRevenue >= thresholds.vipMinMonthlyRevenue &&
            latestRevenue >= avgPriorRevenue * 0.75));

      const firstActiveIndex = history.findIndex(
        (h) => h.revenue > 0 || h.clicks > 0
      );
      const isNew =
        latestPoint.isNew === true ||
        (firstActiveIndex >= Math.max(0, history.length - 2) &&
          latestRevenue > 0 &&
          priorPoints.every((p) => p.revenue === 0));

      // Compute full-timeline consistency metrics across up to 2+ years of history
      let firstActiveIdx = -1;
      let lastActiveIdx = -1;
      let longestSalesStreak = 0;
      let runningStreak = 0;
      const activeRevs: number[] = [];

      for (let i = 0; i < history.length; i++) {
        const rev = history[i].revenue;
        if (rev > 0) {
          if (firstActiveIdx === -1) firstActiveIdx = i;
          lastActiveIdx = i;
          activeRevs.push(rev);
          runningStreak++;
          if (runningStreak > longestSalesStreak) {
            longestSalesStreak = runningStreak;
          }
        } else {
          runningStreak = 0;
        }
      }

      let currentSalesStreak = 0;
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].revenue > 0) {
          currentSalesStreak++;
        } else {
          break;
        }
      }

      const activeSalesMonths = activeRevs.length;
      const tenureMonths =
        firstActiveIdx !== -1 ? history.length - firstActiveIdx : 0;
      const consistencyPct =
        tenureMonths > 0
          ? Math.round((activeSalesMonths / tenureMonths) * 100)
          : 0;
      const sheetCoveragePct =
        history.length > 0
          ? Math.round((activeSalesMonths / history.length) * 100)
          : 0;
      const avgActiveMonthlyRevenue =
        activeSalesMonths > 0
          ? activeRevs.reduce((a, b) => a + b, 0) / activeSalesMonths
          : 0;
      const minActiveMonthlyRevenue =
        activeSalesMonths > 0 ? Math.min(...activeRevs) : 0;
      const maxActiveMonthlyRevenue =
        activeSalesMonths > 0 ? Math.max(...activeRevs) : 0;
      const activeLatestMo = history[history.length - 1]?.revenue > 0;
      const activeRecent2Mo = history.slice(-2).some((h) => h.revenue > 0);

      let stabilityGrade: 'steady' | 'consistent' | 'seasonal' = 'seasonal';
      if (activeSalesMonths >= 2 && avgActiveMonthlyRevenue > 0) {
        const variance =
          activeRevs.reduce(
            (sum, val) => sum + Math.pow(val - avgActiveMonthlyRevenue, 2),
            0
          ) / activeSalesMonths;
        const cv = Math.sqrt(variance) / avgActiveMonthlyRevenue;
        if (consistencyPct >= 85 && cv <= 0.75) {
          stabilityGrade = 'steady';
        } else if (consistencyPct >= 70) {
          stabilityGrade = 'consistent';
        }
      } else if (consistencyPct >= 70) {
        stabilityGrade = 'consistent';
      }

      const consistency: PublisherConsistencyStats = {
        trackedMonths: history.length,
        tenureMonths,
        activeSalesMonths,
        consistencyPct,
        sheetCoveragePct,
        currentSalesStreak,
        longestSalesStreak,
        avgActiveMonthlyRevenue,
        minActiveMonthlyRevenue,
        maxActiveMonthlyRevenue,
        firstActiveMonthKey:
          firstActiveIdx !== -1 ? history[firstActiveIdx].monthKey : '',
        firstActiveMonthLabel:
          firstActiveIdx !== -1 ? history[firstActiveIdx].monthLabel : '',
        lastActiveMonthKey:
          lastActiveIdx !== -1 ? history[lastActiveIdx].monthKey : '',
        lastActiveMonthLabel:
          lastActiveIdx !== -1 ? history[lastActiveIdx].monthLabel : '',
        activeLatestMo,
        activeRecent2Mo,
        stabilityGrade,
      };

      const minDefaultConsistentMonths = Math.min(6, Math.max(3, history.length));
      const isLongTermConsistent =
        activeSalesMonths >= minDefaultConsistentMonths &&
        consistencyPct >= 70 &&
        activeRecent2Mo;

      if (isDropped) secondaryFlags.push('dropped');
      if (isHighClicksLowSales) secondaryFlags.push('high_clicks');
      if (isRising) secondaryFlags.push('rising');
      if (isTop) secondaryFlags.push('top');
      if (isNew) secondaryFlags.push('new');
      if (isLongTermConsistent) secondaryFlags.push('consistent');

      // Determine primary segment priority
      let segment: PublisherSegment = 'stable';
      let reasonSummary = 'Steady performance in latest period';
      let recommendedAction = 'Monitor monthly performance';

      const cur = sheet.currency || '$';

      if (isDropped) {
        segment = 'dropped';
        if (goneZero) {
          reasonSummary = `Zero sales in ${latestMonthLabel} (peaked at ${formatCurrency(
            priorPeakRevenue,
            cur
          )} in ${priorPeakMonth})`;
          recommendedAction =
            'Send recovery check-in email, verify tracking links & offer fresh incentive';
        } else if (droppedFromPrev && momChangePct !== null) {
          const dropPctDisplay = Math.abs(momChangePct).toFixed(0);
          reasonSummary = `Down ${dropPctDisplay}% vs ${prevMonthLabel} (${formatCurrency(
            prevRevenue,
            cur
          )} -> ${formatCurrency(latestRevenue, cur)})`;
          recommendedAction =
            'Reach out to diagnose traffic drop and share top-converting promos';
        } else {
          const dropPctDisplay = Math.abs(dropFromPeakPct ?? 0).toFixed(0);
          reasonSummary = `Down ${dropPctDisplay}% vs ${priorPeakMonth} peak (${formatCurrency(
            priorPeakRevenue,
            cur
          )} -> ${formatCurrency(latestRevenue, cur)})`;
          recommendedAction =
            'Reach out to diagnose multi-month decline and share fresh offers';
        }
      } else if (isHighClicksLowSales) {
        segment = 'high_clicks';
        reasonSummary = `${formatInt(latestClicks)} clicks in ${latestMonthLabel} with ${
          latestTransactions === 0 ? '0 sales' : `${latestCr}% CR`
        }`;
        recommendedAction =
          'Audit landing page/promo code alignment and offer higher-converting deal';
      } else if (isTop) {
        segment = 'top';
        reasonSummary = `Top revenue driver at ${formatCurrency(
          latestRevenue,
          cur
        )} in ${latestMonthLabel}`;
        recommendedAction =
          'Maintain VIP relationship and protect placement share';
      } else if (isRising) {
        segment = 'rising';
        if (consecutiveGrowthMonths >= 1 && prevRevenue > 0) {
          reasonSummary = `Growing from ${formatCurrency(
            prevRevenue,
            cur
          )} to ${formatCurrency(latestRevenue, cur)} (+${(
            momChangePct ?? 0
          ).toFixed(0)}%)`;
        } else {
          reasonSummary = `Consistent micro-publisher at ${formatCurrency(
            latestRevenue,
            cur
          )}/mo`;
        }
        recommendedAction =
          'Send boost email with exclusive code or commission tier bump to scale';
      } else if (isNew) {
        segment = 'new';
        reasonSummary = `Newly active in ${latestMonthLabel} (${formatCurrency(
          latestRevenue,
          cur
        )})`;
        recommendedAction =
          'Welcome publisher and share brand assets & starter offers';
      }

      let parsedJoin = parseJoinDateMonth(joinDate);
      if (!parsedJoin) {
        const explicitNewMonth = history.find((h) => h.isNew === true);
        if (explicitNewMonth) {
          parsedJoin = {
            monthKey: explicitNewMonth.monthKey,
            monthLabel: explicitNewMonth.monthLabel,
          };
        }
      }

      const finalHistory = displaySet
        ? history.filter((h) => displaySet.has(h.monthKey))
        : history;
      if (finalHistory.length === 0) continue;

      const finalLatest = finalHistory[finalHistory.length - 1];
      const finalPrev =
        finalHistory.length > 1
          ? finalHistory[finalHistory.length - 2]
          : prevPoint;
      const finalTotalRevenue = displaySet
        ? finalHistory.reduce((acc, h) => acc + h.revenue, 0)
        : totalRevenue;
      const finalTotalCommission = displaySet
        ? finalHistory.reduce((acc, h) => acc + h.commission, 0)
        : totalCommission;
      const finalTotalClicks = displaySet
        ? finalHistory.reduce((acc, h) => acc + h.clicks, 0)
        : totalClicks;
      const finalTotalTransactions = displaySet
        ? finalHistory.reduce((acc, h) => acc + h.transactions, 0)
        : totalTransactions;
      const finalPrevRevenue = finalPrev ? finalPrev.revenue : 0;
      const finalMom =
        displaySet && finalHistory.length > 1
          ? finalPrevRevenue > 0
            ? Number(
                (
                  ((finalLatest.revenue - finalPrevRevenue) /
                    finalPrevRevenue) *
                  100
                ).toFixed(1)
              )
            : null
          : momChangePct;
      const finalOverallCr =
        finalTotalClicks > 0
          ? Number(
              ((finalTotalTransactions / finalTotalClicks) * 100).toFixed(2)
            )
          : 0;

      insights.push({
        uid: `${sheet.id}::${pubKey}`,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherKey: pubKey,
        publisherName: displayName,
        publisherId: pubId,
        email,
        country,
        mediaType,
        joinDate,
        joiningMonth: parsedJoin?.monthLabel,
        joiningMonthKey: parsedJoin?.monthKey,
        segment,
        secondaryFlags,
        reasonSummary,
        recommendedAction,
        history: finalHistory,
        latestMonthKey: finalLatest.monthKey,
        latestMonthLabel: finalLatest.monthLabel,
        latestRevenue: finalLatest.revenue,
        prevRevenue: finalPrevRevenue,
        peakRevenue,
        peakMonthLabel,
        avgPriorRevenue,
        totalRevenue: finalTotalRevenue,
        totalCommission: finalTotalCommission,
        latestClicks: finalLatest.clicks,
        totalClicks: finalTotalClicks,
        latestTransactions: finalLatest.transactions,
        totalTransactions: finalTotalTransactions,
        conversionRate:
          finalLatest.clicks > 0
            ? finalLatest.conversionRate
            : finalOverallCr,
        momChangePct: finalMom,
        dropFromPeakPct,
        consecutiveZeroMonths,
        consecutiveGrowthMonths,
        consistency,
      });
    }
  }

  return insights;
}

export function buildPerformanceTableText(pub: PublisherInsight): string {
  const cur = pub.currency || '$';
  const rows = pub.history.map((h) => ({
    month: h.monthLabel,
    revenue: formatCurrency(h.revenue, cur),
    clicks: formatInt(h.clicks),
    sales: formatInt(h.transactions),
    cr: `${h.conversionRate.toFixed(2)}%`,
  }));

  const overallCr =
    pub.totalClicks > 0
      ? (pub.totalTransactions / pub.totalClicks) * 100
      : pub.conversionRate;

  const totalRow = {
    month: 'Total',
    revenue: formatCurrency(pub.totalRevenue, cur),
    clicks: formatInt(pub.totalClicks),
    sales: formatInt(pub.totalTransactions),
    cr: `${overallCr.toFixed(2)}%`,
  };

  const allRows = [
    {
      month: 'Month',
      revenue: 'Revenue',
      clicks: 'Clicks',
      sales: 'Sales',
      cr: 'CR %',
    },
    ...rows,
    totalRow,
  ];

  const wMonth = Math.max(...allRows.map((r) => r.month.length));
  const wRev = Math.max(...allRows.map((r) => r.revenue.length));
  const wClicks = Math.max(...allRows.map((r) => r.clicks.length));
  const wSales = Math.max(...allRows.map((r) => r.sales.length));
  const wCr = Math.max(...allRows.map((r) => r.cr.length));

  const formatRow = (r: {
    month: string;
    revenue: string;
    clicks: string;
    sales: string;
    cr: string;
  }) =>
    `${r.month.padEnd(wMonth)} | ${r.revenue.padStart(wRev)} | ${r.clicks.padStart(
      wClicks
    )} | ${r.sales.padStart(wSales)} | ${r.cr.padStart(wCr)}`;

  const divider = `${'-'.repeat(wMonth)}-+-${'-'.repeat(wRev)}-+-${'-'.repeat(
    wClicks
  )}-+-${'-'.repeat(wSales)}-+-${'-'.repeat(wCr)}`;

  const idPart = pub.publisherId ? ` · ID ${pub.publisherId}` : '';
  const joinPart =
    pub.joiningMonth || pub.joinDate
      ? ` · Joined ${pub.joiningMonth || pub.joinDate}`
      : '';

  const lines = [
    `Sales & Performance Summary — ${pub.publisherName} (${pub.network} ${pub.region}${idPart}${joinPart}):`,
    formatRow(allRows[0]),
    divider,
    ...rows.map(formatRow),
  ];

  if (rows.length > 0) {
    lines.push(divider);
    lines.push(formatRow(totalRow));
  }

  return lines.join('\n');
}

export function buildPerformanceTableHtml(pub: PublisherInsight): string {
  const cur = pub.currency || '$';
  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const overallCr =
    pub.totalClicks > 0
      ? (pub.totalTransactions / pub.totalClicks) * 100
      : pub.conversionRate;

  const idPart = pub.publisherId ? ` · ID ${pub.publisherId}` : '';
  const joinPart =
    pub.joiningMonth || pub.joinDate
      ? ` · Joined ${pub.joiningMonth || pub.joinDate}`
      : '';

  const bodyRows = pub.history
    .map(
      (h) => `<tr>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:left;">${escapeHtml(h.monthLabel)}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatCurrency(h.revenue, cur))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatInt(h.clicks))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatInt(h.transactions))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${h.conversionRate.toFixed(2)}%</td>
    </tr>`
    )
    .join('');

  return `<p style="margin:12px 0 6px;font-weight:600;color:#0f172a;">Sales &amp; Performance Summary — ${escapeHtml(
    pub.publisherName
  )} (${escapeHtml(pub.network)} ${escapeHtml(pub.region)}${escapeHtml(idPart)}${escapeHtml(joinPart)})</p>
<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px;color:#0f172a;margin-bottom:12px;">
  <thead>
    <tr style="background:#f1f5f9;">
      <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Month</th>
      <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:right;">Revenue</th>
      <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:right;">Clicks</th>
      <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:right;">Sales</th>
      <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:right;">CR %</th>
    </tr>
  </thead>
  <tbody>
    ${bodyRows}
    <tr style="background:#f8fafc;font-weight:700;">
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:left;">Total</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatCurrency(pub.totalRevenue, cur))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatInt(pub.totalClicks))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatInt(pub.totalTransactions))}</td>
      <td style="padding:6px 10px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${overallCr.toFixed(2)}%</td>
    </tr>
  </tbody>
</table>`;
}

export function buildOutreachTemplate(
  pub: PublisherInsight,
  options?: {
    promoCode?: string;
    commissionBump?: string;
    senderName?: string;
    includePerformanceTable?: boolean;
    outreachContext?: PublisherSegment;
  }
): { subject: string; body: string } {
  const cur = pub.currency || '$';
  const sender = options?.senderName?.trim() || 'Affiliate Partnerships Team';
  const includeTable = options?.includePerformanceTable !== false;
  const tableBlock =
    includeTable && pub.history.length > 0
      ? `\n\n${buildPerformanceTableText(pub)}`
      : '';

  const promoLine = options?.promoCode?.trim()
    ? `We can set you up with an exclusive code (${options.promoCode.trim()}) for your audience.`
    : 'We can set up an exclusive promo code or custom landing page for your audience.';
  const bumpLine = options?.commissionBump?.trim()
    ? `We are also happy to offer a ${options.commissionBump.trim()} commission boost for the next 60 days.`
    : 'We are also open to offering a temporary commission tier boost if you can feature us in a top placement.';

  if (options?.outreachContext === 'consistent' && pub.consistency) {
    const c = pub.consistency;
    return {
      subject: `Thank you for ${c.activeSalesMonths} consistent months — let's scale ${pub.network} (${pub.region})`,
      body: `Hi ${pub.publisherName} team,

Thank you for being one of our most reliable long-term partners on ${pub.network} (${pub.region})! Looking across your performance since ${c.firstActiveMonthLabel || 'joining'}, you have generated sales in ${c.activeSalesMonths} out of ${c.tenureMonths} months (${c.consistencyPct}% consistency), averaging ${formatCurrency(
        c.avgActiveMonthlyRevenue,
        cur
      )}/month (${formatCurrency(pub.totalRevenue, cur)} total).${tableBlock}

Because you consistently drive results for our brand, we'd love to reward your partnership and help you scale even further:
1. ${promoLine}
2. ${bumpLine}

Let us know what upcoming placements, newsletters, or hero spots you have open and we'll send tailored offers right away.

Best regards,
${sender}`,
    };
  }

  if (pub.segment === 'dropped') {
    const refAmount =
      pub.prevRevenue > pub.peakRevenue * 0.5 ? pub.prevRevenue : pub.peakRevenue;
    const refMonth =
      pub.prevRevenue > pub.peakRevenue * 0.5
        ? 'recently'
        : `in ${pub.peakMonthLabel}`;
    return {
      subject: `Quick check-in on your ${pub.network} (${pub.region}) performance`,
      body: `Hi ${pub.publisherName} team,

Hope you're doing well!

I was reviewing our ${pub.network} (${pub.region}) affiliate program for ${pub.latestMonthLabel} and noticed your sales dipped compared to earlier months (${formatCurrency(
        refAmount,
        cur
      )} ${refMonth} vs ${formatCurrency(pub.latestRevenue, cur)} in ${
        pub.latestMonthLabel
      }).${tableBlock}

I wanted to check in and make sure nothing broke on your tracking links or promo codes, and see if we can help get performance back up. ${promoLine}

${bumpLine}

Let me know what would help most on your end—happy to send over updated banners, top-converting product links, or set up a quick call.

Best regards,
${sender}`,
    };
  }

  if (pub.segment === 'high_clicks') {
    return {
      subject: `Turning your ${formatInt(
        pub.latestClicks
      )} clicks into sales — ${pub.network} (${pub.region})`,
      body: `Hi ${pub.publisherName} team,

Thank you for sending strong traffic to our ${pub.network} (${
        pub.region
      }) program—you drove ${formatInt(pub.latestClicks)} clicks in ${
        pub.latestMonthLabel
      }!

We noticed those clicks didn't convert into sales as expected (${
        pub.latestTransactions
      } recorded sales), which usually means either an expired offer is still live, a tracking parameter needs checking, or the landing page doesn't match what your visitors expect.${tableBlock}

Let's fix that together so your traffic earns properly:
1. Double-check that your affiliate link & deeplinks are pointing to our highest-converting page.
2. ${promoLine}
3. ${bumpLine}

Reply with the URL or placement you're using and I'll send over the best-converting offer link right away.

Best regards,
${sender}`,
    };
  }

  if (pub.segment === 'rising') {
    return {
      subject: `Boosting your growth on ${pub.network} (${pub.region})`,
      body: `Hi ${pub.publisherName} team,

I noticed your steady progress on our ${pub.network} (${
        pub.region
      }) affiliate program—reaching ${formatCurrency(
        pub.latestRevenue,
        cur
      )} in ${pub.latestMonthLabel}.${tableBlock}

We love working with growing partners and would love to help you scale from hundreds to thousands in monthly sales. ${promoLine}

${bumpLine}

Would you be open to testing a newsletter feature, homepage spot, or refreshed review placement this month? Let me know what assets or offers you need.

Best regards,
${sender}`,
    };
  }

  return {
    subject: `Partnership update & fresh offers — ${pub.network} (${pub.region})`,
    body: `Hi ${pub.publisherName} team,

Thank you for your continued partnership on our ${pub.network} (${
      pub.region
    }) affiliate program (${formatCurrency(pub.latestRevenue, cur)} in ${
      pub.latestMonthLabel
    }).${tableBlock}

We have updated offers and creatives available this month. ${promoLine}

${bumpLine}

Let me know if you'd like early access to upcoming campaigns or custom assets.

Best regards,
${sender}`,
  };
}
