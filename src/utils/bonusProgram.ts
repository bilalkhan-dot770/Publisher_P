import { getRateToUsd } from '../components/UsdSummaryView';
import { parseExactDateIso, parseJoinDateMonth } from '../services/sheetsApi';
import {
  BonusEmailContext,
  BonusPayoutRecord,
  BonusPayoutStatus,
  BonusProgramConfig,
  BonusTierConfig,
  BonusWindowType,
  FxRatesConfig,
  LinkedSheet,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency } from './analyzer';
import { formatJoinDate } from './dateFormat';
import { addDaysIso } from './eventsCalendar';

export const BONUS_PROGRAM_STORAGE_KEY = 'affiliatepulse_bonus_program_v1';
export const BONUS_PAYOUTS_STORAGE_KEY = 'affiliatepulse_bonus_payouts_v1';

export const DEFAULT_BONUS_PROGRAM: BonusProgramConfig = {
  tiers: [
    {
      id: 'tier_1',
      name: 'Tier 1 · Starter Bonus',
      targetSalesUsd: 500,
      windowType: '30d',
      bonusReward: '$50 Cash Bonus',
      enabled: true,
    },
    {
      id: 'tier_2',
      name: 'Tier 2 · Growth Bonus',
      targetSalesUsd: 1500,
      windowType: '60d',
      bonusReward: '$150 Cash Bonus',
      enabled: true,
    },
    {
      id: 'tier_3',
      name: 'Tier 3 · Accelerator Bonus',
      targetSalesUsd: 3000,
      windowType: '60d',
      bonusReward: '$350 Cash Bonus',
      enabled: true,
    },
  ],
  cohortScope: 'latest_2_months',
  earliestJoinMonthKey: '',
  awardMode: 'highest',
};

export function loadBonusProgramConfig(): BonusProgramConfig {
  try {
    const raw = localStorage.getItem(BONUS_PROGRAM_STORAGE_KEY);
    if (!raw) return DEFAULT_BONUS_PROGRAM;
    const parsed = JSON.parse(raw) as Partial<BonusProgramConfig>;
    if (!Array.isArray(parsed.tiers) || parsed.tiers.length !== 3) {
      return DEFAULT_BONUS_PROGRAM;
    }
    const tiers = DEFAULT_BONUS_PROGRAM.tiers.map((def, idx) => {
      const src = parsed.tiers?.[idx];
      if (!src) return def;
      return {
        id: def.id,
        name: typeof src.name === 'string' && src.name.trim() ? src.name : def.name,
        targetSalesUsd:
          typeof src.targetSalesUsd === 'number' && Number.isFinite(src.targetSalesUsd) && src.targetSalesUsd >= 0
            ? src.targetSalesUsd
            : def.targetSalesUsd,
        windowType:
          src.windowType === '30d' || src.windowType === '60d'
            ? src.windowType
            : def.windowType,
        bonusReward:
          typeof src.bonusReward === 'string'
            ? src.bonusReward
            : def.bonusReward,
        enabled: typeof src.enabled === 'boolean' ? src.enabled : def.enabled,
      };
    }) as [BonusTierConfig, BonusTierConfig, BonusTierConfig];

    const cohortScope =
      parsed.cohortScope === 'latest_2_months' ||
      parsed.cohortScope === 'latest_1_month' ||
      parsed.cohortScope === 'from_month'
        ? parsed.cohortScope
        : 'latest_2_months';

    return {
      tiers,
      cohortScope,
      earliestJoinMonthKey:
        typeof parsed.earliestJoinMonthKey === 'string'
          ? parsed.earliestJoinMonthKey
          : '',
      awardMode:
        parsed.awardMode === 'cumulative' || parsed.awardMode === 'highest'
          ? parsed.awardMode
          : 'highest',
    };
  } catch {
    return DEFAULT_BONUS_PROGRAM;
  }
}

export function saveBonusProgramConfig(config: BonusProgramConfig): void {
  try {
    localStorage.setItem(BONUS_PROGRAM_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage failures
  }
}

export function loadBonusPayouts(): Record<string, BonusPayoutRecord> {
  try {
    const raw = localStorage.getItem(BONUS_PAYOUTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveBonusPayouts(
  payouts: Record<string, BonusPayoutRecord>
): void {
  try {
    localStorage.setItem(BONUS_PAYOUTS_STORAGE_KEY, JSON.stringify(payouts));
  } catch {
    // ignore storage failures
  }
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function addMonthsKey(monthKey: string, delta: number): string {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const totalMonths = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
  const y = Math.floor(totalMonths / 12);
  const mo = (totalMonths % 12) + 1;
  return `${y}-${String(mo).padStart(2, '0')}`;
}

export function formatShortMonthKey(monthKey: string): string {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const idx = Number(m[2]) - 1;
  return `${MONTH_SHORT[idx] || m[2]} ${m[1]}`;
}

export type BonusEligibilityStatus =
  | 'eligible'
  | 'close_to_target'
  | 'in_progress'
  | 'missed'
  | 'no_activity';

export interface BonusCandidateRow {
  uid: string;
  payoutKey: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherName: string;
  publisherId?: string;
  email?: string;
  country?: string;
  mediaType?: string;
  rawJoinDate?: string;
  joinDateDisplay: string;
  joinDateIso: string | null;
  joiningMonthKey: string;
  joiningMonthLabel: string;
  // 30-day / Month 1 metrics
  sales30dLocal: number;
  sales30dUsd: number;
  clicks30d: number;
  orders30d: number;
  basis30d: 'daily_30d' | 'month_1';
  period30dLabel: string;
  window30dOpen: boolean;
  // 60-day / 2-Month metrics
  sales60dLocal: number;
  sales60dUsd: number;
  month2SalesUsd: number;
  clicks60d: number;
  orders60d: number;
  basis60d: 'daily_60d' | 'months_2';
  period60dLabel: string;
  window60dOpen: boolean;
  // Tier qualification
  qualifiedTiers: BonusTierConfig[];
  highestQualifiedTier: BonusTierConfig | null;
  earnedRewardLabel: string;
  achievedWindowLabel: string;
  achievedSalesLocal: number;
  achievedSalesUsd: number;
  // Progress toward next enabled tier
  nextTier: BonusTierConfig | null;
  progressToNextPct: number;
  remainingUsdToNext: number;
  status: BonusEligibilityStatus;
  payoutStatus: BonusPayoutStatus;
  payoutRecord?: BonusPayoutRecord;
  insight: PublisherInsight;
  emailContext: BonusEmailContext;
}

export interface BonusEvaluationSummary {
  candidates: BonusCandidateRow[];
  eligibleCount: number;
  pendingPayoutCount: number;
  approvedCount: number;
  paidCount: number;
  closeToTargetCount: number;
  inProgressCount: number;
  withSalesCount: number;
  totalQualifiedSalesUsd: number;
  tierCounts: Record<'tier_1' | 'tier_2' | 'tier_3', number>;
  availableJoinMonths: Array<{ monthKey: string; monthLabel: string }>;
  allJoinMonths: Array<{ monthKey: string; monthLabel: string }>;
  latestDataMonthKey: string | null;
  activeCohortMonths: Array<{ monthKey: string; monthLabel: string }>;
}

function normId(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  return (s.replace(/^0+/, '') || s).toLowerCase();
}

function normName(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim();
}

function compactName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function evaluateBonusProgram(params: {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  fxRates: FxRatesConfig;
  config: BonusProgramConfig;
  payouts: Record<string, BonusPayoutRecord>;
  todayIso?: string;
}): BonusEvaluationSummary {
  const { sheets, insights, fxRates, config, payouts } = params;
  const todayIso = params.todayIso || new Date().toISOString().slice(0, 10);
  const currentMonthKey = todayIso.slice(0, 7);
  const cohortScope = config.cohortScope || 'latest_2_months';

  const enabledTiers = [...config.tiers]
    .filter((t) => t.enabled && t.targetSalesUsd > 0)
    .sort((a, b) => a.targetSalesUsd - b.targetSalesUsd);

  // Determine the latest data month across all connected sheets (capped at current calendar month when available)
  const dataMonthKeys = new Set<string>();
  const dirMonthKeys = new Set<string>();
  for (const sheet of sheets) {
    for (const r of sheet.summaryRows) {
      if (
        /^\d{4}-\d{2}$/.test(r.monthKey) &&
        (r.totalRevenue > 0 ||
          r.totalCommission > 0 ||
          r.totalClicks > 0 ||
          r.transactions > 0)
      ) {
        dataMonthKeys.add(r.monthKey);
      }
    }
    for (const p of sheet.publisherRows) {
      if (/^\d{4}-\d{2}$/.test(p.monthKey)) {
        dataMonthKeys.add(p.monthKey);
      }
    }
    for (const d of sheet.dailyRows || []) {
      const mk = d.dateKey?.slice(0, 7);
      if (mk && /^\d{4}-\d{2}$/.test(mk)) {
        dataMonthKeys.add(mk);
      }
    }
    for (const dir of sheet.directoryPublishers || []) {
      const mk =
        dir.joiningMonthKey && /^\d{4}-\d{2}$/.test(dir.joiningMonthKey)
          ? dir.joiningMonthKey
          : parseJoinDateMonth(dir.joinDate)?.monthKey;
      if (mk && /^\d{4}-\d{2}$/.test(mk)) {
        dirMonthKeys.add(mk);
      }
    }
  }

  const pickLatestMonth = (keys: Set<string>): string | null => {
    const arr = Array.from(keys).sort();
    if (arr.length === 0) return null;
    const upToCurrent = arr.filter((k) => k <= currentMonthKey);
    return upToCurrent.length > 0
      ? upToCurrent[upToCurrent.length - 1]
      : arr[arr.length - 1];
  };

  const latestDataMonthKey =
    pickLatestMonth(dataMonthKeys) ||
    pickLatestMonth(dirMonthKeys) ||
    (sheets.length > 0 ? currentMonthKey : null);

  const activeCohortMonthKeys: string[] =
    latestDataMonthKey && cohortScope === 'latest_2_months'
      ? [latestDataMonthKey, addMonthsKey(latestDataMonthKey, -1)]
      : latestDataMonthKey && cohortScope === 'latest_1_month'
        ? [latestDataMonthKey]
        : [];
  const activeCohortMonthSet = new Set(activeCohortMonthKeys);
  const referenceMonthKey = latestDataMonthKey || currentMonthKey;

  // Build quick insight lookup by sheetId + id or name
  const insightBySheetId = new Map<string, PublisherInsight>();
  const insightBySheetName = new Map<string, PublisherInsight>();
  for (const ins of insights) {
    const nName = normName(ins.publisherName);
    if (nName) insightBySheetName.set(`${ins.sheetId}::${nName}`, ins);
    const idK = normId(ins.publisherId);
    if (idK) insightBySheetId.set(`${ins.sheetId}::${idK}`, ins);
  }

  const allJoinMonthsMap = new Map<string, string>();
  const cohortJoinMonthsMap = new Map<string, string>();
  const candidates: BonusCandidateRow[] = [];

  for (const sheet of sheets) {
    const cur = sheet.currency || '$';
    const rateToUsd = getRateToUsd(cur, fxRates);

    // Pre-group monthly publisherRows per normalized publisher name (or id)
    interface PubMonthlyAgg {
      publisherName: string;
      publisherId?: string;
      joinDate?: string;
      email?: string;
      country?: string;
      mediaType?: string;
      firstNewMonth?: { monthKey: string; monthLabel: string };
      byMonth: Map<
        string,
        { revenue: number; commission: number; clicks: number; orders: number }
      >;
    }

    const monthlyByPub = new Map<string, PubMonthlyAgg>();
    const monthlyKeyById = new Map<string, string>();
    const monthlyKeyByCompact = new Map<string, string>();

    for (const r of sheet.publisherRows) {
      const nName = normName(r.publisherName);
      if (!nName) continue;
      const cName = compactName(r.publisherName);
      let agg = monthlyByPub.get(nName);
      if (!agg && r.publisherId) {
        const mappedKey = monthlyKeyById.get(normId(r.publisherId));
        if (mappedKey) agg = monthlyByPub.get(mappedKey);
      }
      if (!agg && cName.length >= 4) {
        const mappedKey = monthlyKeyByCompact.get(cName);
        if (mappedKey) agg = monthlyByPub.get(mappedKey);
      }
      if (!agg) {
        agg = {
          publisherName: r.publisherName,
          byMonth: new Map(),
        };
        monthlyByPub.set(nName, agg);
        if (cName.length >= 4 && !monthlyKeyByCompact.has(cName)) {
          monthlyKeyByCompact.set(cName, nName);
        }
      }
      if (r.publisherName.length > agg.publisherName.length) {
        agg.publisherName = r.publisherName;
      }
      if (!agg.publisherId && r.publisherId) {
        agg.publisherId = r.publisherId;
        monthlyKeyById.set(normId(r.publisherId), nName);
      }
      if (!agg.joinDate && r.joinDate) agg.joinDate = r.joinDate;
      if (!agg.email && r.email) agg.email = r.email;
      if (!agg.country && r.country) agg.country = r.country;
      if (!agg.mediaType && r.mediaType) agg.mediaType = r.mediaType;
      if (r.isNew && !agg.firstNewMonth) {
        agg.firstNewMonth = { monthKey: r.monthKey, monthLabel: r.monthLabel };
      }
      const m = agg.byMonth.get(r.monthKey) || {
        revenue: 0,
        commission: 0,
        clicks: 0,
        orders: 0,
      };
      m.revenue += r.revenue;
      m.commission += r.commission;
      m.clicks += r.clicks;
      m.orders += r.transactions;
      agg.byMonth.set(r.monthKey, m);
    }

    // Pre-group daily rows by publisher if present
    const dailyByName = new Map<string, typeof sheet.dailyRows>();
    const dailyById = new Map<string, typeof sheet.dailyRows>();
    let maxDailyIsoInSheet = '';
    for (const dr of sheet.dailyRows || []) {
      if (dr.dateKey && dr.dateKey <= todayIso && dr.dateKey > maxDailyIsoInSheet) {
        maxDailyIsoInSheet = dr.dateKey;
      }
      if (dr.publisherName) {
        const k = normName(dr.publisherName);
        const list = dailyByName.get(k) || [];
        list.push(dr);
        dailyByName.set(k, list);
      }
      if (dr.publisherId) {
        const k = normId(dr.publisherId);
        const list = dailyById.get(k) || [];
        list.push(dr);
        dailyById.set(k, list);
      }
    }

    // Track deduplicated publishers per sheet (directory first, then monthly rows fallback)
    const seenKeys = new Set<string>();

    const processPublisher = (raw: {
      publisherName: string;
      publisherId?: string;
      joinDate?: string;
      joiningMonthKey?: string;
      joiningMonthLabel?: string;
      email?: string;
      country?: string;
      mediaType?: string;
    }) => {
      const nName = normName(raw.publisherName);
      if (!nName) return;
      const idKey = normId(raw.publisherId);
      const cName = compactName(raw.publisherName);

      if (
        seenKeys.has(`n:${nName}`) ||
        (idKey && seenKeys.has(`id:${idKey}`)) ||
        (cName.length >= 4 && seenKeys.has(`c:${cName}`))
      ) {
        return;
      }

      const act =
        monthlyByPub.get(nName) ||
        (idKey && monthlyKeyById.get(idKey)
          ? monthlyByPub.get(monthlyKeyById.get(idKey)!)
          : undefined) ||
        (cName.length >= 4 && monthlyKeyByCompact.get(cName)
          ? monthlyByPub.get(monthlyKeyByCompact.get(cName)!)
          : undefined);

      const joinStr = raw.joinDate || act?.joinDate;
      const parsedMonth =
        raw.joiningMonthKey && raw.joiningMonthLabel
          ? { monthKey: raw.joiningMonthKey, monthLabel: raw.joiningMonthLabel }
          : parseJoinDateMonth(joinStr) || act?.firstNewMonth || null;

      if (!parsedMonth) return;

      seenKeys.add(`n:${nName}`);
      if (idKey) seenKeys.add(`id:${idKey}`);
      if (cName.length >= 4) seenKeys.add(`c:${cName}`);
      if (act) {
        const actNorm = normName(act.publisherName);
        const actCompact = compactName(act.publisherName);
        if (actNorm) seenKeys.add(`n:${actNorm}`);
        if (act.publisherId) seenKeys.add(`id:${normId(act.publisherId)}`);
        if (actCompact.length >= 4) seenKeys.add(`c:${actCompact}`);
      }

      allJoinMonthsMap.set(parsedMonth.monthKey, parsedMonth.monthLabel);

      // Enforce cohort scope: by default only publishers who joined in the latest 2 months qualify
      if (cohortScope === 'latest_2_months' || cohortScope === 'latest_1_month') {
        if (!activeCohortMonthSet.has(parsedMonth.monthKey)) {
          return;
        }
      } else if (
        config.earliestJoinMonthKey &&
        parsedMonth.monthKey < config.earliestJoinMonthKey
      ) {
        return;
      }

      cohortJoinMonthsMap.set(parsedMonth.monthKey, parsedMonth.monthLabel);

      const joinDateIso = parseExactDateIso(joinStr);
      const pubId = raw.publisherId || act?.publisherId;
      const pubIdKey = normId(pubId);
      const month2Key = addMonthsKey(parsedMonth.monthKey, 1);

      // Check matching daily rows if exact join date is known
      const matchingDaily =
        (pubIdKey ? dailyById.get(pubIdKey) : undefined) ||
        dailyByName.get(nName) ||
        (act ? dailyByName.get(normName(act.publisherName)) : undefined) ||
        [];

      let sales30dLocal = 0;
      let clicks30d = 0;
      let orders30d = 0;
      let basis30d: 'daily_30d' | 'month_1' = 'month_1';
      let period30dLabel = `${formatShortMonthKey(parsedMonth.monthKey)} (Mo 1)`;

      let sales60dLocal = 0;
      let clicks60d = 0;
      let orders60d = 0;
      let basis60d: 'daily_60d' | 'months_2' = 'months_2';
      let period60dLabel = `${formatShortMonthKey(parsedMonth.monthKey)}–${formatShortMonthKey(month2Key)} (2 Mo)`;

      const m1Data = act?.byMonth.get(parsedMonth.monthKey);
      const m2Data = act?.byMonth.get(month2Key);

      if (joinDateIso && matchingDaily.length > 0) {
        const end30 = addDaysIso(joinDateIso, 30);
        const end60 = addDaysIso(joinDateIso, 60);
        const rows30 = matchingDaily.filter(
          (d) => d.dateKey >= joinDateIso && d.dateKey <= end30
        );
        const rows60 = matchingDaily.filter(
          (d) => d.dateKey >= joinDateIso && d.dateKey <= end60
        );
        if (rows30.length > 0) {
          basis30d = 'daily_30d';
          period30dLabel = `${joinDateIso} to ${end30} (30d)`;
          for (const d of rows30) {
            sales30dLocal += d.revenue;
            clicks30d += d.clicks;
            orders30d += d.transactions;
          }
        }
        if (rows60.length > 0) {
          basis60d = 'daily_60d';
          period60dLabel = `${joinDateIso} to ${end60} (60d)`;
          for (const d of rows60) {
            sales60dLocal += d.revenue;
            clicks60d += d.clicks;
            orders60d += d.transactions;
          }
        }
      }

      if (basis30d === 'month_1') {
        sales30dLocal = m1Data?.revenue ?? 0;
        clicks30d = m1Data?.clicks ?? 0;
        orders30d = m1Data?.orders ?? 0;
      }
      if (basis60d === 'months_2') {
        sales60dLocal = (m1Data?.revenue ?? 0) + (m2Data?.revenue ?? 0);
        clicks60d = (m1Data?.clicks ?? 0) + (m2Data?.clicks ?? 0);
        orders60d = (m1Data?.orders ?? 0) + (m2Data?.orders ?? 0);
      }

      const sales30dUsd = sales30dLocal * rateToUsd;
      const sales60dUsd = sales60dLocal * rateToUsd;
      const month2SalesUsd = (m2Data?.revenue ?? 0) * rateToUsd;

      const referenceIso =
        maxDailyIsoInSheet && maxDailyIsoInSheet < todayIso
          ? maxDailyIsoInSheet
          : todayIso;

      const window30dOpen =
        joinDateIso && basis30d === 'daily_30d'
          ? referenceIso <= addDaysIso(joinDateIso, 30)
          : parsedMonth.monthKey >= referenceMonthKey;

      const window60dOpen =
        joinDateIso && basis60d === 'daily_60d'
          ? referenceIso <= addDaysIso(joinDateIso, 60)
          : month2Key >= referenceMonthKey;

      const salesForWindow = (w: BonusWindowType) =>
        w === '30d'
          ? {
              local: sales30dLocal,
              usd: sales30dUsd,
              label: period30dLabel,
              open: window30dOpen,
            }
          : {
              local: sales60dLocal,
              usd: sales60dUsd,
              label: period60dLabel,
              open: window60dOpen,
            };

      // Only publishers who actually generated sales (> 0) and reached target qualify
      const qualifiedTiers = enabledTiers.filter((t) => {
        const w = salesForWindow(t.windowType);
        return w.usd > 0 && w.local > 0 && w.usd >= t.targetSalesUsd;
      });

      const highestQualifiedTier =
        qualifiedTiers.length > 0
          ? qualifiedTiers[qualifiedTiers.length - 1]
          : null;

      const earnedRewardLabel = highestQualifiedTier
        ? config.awardMode === 'cumulative'
          ? qualifiedTiers
              .map((t) => t.bonusReward.trim())
              .filter(Boolean)
              .join(' + ')
          : highestQualifiedTier.bonusReward.trim()
        : '';

      const highestWindowInfo = highestQualifiedTier
        ? salesForWindow(highestQualifiedTier.windowType)
        : salesForWindow('60d');

      const nextTier =
        enabledTiers.find((t) => !qualifiedTiers.some((q) => q.id === t.id)) ||
        null;

      let progressToNextPct = 100;
      let remainingUsdToNext = 0;
      if (nextTier) {
        const w = salesForWindow(nextTier.windowType);
        progressToNextPct = Math.min(
          100,
          Math.round((w.usd / Math.max(1, nextTier.targetSalesUsd)) * 100)
        );
        remainingUsdToNext = Math.max(0, nextTier.targetSalesUsd - w.usd);
      }

      const anyEnabledWindowOpen = enabledTiers.some(
        (t) => salesForWindow(t.windowType).open
      );

      let status: BonusEligibilityStatus = 'no_activity';
      if (qualifiedTiers.length > 0) {
        status = 'eligible';
      } else if (anyEnabledWindowOpen && progressToNextPct >= 60) {
        status = 'close_to_target';
      } else if (
        anyEnabledWindowOpen &&
        (sales60dUsd > 0 || clicks60d > 0)
      ) {
        status = 'in_progress';
      } else if (!anyEnabledWindowOpen && enabledTiers.length > 0) {
        status = 'missed';
      }

      const matchedInsight =
        (pubIdKey ? insightBySheetId.get(`${sheet.id}::${pubIdKey}`) : undefined) ||
        insightBySheetName.get(`${sheet.id}::${nName}`) ||
        (act
          ? insightBySheetName.get(`${sheet.id}::${normName(act.publisherName)}`)
          : undefined);

      const uid =
        matchedInsight?.uid ||
        `${sheet.id}::bonus::${pubIdKey || compactName(raw.publisherName) || nName}`;

      const email = raw.email || act?.email || matchedInsight?.email;
      const joinDateDisplay = joinDateIso
        ? joinDateIso
        : formatJoinDate(joinStr) !== '—'
          ? formatJoinDate(joinStr)
          : parsedMonth.monthLabel;

      const fallbackInsight: PublisherInsight = matchedInsight || {
        uid,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherKey: nName,
        publisherName: raw.publisherName,
        publisherId: pubId,
        email,
        country: raw.country || act?.country,
        mediaType: raw.mediaType || act?.mediaType,
        joinDate: joinStr,
        joiningMonth: parsedMonth.monthLabel,
        joiningMonthKey: parsedMonth.monthKey,
        segment: 'new',
        secondaryFlags: ['new'],
        reasonSummary: highestQualifiedTier
          ? `Qualified for ${highestQualifiedTier.name} (${earnedRewardLabel})`
          : `New publisher joined ${parsedMonth.monthLabel}`,
        recommendedAction: highestQualifiedTier
          ? 'Approve and issue new-publisher welcome bonus'
          : 'Send starter bonus incentive details to activate traffic',
        history: [],
        latestMonthKey: parsedMonth.monthKey,
        latestMonthLabel: parsedMonth.monthLabel,
        latestRevenue: sales30dLocal,
        prevRevenue: 0,
        peakRevenue: sales30dLocal,
        peakMonthLabel: parsedMonth.monthLabel,
        avgPriorRevenue: 0,
        totalRevenue: sales60dLocal,
        totalCommission: 0,
        latestClicks: clicks30d,
        totalClicks: clicks60d,
        latestTransactions: orders30d,
        totalTransactions: orders60d,
        conversionRate:
          clicks60d > 0 ? Number(((orders60d / clicks60d) * 100).toFixed(2)) : 0,
        momChangePct: null,
        dropFromPeakPct: null,
        consecutiveZeroMonths: 0,
        consecutiveGrowthMonths: 0,
      };

      const payoutKey = uid;
      const payoutRecord = payouts[payoutKey];
      const payoutStatus: BonusPayoutStatus = payoutRecord?.status || 'pending';

      const nextTierWindowInfo = nextTier
        ? salesForWindow(nextTier.windowType)
        : highestWindowInfo;

      const emailContext: BonusEmailContext = {
        status,
        joinDateDisplay,
        joiningMonthLabel: parsedMonth.monthLabel,
        qualifiedTierName: highestQualifiedTier?.name,
        bonusRewardEarned: earnedRewardLabel || undefined,
        qualifiedTiersNames: qualifiedTiers.map((t) => t.name),
        windowUsedLabel: highestQualifiedTier
          ? highestWindowInfo.label
          : nextTierWindowInfo.label,
        achievedSalesLocal: highestQualifiedTier
          ? highestWindowInfo.local
          : nextTierWindowInfo.local,
        achievedSalesUsd: highestQualifiedTier
          ? highestWindowInfo.usd
          : nextTierWindowInfo.usd,
        currency: cur,
        nextTierName: nextTier?.name,
        nextTierReward: nextTier?.bonusReward,
        nextTierTargetUsd: nextTier?.targetSalesUsd,
        remainingUsd: nextTier ? remainingUsdToNext : undefined,
      };

      candidates.push({
        uid,
        payoutKey,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherName: raw.publisherName,
        publisherId: pubId,
        email,
        country: raw.country || act?.country,
        mediaType: raw.mediaType || act?.mediaType,
        rawJoinDate: joinStr,
        joinDateDisplay,
        joinDateIso,
        joiningMonthKey: parsedMonth.monthKey,
        joiningMonthLabel: parsedMonth.monthLabel,
        sales30dLocal,
        sales30dUsd,
        clicks30d,
        orders30d,
        basis30d,
        period30dLabel,
        window30dOpen,
        sales60dLocal,
        sales60dUsd,
        month2SalesUsd,
        clicks60d,
        orders60d,
        basis60d,
        period60dLabel,
        window60dOpen,
        qualifiedTiers,
        highestQualifiedTier,
        earnedRewardLabel,
        achievedWindowLabel: highestWindowInfo.label,
        achievedSalesLocal: highestWindowInfo.local,
        achievedSalesUsd: highestWindowInfo.usd,
        nextTier,
        progressToNextPct,
        remainingUsdToNext,
        status,
        payoutStatus,
        payoutRecord,
        insight: fallbackInsight,
        emailContext,
      });
    };

    for (const dir of sheet.directoryPublishers || []) {
      processPublisher(dir);
    }
    for (const agg of monthlyByPub.values()) {
      processPublisher({
        publisherName: agg.publisherName,
        publisherId: agg.publisherId,
        joinDate: agg.joinDate,
        joiningMonthKey: agg.firstNewMonth?.monthKey,
        joiningMonthLabel: agg.firstNewMonth?.monthLabel,
        email: agg.email,
        country: agg.country,
        mediaType: agg.mediaType,
      });
    }
  }

  // Sort: Eligible first (highest tier target -> highest achieved USD), then Close to Target, In Progress, Missed, No Activity
  const statusRank: Record<BonusEligibilityStatus, number> = {
    eligible: 0,
    close_to_target: 1,
    in_progress: 2,
    missed: 3,
    no_activity: 4,
  };

  candidates.sort((a, b) => {
    const sr = statusRank[a.status] - statusRank[b.status];
    if (sr !== 0) return sr;
    const tierDiff =
      (b.highestQualifiedTier?.targetSalesUsd || 0) -
      (a.highestQualifiedTier?.targetSalesUsd || 0);
    if (tierDiff !== 0) return tierDiff;
    if (b.sales60dUsd !== a.sales60dUsd) return b.sales60dUsd - a.sales60dUsd;
    const mCmp = b.joiningMonthKey.localeCompare(a.joiningMonthKey);
    if (mCmp !== 0) return mCmp;
    return a.publisherName.localeCompare(b.publisherName);
  });

  let eligibleCount = 0;
  let pendingPayoutCount = 0;
  let approvedCount = 0;
  let paidCount = 0;
  let closeToTargetCount = 0;
  let inProgressCount = 0;
  let withSalesCount = 0;
  let totalQualifiedSalesUsd = 0;
  const tierCounts: Record<'tier_1' | 'tier_2' | 'tier_3', number> = {
    tier_1: 0,
    tier_2: 0,
    tier_3: 0,
  };

  for (const c of candidates) {
    if (c.sales30dUsd > 0 || c.sales60dUsd > 0) {
      withSalesCount++;
    }
    if (c.status === 'eligible') {
      eligibleCount++;
      totalQualifiedSalesUsd += c.achievedSalesUsd;
      if (c.payoutStatus === 'pending') pendingPayoutCount++;
      else if (c.payoutStatus === 'approved') approvedCount++;
      else if (c.payoutStatus === 'paid') paidCount++;
      if (config.awardMode === 'cumulative') {
        for (const t of c.qualifiedTiers) {
          tierCounts[t.id]++;
        }
      } else if (c.highestQualifiedTier) {
        tierCounts[c.highestQualifiedTier.id]++;
      }
    } else if (c.status === 'close_to_target') {
      closeToTargetCount++;
    } else if (c.status === 'in_progress') {
      inProgressCount++;
    }
  }

  const availableJoinMonths = Array.from(cohortJoinMonthsMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));

  const allJoinMonths = Array.from(allJoinMonthsMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));

  const activeCohortMonths =
    activeCohortMonthKeys.length > 0
      ? activeCohortMonthKeys
          .sort((a, b) => a.localeCompare(b))
          .map((monthKey) => ({
            monthKey,
            monthLabel:
              cohortJoinMonthsMap.get(monthKey) ||
              allJoinMonthsMap.get(monthKey) ||
              formatShortMonthKey(monthKey),
          }))
      : availableJoinMonths;

  return {
    candidates,
    eligibleCount,
    pendingPayoutCount,
    approvedCount,
    paidCount,
    closeToTargetCount,
    inProgressCount,
    withSalesCount,
    totalQualifiedSalesUsd,
    tierCounts,
    availableJoinMonths,
    allJoinMonths,
    latestDataMonthKey,
    activeCohortMonths,
  };
}

export function buildBonusOutreachTemplate(
  pub: PublisherInsight,
  ctx: BonusEmailContext,
  options?: {
    promoCode?: string;
    commissionBump?: string;
    senderName?: string;
    includePerformanceTable?: boolean;
  }
): { subject: string; body: string } {
  const sender = options?.senderName?.trim() || 'Affiliate Partnerships Team';
  const cur = ctx.currency || pub.currency || '$';
  const achievedNative = formatCurrency(ctx.achievedSalesLocal, cur);
  const achievedUsd = `$${ctx.achievedSalesUsd.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  const salesDisplay =
    cur === '$' ? achievedNative : `${achievedNative} (~${achievedUsd} USD)`;

  const promoNote = options?.promoCode?.trim()
    ? `\nWe have also reserved an exclusive promo code (${options.promoCode.trim()}) to help you keep this momentum going.`
    : '';
  const bumpNote = options?.commissionBump?.trim()
    ? `\nOn top of your bonus, we can apply a ${options.commissionBump.trim()} commission boost for your next campaign push.`
    : '';

  if (ctx.status === 'eligible' && ctx.qualifiedTierName && ctx.bonusRewardEarned) {
    return {
      subject: `Congrats! You unlocked ${ctx.bonusRewardEarned} (${ctx.qualifiedTierName}) — ${pub.network} ${pub.region}`,
      body: `Hi ${pub.publisherName} team,

Congratulations! Since joining our ${pub.network} (${pub.region}) affiliate program (${ctx.joinDateDisplay}), you generated ${salesDisplay} in sales during ${ctx.windowUsedLabel}.

That qualifies you for our New Publisher Bonus Program:
• Tier Achieved: ${ctx.qualifiedTierName}
• Bonus Earned: ${ctx.bonusRewardEarned}${promoNote}${bumpNote}

Please confirm your preferred payout method or let us know if you need any fresh creative assets or exclusive offers to hit the next milestone.

Best regards,
${sender}`,
    };
  }

  if (
    (ctx.status === 'close_to_target' || ctx.status === 'in_progress') &&
    ctx.nextTierName &&
    ctx.nextTierReward &&
    ctx.nextTierTargetUsd !== undefined
  ) {
    const remainingUsd = Math.max(0, ctx.remainingUsd || 0).toLocaleString(
      'en-US',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    );
    const targetUsd = ctx.nextTierTargetUsd.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    return {
      subject: `You're close to unlocking a ${ctx.nextTierReward} — ${pub.network} ${pub.region}`,
      body: `Hi ${pub.publisherName} team,

Welcome aboard our ${pub.network} (${pub.region}) affiliate program! We checked your progress since joining (${ctx.joinDateDisplay}) and wanted to remind you about our New Publisher Bonus Program.

So far you have generated ${salesDisplay} during ${ctx.windowUsedLabel} — only $${remainingUsd} USD away from our $${targetUsd} target to unlock:
• Milestone: ${ctx.nextTierName}
• Extra Reward: ${ctx.nextTierReward}${promoNote}${bumpNote}

Reply if you'd like top-converting product links, high-converting banners, or an exclusive coupon code to help cross the finish line!

Best regards,
${sender}`,
    };
  }

  const starterLine =
    ctx.nextTierName && ctx.nextTierReward && ctx.nextTierTargetUsd
      ? `\n\n• First Milestone: ${ctx.nextTierName} — hit $${ctx.nextTierTargetUsd.toLocaleString('en-US')} USD in sales to earn ${ctx.nextTierReward}`
      : '';

  return {
    subject: `New Publisher Bonus Program (${pub.network} ${pub.region}) — Earn extra rewards`,
    body: `Hi ${pub.publisherName} team,

Welcome to our ${pub.network} (${pub.region}) affiliate program! Since you joined (${ctx.joinDateDisplay}), you're eligible for our New Publisher Bonus Program for partners who generate target sales within their first 30 to 60 days.${starterLine}${promoNote}${bumpNote}

Let us know what placements or promo angles work best for your audience and we'll send tailored offers and tracking links right away.

Best regards,
${sender}`,
  };
}
