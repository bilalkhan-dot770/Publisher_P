import {
  LinkedSheet,
  PublisherInsight,
  PublisherMonthlyPoint,
} from '../types/affiliate';
import {
  buildPerformanceTableText,
  formatCurrency,
  formatInt,
} from './analyzer';

export type ThreeMonthStatus =
  | 'growing'
  | 'dropped'
  | 'clicks_only'
  | 'zero'
  | 'steady';

export interface ThreeMonthMonthCell {
  monthKey: string;
  monthLabel: string;
  shortLabel: string;
  revenue: number;
  clicks: number;
  transactions: number;
}

export interface ThreeMonthPublisherRow {
  uid: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherName: string;
  publisherId?: string;
  email?: string;
  last3Months: ThreeMonthMonthCell[];
  total3MSales: number;
  total3MClicks: number;
  total3MOrders: number;
  prev2MAvgSales: number;
  latestMonthSales: number;
  trendPct: number | null;
  status: ThreeMonthStatus;
  statusReason: string;
  insight: PublisherInsight;
}

function shortMonthLabel(label: string): string {
  return label.replace(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/, '$1 $2');
}

function getSheetLast3Months(
  sheet: LinkedSheet
): Array<{ monthKey: string; monthLabel: string }> {
  const map = new Map<string, string>();
  for (const s of sheet.summaryRows) {
    if (
      s.totalRevenue > 0 ||
      s.totalCommission > 0 ||
      s.totalClicks > 0 ||
      s.transactions > 0
    ) {
      map.set(s.monthKey, s.monthLabel);
    }
  }
  for (const p of sheet.publisherRows) {
    map.set(p.monthKey, p.monthLabel);
  }
  const sorted = Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));
  return sorted.slice(-3);
}

function classifyThreeMonth(
  last3: ThreeMonthMonthCell[],
  currency: string
): {
  status: ThreeMonthStatus;
  total3MSales: number;
  total3MClicks: number;
  total3MOrders: number;
  prev2MAvgSales: number;
  latestMonthSales: number;
  trendPct: number | null;
  statusReason: string;
} {
  const total3MSales = last3.reduce((s, m) => s + m.revenue, 0);
  const total3MClicks = last3.reduce((s, m) => s + m.clicks, 0);
  const total3MOrders = last3.reduce((s, m) => s + m.transactions, 0);

  if (total3MSales <= 0 && total3MOrders <= 0 && total3MClicks <= 0) {
    return {
      status: 'zero',
      total3MSales: 0,
      total3MClicks: 0,
      total3MOrders: 0,
      prev2MAvgSales: 0,
      latestMonthSales: 0,
      trendPct: null,
      statusReason: 'No clicks or sales in last 3 months',
    };
  }

  if (total3MSales <= 0 && total3MOrders <= 0 && total3MClicks > 0) {
    return {
      status: 'clicks_only',
      total3MSales: 0,
      total3MClicks,
      total3MOrders: 0,
      prev2MAvgSales: 0,
      latestMonthSales: 0,
      trendPct: null,
      statusReason: `${formatInt(total3MClicks)} clicks in 3M · 0 sales`,
    };
  }

  const latest = last3[last3.length - 1];
  const latestMonthSales = latest ? latest.revenue : 0;
  const prior = last3.slice(0, -1);
  const prev2MAvgSales =
    prior.length > 0
      ? prior.reduce((s, m) => s + m.revenue, 0) / prior.length
      : latestMonthSales;

  if (prior.length === 0) {
    return {
      status: latestMonthSales > 0 ? 'growing' : 'zero',
      total3MSales,
      total3MClicks,
      total3MOrders,
      prev2MAvgSales,
      latestMonthSales,
      trendPct: null,
      statusReason: `${formatCurrency(latestMonthSales, currency)} in ${
        latest?.shortLabel || 'latest month'
      }`,
    };
  }

  const trendPct =
    prev2MAvgSales > 0
      ? Number(
          (((latestMonthSales - prev2MAvgSales) / prev2MAvgSales) * 100).toFixed(
            1
          )
        )
      : latestMonthSales > 0
        ? 100
        : 0;

  const isClimbing3M =
    last3.length === 3 &&
    last3[2].revenue >= last3[1].revenue &&
    last3[1].revenue > last3[0].revenue &&
    last3[2].revenue > 0;

  if (
    (prev2MAvgSales === 0 && latestMonthSales > 0) ||
    latestMonthSales > prev2MAvgSales * 1.05 ||
    isClimbing3M
  ) {
    return {
      status: 'growing',
      total3MSales,
      total3MClicks,
      total3MOrders,
      prev2MAvgSales,
      latestMonthSales,
      trendPct,
      statusReason:
        prev2MAvgSales === 0
          ? `New sales: ${formatCurrency(latestMonthSales, currency)} in ${latest.shortLabel}`
          : `${formatCurrency(prev2MAvgSales, currency)} avg -> ${formatCurrency(
              latestMonthSales,
              currency
            )}`,
    };
  }

  if (latestMonthSales < prev2MAvgSales * 0.95) {
    return {
      status: 'dropped',
      total3MSales,
      total3MClicks,
      total3MOrders,
      prev2MAvgSales,
      latestMonthSales,
      trendPct,
      statusReason: `${formatCurrency(
        prev2MAvgSales,
        currency
      )} avg -> ${formatCurrency(latestMonthSales, currency)}`,
    };
  }

  return {
    status: 'steady',
    total3MSales,
    total3MClicks,
    total3MOrders,
    prev2MAvgSales,
    latestMonthSales,
    trendPct,
    statusReason: `Steady ~${formatCurrency(latestMonthSales, currency)}/mo`,
  };
}

export function buildThreeMonthRows(
  sheets: LinkedSheet[],
  insights: PublisherInsight[],
  customEmails: Record<string, string> = {}
): ThreeMonthPublisherRow[] {
  const rows: ThreeMonthPublisherRow[] = [];
  const seenKeysPerSheet = new Map<string, Set<string>>();
  const seenIdsPerSheet = new Map<string, Set<string>>();
  const sheetById = new Map(sheets.map((s) => [s.id, s]));

  const normId = (raw?: string) => {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    return (s.replace(/^0+/, '') || s).toLowerCase();
  };

  // 1. Add all analyzed PublisherInsight rows (respects active focalMonth / filter selection)
  for (const ins of insights) {
    const sheet = sheetById.get(ins.sheetId);
    if (!sheet) continue;

    let nameSet = seenKeysPerSheet.get(ins.sheetId);
    if (!nameSet) {
      nameSet = new Set<string>();
      seenKeysPerSheet.set(ins.sheetId, nameSet);
    }
    nameSet.add(ins.publisherName.toLowerCase().replace(/\s+/g, ' ').trim());

    if (ins.publisherId) {
      let idSet = seenIdsPerSheet.get(ins.sheetId);
      if (!idSet) {
        idSet = new Set<string>();
        seenIdsPerSheet.set(ins.sheetId, idSet);
      }
      idSet.add(normId(ins.publisherId));
    }

    const last3History = ins.history.slice(-3);
    const last3Months: ThreeMonthMonthCell[] = last3History.map((h) => ({
      monthKey: h.monthKey,
      monthLabel: h.monthLabel,
      shortLabel: shortMonthLabel(h.monthLabel),
      revenue: h.revenue,
      clicks: h.clicks,
      transactions: h.transactions,
    }));

    const metrics = classifyThreeMonth(last3Months, ins.currency || '$');
    rows.push({
      uid: ins.uid,
      sheetId: ins.sheetId,
      sheetName: ins.sheetName,
      network: ins.network,
      region: ins.region,
      currency: ins.currency,
      publisherName: ins.publisherName,
      publisherId: ins.publisherId,
      email: customEmails[ins.uid] || ins.email,
      last3Months,
      ...metrics,
      insight: ins,
    });
  }

  // 2. Include directory-only publishers ($0 across all monthly tabs) so "Zero Performance" captures every partner in each sheet
  for (const sheet of sheets) {
    const dirList = sheet.directoryPublishers || [];
    if (dirList.length === 0) continue;

    const nameSet = seenKeysPerSheet.get(sheet.id) || new Set<string>();
    const idSet = seenIdsPerSheet.get(sheet.id) || new Set<string>();
    const sheetLast3Meta = getSheetLast3Months(sheet);
    const cur = sheet.currency || '$';

    for (const dir of dirList) {
      const normName = dir.publisherName
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      const idKey = normId(dir.publisherId);
      if (nameSet.has(normName) || (idKey && idSet.has(idKey))) continue;

      nameSet.add(normName);
      if (idKey) idSet.add(idKey);

      const uid = `${sheet.id}::dir::${dir.publisherId || normName}`;
      const last3Months: ThreeMonthMonthCell[] = sheetLast3Meta.map((m) => ({
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        shortLabel: shortMonthLabel(m.monthLabel),
        revenue: 0,
        clicks: 0,
        transactions: 0,
      }));

      const history: PublisherMonthlyPoint[] = sheetLast3Meta.map((m) => ({
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        revenue: 0,
        commission: 0,
        clicks: 0,
        transactions: 0,
        conversionRate: 0,
      }));

      const latestMeta = sheetLast3Meta[sheetLast3Meta.length - 1] || {
        monthKey: '',
        monthLabel: 'Latest Month',
      };

      const syntheticInsight: PublisherInsight = {
        uid,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherKey: dir.publisherKey || normName,
        publisherName: dir.publisherName,
        publisherId: dir.publisherId,
        email: customEmails[uid] || dir.email,
        country: dir.country,
        mediaType: dir.mediaType,
        joinDate: dir.joinDate,
        joiningMonth: dir.joiningMonthLabel,
        joiningMonthKey: dir.joiningMonthKey,
        segment: 'new',
        secondaryFlags: [],
        reasonSummary: 'Zero clicks and zero sales across the last 3 months',
        recommendedAction:
          'Send activation email with tracking link & starter voucher code',
        history,
        latestMonthKey: latestMeta.monthKey,
        latestMonthLabel: latestMeta.monthLabel,
        latestRevenue: 0,
        prevRevenue: 0,
        peakRevenue: 0,
        peakMonthLabel: latestMeta.monthLabel,
        avgPriorRevenue: 0,
        totalRevenue: 0,
        totalCommission: 0,
        latestClicks: 0,
        totalClicks: 0,
        latestTransactions: 0,
        totalTransactions: 0,
        conversionRate: 0,
        momChangePct: null,
        dropFromPeakPct: null,
        consecutiveZeroMonths: last3Months.length,
        consecutiveGrowthMonths: 0,
      };

      rows.push({
        uid,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherName: dir.publisherName,
        publisherId: dir.publisherId,
        email: customEmails[uid] || dir.email,
        last3Months,
        total3MSales: 0,
        total3MClicks: 0,
        total3MOrders: 0,
        prev2MAvgSales: 0,
        latestMonthSales: 0,
        trendPct: null,
        status: 'zero',
        statusReason: 'No clicks or sales in last 3 months',
        insight: syntheticInsight,
      });
    }
  }

  return rows;
}

export function buildThreeMonthOutreachTemplate(
  pub: PublisherInsight,
  threeMonthStatus: ThreeMonthStatus,
  options?: {
    promoCode?: string;
    commissionBump?: string;
    senderName?: string;
    includePerformanceTable?: boolean;
  }
): { subject: string; body: string } {
  const cur = pub.currency || '$';
  const sender = options?.senderName?.trim() || 'Affiliate Partnerships Team';
  const includeTable = options?.includePerformanceTable !== false;

  const last3 = pub.history.slice(-3);
  const total3MSales = last3.reduce((s, m) => s + m.revenue, 0);
  const total3MClicks = last3.reduce((s, m) => s + m.clicks, 0);
  const prior = last3.slice(0, -1);
  const prev2MAvg =
    prior.length > 0
      ? prior.reduce((s, m) => s + m.revenue, 0) / prior.length
      : pub.latestRevenue;
  const first3MLabel = last3[0]?.monthLabel || pub.latestMonthLabel;
  const last3MLabel =
    last3[last3.length - 1]?.monthLabel || pub.latestMonthLabel;

  const tableBlock =
    includeTable && pub.history.length > 0
      ? `\n\n${buildPerformanceTableText(pub)}`
      : '';

  const promoOffer = options?.promoCode?.trim()
    ? `We can set up an exclusive voucher/promo code (${options.promoCode.trim()}) specifically for your audience`
    : 'We can create an exclusive voucher/promo code specifically for your audience';
  const bumpOffer = options?.commissionBump?.trim()
    ? `plus a ${options.commissionBump.trim()} commission boost for top placements`
    : 'plus a temporary commission boost if you can expand placements';

  // 1. Sales Growing or Steady Active Sales -> Scale & Ask What They Need (Voucher Code, Boost, Placements)
  if (threeMonthStatus === 'growing' || threeMonthStatus === 'steady') {
    const growthPhrase =
      threeMonthStatus === 'growing'
        ? `great growth over the last 3 months (${formatCurrency(
            prev2MAvg,
            cur
          )} prior avg -> ${formatCurrency(
            pub.latestRevenue,
            cur
          )} in ${last3MLabel}, totaling ${formatCurrency(
            total3MSales,
            cur
          )} across ${first3MLabel}–${last3MLabel})`
        : `consistent sales over the last 3 months (totaling ${formatCurrency(
            total3MSales,
            cur
          )} across ${first3MLabel}–${last3MLabel})`;

    return {
      subject:
        threeMonthStatus === 'growing'
          ? `Congrats on your ${pub.network} (${pub.region}) growth — how can we scale even higher?`
          : `Scaling your ${pub.network} (${pub.region}) sales — exclusive voucher & boost options`,
      body: `Hi ${pub.publisherName} team,

Thank you for your strong partnership on our ${pub.network} (${pub.region}) program! We just reviewed your last 3 months and wanted to recognize your ${growthPhrase}.${tableBlock}

We'd love to help you grow these numbers even further next month. Let us know what would support your team most right now:
1. Exclusive Voucher / Promo Code — ${promoOffer}.
2. Commission Rate Boost — ${bumpOffer}.
3. Fresh Creative & Top-Selling Picks — updated banners, best-selling product links, or early access for newsletter / homepage features.

Just reply with what you need (e.g., voucher code details, custom landing links, or placement opportunities) and we will set it up right away.

Best regards,
${sender}`,
    };
  }

  // 2. Sales Dropped -> Recovery & Link/Offer Audit
  if (threeMonthStatus === 'dropped') {
    return {
      subject: `Quick check-in on your ${pub.network} (${pub.region}) 3-month performance dip`,
      body: `Hi ${pub.publisherName} team,

Hope you're doing well!

While reviewing your last 3 months on our ${pub.network} (${pub.region}) program (${first3MLabel}–${last3MLabel}), we noticed sales dipped from an average of ${formatCurrency(
        prev2MAvg,
        cur
      )} down to ${formatCurrency(
        pub.latestRevenue,
        cur
      )} in ${last3MLabel} (3-month total: ${formatCurrency(
        total3MSales,
        cur
      )}).${tableBlock}

We want to make sure nothing broke on your tracking links, expired deals, or landing URLs. To help bring sales back up quickly:
1. ${promoOffer}.
2. Commission Recovery Boost — ${bumpOffer}.
3. Updated deeplinks & top-converting seasonal offers ready to swap in.

Let us know if there is anything blocking performance on your end or what offer/code you need to push traffic again.

Best regards,
${sender}`,
    };
  }

  // 3. Clicks Only, Zero Sales -> Conversion Troubleshooting
  if (threeMonthStatus === 'clicks_only') {
    return {
      subject: `Turning your ${formatInt(
        total3MClicks
      )} clicks into sales — ${pub.network} (${pub.region})`,
      body: `Hi ${pub.publisherName} team,

Thank you for sending ${formatInt(
        total3MClicks
      )} clicks to our ${pub.network} (${pub.region}) program over the last 3 months (${first3MLabel}–${last3MLabel}).

However, those clicks haven't converted into recorded sales yet ($0.00 across the last 3 months).${tableBlock}

When clicks come in without sales, it's usually caused by an expired coupon code, an outdated landing link, or a tracking parameter mismatch. Let's get your traffic converting:
1. Fresh Working Offer — ${promoOffer}.
2. Link & Tracking Check — share the URL/page you're linking from and we will verify tracking and send our highest-converting deeplink.
3. Starter Boost — ${bumpOffer} once conversions start rolling in.

Reply with your live placement URL or what offer works best for your readers and we'll take care of the rest!

Best regards,
${sender}`,
    };
  }

  // 4. Zero Performance (0 Clicks & 0 Sales in Last 3 Months) -> Re-Activation
  return {
    subject: `Let's activate your ${pub.network} (${pub.region}) partnership`,
    body: `Hi ${pub.publisherName} team,

Hope you're having a great week!

We noticed there hasn't been any click or sales activity on your ${pub.network} (${pub.region}) account over the last 3 months (${first3MLabel}–${last3MLabel}).${tableBlock}

We would love to help you get your first campaign live and start earning commissions. What would help you launch this month?
1. Ready-to-Use Voucher Code — ${promoOffer}.
2. Top-Converting Product Links & Banners — we can send our best-selling items and approved creatives.
3. Launch Incentive — ${bumpOffer} for your first featured placement.

Let us know if you need updated tracking links, datafeeds, or a custom offer to get started!

Best regards,
${sender}`,
  };
}

export function buildCompactThreeMonthTableText(pub: PublisherInsight): string {
  const cur = pub.currency || '$';
  const last3 = pub.history.slice(-3);
  if (last3.length === 0) return '';
  const totalRev = last3.reduce((s, m) => s + m.revenue, 0);
  const totalClicks = last3.reduce((s, m) => s + m.clicks, 0);
  const totalSales = last3.reduce((s, m) => s + m.transactions, 0);

  const lines = [
    `Last 3 Months Summary (${pub.network} ${pub.region}):`,
    ...last3.map(
      (h) =>
        `- ${h.monthLabel}: ${formatCurrency(h.revenue, cur)} | ${formatInt(
          h.clicks
        )} clicks | ${formatInt(h.transactions)} sales`
    ),
    `- 3M Total: ${formatCurrency(totalRev, cur)} | ${formatInt(
      totalClicks
    )} clicks | ${formatInt(totalSales)} sales`,
  ];
  return lines.join('\n');
}

export type OutlookLaunchMode = 'outlook_office' | 'outlook_live' | 'mailto';

const OUTLOOK_MODE_STORAGE_KEY = 'affiliatepulse_outlook_mode_v1';

export function getSavedOutlookMode(): OutlookLaunchMode {
  try {
    const raw = localStorage.getItem(OUTLOOK_MODE_STORAGE_KEY);
    if (
      raw === 'outlook_office' ||
      raw === 'outlook_live' ||
      raw === 'mailto'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'outlook_office';
}

export function saveOutlookMode(mode: OutlookLaunchMode): void {
  try {
    localStorage.setItem(OUTLOOK_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function buildSafeComposeUrl(
  mode: OutlookLaunchMode,
  to: string,
  subject: string,
  body: string,
  fallbackPub?: PublisherInsight
): { url: string; wasTrimmed: boolean } {
  const encodeForMode = (b: string) => {
    const t = encodeURIComponent(to);
    const s = encodeURIComponent(subject);
    const bodyEnc = encodeURIComponent(b);
    if (mode === 'outlook_office') {
      return `https://outlook.office.com/mail/deeplink/compose?to=${t}&subject=${s}&body=${bodyEnc}`;
    }
    if (mode === 'outlook_live') {
      return `https://outlook.live.com/mail/0/deeplink/compose?to=${t}&subject=${s}&body=${bodyEnc}`;
    }
    return `mailto:${t}?subject=${s}&body=${bodyEnc}`;
  };

  // Windows mailto cap is ~2048 chars; Outlook Web IIS URL cap is safely handled <= 2400 chars
  const maxUrlLen = mode === 'mailto' ? 1900 : 2400;

  const fullUrl = encodeForMode(body);
  if (fullUrl.length <= maxUrlLen) {
    return { url: fullUrl, wasTrimmed: false };
  }

  if (fallbackPub) {
    const fullTable = buildPerformanceTableText(fallbackPub);
    const compactTable = buildCompactThreeMonthTableText(fallbackPub);
    if (fullTable && compactTable && body.includes(fullTable)) {
      const compactBody = body.replace(fullTable, compactTable);
      const compactUrl = encodeForMode(compactBody);
      if (compactUrl.length <= maxUrlLen) {
        return { url: compactUrl, wasTrimmed: true };
      }
    }
  }

  // Last-resort clean truncation at line boundary so link still opens cleanly
  let trimmedBody = body;
  const safeLimit = maxUrlLen - 60;
  while (encodeForMode(trimmedBody).length > safeLimit && trimmedBody.length > 100) {
    trimmedBody = trimmedBody.slice(0, Math.floor(trimmedBody.length * 0.85));
  }
  const lastNewline = trimmedBody.lastIndexOf('\n');
  if (lastNewline > 100) {
    trimmedBody = trimmedBody.slice(0, lastNewline);
  }
  return {
    url: encodeForMode(`${trimmedBody}\n\n[Compact summary — full table available via Preview]`),
    wasTrimmed: true,
  };
}

export function buildSafeMailtoUrl(
  to: string,
  subject: string,
  body: string,
  fallbackPub?: PublisherInsight
): { url: string; wasTrimmed: boolean } {
  return buildSafeComposeUrl('mailto', to, subject, body, fallbackPub);
}


