import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  CheckCircle2,
  Download,
  Globe2,
  Mail,
  MousePointerClick,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  FxRatesConfig,
  LinkedSheet,
  OutreachRecord,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import {
  compareNullableNumber,
  compareNullableString,
} from '../utils/dateFormat';
import {
  MonthlyNewPublishersGroup,
  NewJoinedPublisher,
} from '../utils/newPublishers';
import { getRateToUsd } from './UsdSummaryView';

interface TopRegionsViewProps {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  fxRates: FxRatesConfig;
  joinedPublishersData?: {
    allJoined: NewJoinedPublisher[];
    byMonth: MonthlyNewPublishersGroup[];
    countByMonth: Map<string, number>;
  };
  customEmails?: Record<string, string>;
  outreachMap: Record<string, OutreachRecord>;
  selectedRegionFilter: string;
  onResetRegionFilter?: () => void;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
}

type GroupMode = 'network_region' | 'region';
type RankSortField =
  | 'label'
  | 'totalUsd'
  | 'latestUsd'
  | 'momPct'
  | 'payoutUsd'
  | 'cr'
  | 'totalClicks'
  | 'activePubs';

interface RegionMetrics {
  key: string;
  label: string;
  network: string;
  region: string;
  currency: string;
  isMultiCurrency: boolean;
  sheetCount: number;
  monthsTracked: number;
  totalUsd: number;
  totalNative: number;
  payoutUsd: number;
  payoutNative: number;
  latestMonthKey: string;
  latestMonthLabel: string;
  latestUsd: number;
  latestNative: number;
  prevMonthLabel: string;
  prevUsd: number;
  momPct: number | null;
  totalClicks: number;
  totalOrders: number;
  cr: number;
  aovUsd: number;
  listedPubs: number;
  activePubs: number;
  vipCount: number;
  risingCount: number;
  droppedCount: number;
  newJoinedCount: number;
  sharePct: number;
  topPublisher: PublisherInsight | null;
  publishers: PublisherInsight[];
  monthlyUsd: Map<string, { monthLabel: string; usd: number }>;
}

export const TopRegionsView: React.FC<TopRegionsViewProps> = ({
  sheets,
  insights,
  fxRates,
  joinedPublishersData,
  customEmails = {},
  outreachMap,
  selectedRegionFilter,
  onResetRegionFilter,
  onInspectPublisher,
  onOpenOutreach,
}) => {
  const [groupMode, setGroupMode] = useState<GroupMode>('network_region');
  const [sortBy, setSortBy] = useState<RankSortField>('totalUsd');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedRegionKey, setSelectedRegionKey] = useState<string>('');
  const MONTH_NAMES = [
    'January','February','March','April','May','June',
    'July','August','September','October','November','December',
  ];
  const shortMonth = (mk: string) => {
    const [y, m] = mk.split('-');
    const name = MONTH_NAMES[Number(m) - 1] || m;
    return `${name.slice(0, 3)} ${y}`;
  };

  // Discover all available months and how many sheets have data in each month
  const { allAvailableMonths, availableYears, defaultLastMonthKey, last3MonthKeys } =
    useMemo(() => {
      const monthSheets = new Map<string, Set<string>>();
      const monthLabelMap = new Map<string, string>();
      const years = new Set<string>();

      for (const sh of sheets) {
        for (const r of sh.summaryRows) {
          if (
            r.totalRevenue === 0 &&
            r.totalCommission === 0 &&
            r.totalClicks === 0 &&
            r.transactions === 0
          ) {
            continue;
          }
          years.add(r.monthKey.slice(0, 4));
          monthLabelMap.set(r.monthKey, r.monthLabel);
          const set = monthSheets.get(r.monthKey) || new Set<string>();
          set.add(sh.id);
          monthSheets.set(r.monthKey, set);
        }
      }
      for (const pub of insights) {
        for (const h of pub.history) {
          if (
            h.revenue === 0 &&
            h.commission === 0 &&
            h.clicks === 0 &&
            h.transactions === 0
          ) {
            continue;
          }
          years.add(h.monthKey.slice(0, 4));
          if (!monthLabelMap.has(h.monthKey)) {
            monthLabelMap.set(h.monthKey, h.monthLabel);
          }
          const set = monthSheets.get(h.monthKey) || new Set<string>();
          set.add(pub.sheetId);
          monthSheets.set(h.monthKey, set);
        }
      }

      const sortedKeys = Array.from(monthLabelMap.keys()).sort();
      let defaultKey = sortedKeys[sortedKeys.length - 1] || '';
      if (sortedKeys.length >= 2) {
        const newestKey = sortedKeys[sortedKeys.length - 1];
        const prevKey = sortedKeys[sortedKeys.length - 2];
        const newestCount = monthSheets.get(newestKey)?.size || 0;
        const prevCount = monthSheets.get(prevKey)?.size || 0;
        // If newest month only has partial sheet coverage (<50% of previous month),
        // default to the previous complete month so comparisons stay fair.
        if (prevCount >= 2 && newestCount < prevCount * 0.5) {
          defaultKey = prevKey;
        }
      }

      const defaultIdx = sortedKeys.indexOf(defaultKey);
      const endIdx = defaultIdx !== -1 ? defaultIdx + 1 : sortedKeys.length;
      const last3 = sortedKeys.slice(Math.max(0, endIdx - 3), endIdx);

      return {
        allAvailableMonths: sortedKeys.map((monthKey) => ({
          monthKey,
          monthLabel: monthLabelMap.get(monthKey) || monthKey,
          sheetCount: monthSheets.get(monthKey)?.size || 0,
        })),
        availableYears: Array.from(years).filter(Boolean).sort(),
        defaultLastMonthKey: defaultKey,
        last3MonthKeys: last3,
      };
    }, [sheets, insights]);

  // Period mode defaults to 'last_month' so every region is compared fairly on 1 month
  // instead of combining uneven histories (e.g. 24 mo vs 9 mo).
  const [periodMode, setPeriodMode] = useState<
    'last_month' | 'last_3m' | 'custom' | 'all_time'
  >('last_month');
  const [periodYear, setPeriodYear] = useState<string>('');
  const [periodMonth, setPeriodMonth] = useState<string>('');

  const last3Set = useMemo(() => new Set(last3MonthKeys), [last3MonthKeys]);
  const lastMonthSet = useMemo(
    () => (defaultLastMonthKey ? new Set([defaultLastMonthKey]) : new Set<string>()),
    [defaultLastMonthKey]
  );

  const inPeriod = (monthKey: string) => {
    if (periodMode === 'all_time') return true;
    if (periodMode === 'last_month') {
      return lastMonthSet.size === 0 ? true : lastMonthSet.has(monthKey);
    }
    if (periodMode === 'last_3m') {
      return last3Set.size === 0 ? true : last3Set.has(monthKey);
    }
    return (
      (!periodYear || monthKey.slice(0, 4) === periodYear) &&
      (!periodMonth || monthKey.slice(5, 7) === periodMonth)
    );
  };

  const periodActive = periodMode !== 'all_time';

  const periodLabel = (() => {
    if (periodMode === 'all_time') return 'All time';
    if (periodMode === 'last_month') {
      if (!defaultLastMonthKey) return 'Last month';
      const [y, m] = defaultLastMonthKey.split('-');
      return `${MONTH_NAMES[Number(m) - 1] || m} ${y} (Last Month)`;
    }
    if (periodMode === 'last_3m') {
      if (last3MonthKeys.length === 0) return 'Last 3 months';
      const start = shortMonth(last3MonthKeys[0]);
      const end = shortMonth(last3MonthKeys[last3MonthKeys.length - 1]);
      return `Last ${last3MonthKeys.length} Months (${start} – ${end})`;
    }
    if (periodYear && periodMonth) {
      return `${MONTH_NAMES[Number(periodMonth) - 1]} ${periodYear}`;
    }
    if (periodYear) return `Year ${periodYear}`;
    if (periodMonth) return `${MONTH_NAMES[Number(periodMonth) - 1]} (all years)`;
    return 'All time';
  })();

  // Keep dropdown values in sync with preset modes for clarity
  const dropdownYearValue =
    periodMode === 'last_month'
      ? defaultLastMonthKey.slice(0, 4)
      : periodMode === 'custom'
        ? periodYear
        : '';
  const dropdownMonthValue =
    periodMode === 'last_month'
      ? defaultLastMonthKey.slice(5, 7)
      : periodMode === 'custom'
        ? periodMonth
        : '';

  // Publisher figures recomputed for the selected period only, so the
  // top publisher / channel mix / region publisher list match the totals.
  const periodInsights = useMemo<PublisherInsight[]>(() => {
    if (!periodActive) return insights;
    return insights.map((pub) => {
      const pts = pub.history.filter((h) => inPeriod(h.monthKey));
      const last = pts[pts.length - 1];
      const clicks = pts.reduce((a, h) => a + h.clicks, 0);
      const orders = pts.reduce((a, h) => a + h.transactions, 0);
      return {
        ...pub,
        totalRevenue: pts.reduce((a, h) => a + h.revenue, 0),
        totalCommission: pts.reduce((a, h) => a + h.commission, 0),
        totalClicks: clicks,
        totalTransactions: orders,
        latestRevenue: last?.revenue ?? 0,
        latestMonthKey: last?.monthKey ?? '',
        latestMonthLabel: last?.monthLabel ?? '—',
        conversionRate: clicks > 0 ? (orders / clicks) * 100 : 0,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insights, periodMode, periodYear, periodMonth, defaultLastMonthKey, last3MonthKeys]);

  // Build regional performance aggregates across filtered sheets & insights
  const { regionList, allMonths, grandTotalUsd, topWinners } = useMemo(() => {
    const groupMap = new Map<
      string,
      {
        key: string;
        label: string;
        network: string;
        region: string;
        currencies: Set<string>;
        sheetIds: Set<string>;
        monthTotals: Map<
          string,
          {
            monthKey: string;
            monthLabel: string;
            usd: number;
            native: number;
            payoutUsd: number;
            payoutNative: number;
            clicks: number;
            orders: number;
            listed: number;
            withSales: number;
          }
        >;
      }
    >();

    const allMonthMap = new Map<string, string>();

    for (const s of sheets) {
      const rate = getRateToUsd(s.currency, fxRates);
      const key =
        groupMode === 'region'
          ? s.region.trim() || 'Global'
          : `${s.network} ${s.region}`.trim();
      const label =
        groupMode === 'region'
          ? s.region.trim() || 'Global'
          : `${s.network} ${s.region}`.trim();

      const grp = groupMap.get(key) || {
        key,
        label,
        network: groupMode === 'region' ? 'All Networks' : s.network,
        region: s.region,
        currencies: new Set<string>(),
        sheetIds: new Set<string>(),
        monthTotals: new Map(),
      };
      grp.currencies.add(s.currency || '$');
      grp.sheetIds.add(s.id);

      if (s.summaryRows.length > 0) {
        for (const r of s.summaryRows) {
          if (
            r.totalRevenue === 0 &&
            r.totalCommission === 0 &&
            r.totalClicks === 0 &&
            r.transactions === 0
          ) {
            continue;
          }
          allMonthMap.set(r.monthKey, r.monthLabel);
          const m = grp.monthTotals.get(r.monthKey) || {
            monthKey: r.monthKey,
            monthLabel: r.monthLabel,
            usd: 0,
            native: 0,
            payoutUsd: 0,
            payoutNative: 0,
            clicks: 0,
            orders: 0,
            listed: 0,
            withSales: 0,
          };
          m.usd += r.totalRevenue * rate;
          m.native += r.totalRevenue;
          m.payoutUsd += r.totalCommission * rate;
          m.payoutNative += r.totalCommission;
          m.clicks += r.totalClicks;
          m.orders += r.transactions;
          m.listed += r.publishersListed;
          m.withSales += r.publishersWithSales;
          grp.monthTotals.set(r.monthKey, m);
        }
      }

      groupMap.set(key, grp);
    }

    // Group insights by region key
    const insightsByKey = new Map<string, PublisherInsight[]>();
    for (const p of periodInsights) {
      const k =
        groupMode === 'region'
          ? p.region.trim() || 'Global'
          : `${p.network} ${p.region}`.trim();
      const arr = insightsByKey.get(k) || [];
      arr.push(p);
      insightsByKey.set(k, arr);

      // Fallback if sheet had no summaryRows
      if (!groupMap.has(k)) {
        const rate = getRateToUsd(p.currency, fxRates);
        const grp = {
          key: k,
          label: k,
          network: groupMode === 'region' ? 'All Networks' : p.network,
          region: p.region,
          currencies: new Set<string>([p.currency || '$']),
          sheetIds: new Set<string>([p.sheetId]),
          monthTotals: new Map<
            string,
            {
              monthKey: string;
              monthLabel: string;
              usd: number;
              native: number;
              payoutUsd: number;
              payoutNative: number;
              clicks: number;
              orders: number;
              listed: number;
              withSales: number;
            }
          >(),
        };
        for (const h of p.history) {
          allMonthMap.set(h.monthKey, h.monthLabel);
          const m = grp.monthTotals.get(h.monthKey) || {
            monthKey: h.monthKey,
            monthLabel: h.monthLabel,
            usd: 0,
            native: 0,
            payoutUsd: 0,
            payoutNative: 0,
            clicks: 0,
            orders: 0,
            listed: 0,
            withSales: 0,
          };
          m.usd += h.revenue * rate;
          m.native += h.revenue;
          m.payoutUsd += h.commission * rate;
          m.payoutNative += h.commission;
          m.clicks += h.clicks;
          m.orders += h.transactions;
          m.listed += 1;
          if (h.revenue > 0) m.withSales += 1;
          grp.monthTotals.set(h.monthKey, m);
        }
        groupMap.set(k, grp);
      }
    }

    // Count new joined publishers per region key
    const joinedByKey = new Map<string, number>();
    for (const j of joinedPublishersData?.allJoined || []) {
      if (periodActive && !inPeriod(j.joiningMonthKey)) continue;
      const k =
        groupMode === 'region'
          ? j.region.trim() || 'Global'
          : `${j.network} ${j.region}`.trim();
      joinedByKey.set(k, (joinedByKey.get(k) || 0) + 1);
    }

    let sumAllUsd = 0;
    const rawList: RegionMetrics[] = [];

    for (const grp of groupMap.values()) {
      const sortedMonths = Array.from(grp.monthTotals.values()).sort((a, b) =>
        a.monthKey.localeCompare(b.monthKey)
      );
      // Totals count ONLY the selected period, same for every region.
      const periodMonths = sortedMonths.filter((m) => inPeriod(m.monthKey));
      const totalUsd = periodMonths.reduce((a, m) => a + m.usd, 0);
      const totalNative = periodMonths.reduce((a, m) => a + m.native, 0);
      const payoutUsd = periodMonths.reduce((a, m) => a + m.payoutUsd, 0);
      const payoutNative = periodMonths.reduce(
        (a, m) => a + m.payoutNative,
        0
      );
      const totalClicks = periodMonths.reduce((a, m) => a + m.clicks, 0);
      const totalOrders = periodMonths.reduce((a, m) => a + m.orders, 0);

      const latest = periodMonths[periodMonths.length - 1] || null;
      // MoM compares against the month before the period's latest month,
      // even when that previous month sits outside the selected period.
      const latestIdx = latest
        ? sortedMonths.findIndex((m) => m.monthKey === latest.monthKey)
        : -1;
      const prev = latestIdx > 0 ? sortedMonths[latestIdx - 1] : null;

      const latestUsd = latest?.usd ?? 0;
      const latestNative = latest?.native ?? 0;
      const prevUsd = prev?.usd ?? 0;
      const momPct =
        prev && prev.usd > 0 && latest
          ? Number((((latest.usd - prev.usd) / prev.usd) * 100).toFixed(1))
          : null;

      const cr =
        totalClicks > 0 ? Number(((totalOrders / totalClicks) * 100).toFixed(2)) : 0;
      const aovUsd = totalOrders > 0 ? totalUsd / totalOrders : 0;

      const regionPubs = [...(insightsByKey.get(grp.key) || [])].sort(
        (a, b) => b.totalRevenue - a.totalRevenue
      );
      const activePubs =
        latest?.withSales && latest.withSales > 0
          ? latest.withSales
          : regionPubs.filter((p) => p.latestRevenue > 0).length;
      const listedPubs =
        latest?.listed && latest.listed > 0 ? latest.listed : regionPubs.length;

      const vipCount = regionPubs.filter((p) => p.segment === 'top').length;
      const risingCount = regionPubs.filter((p) => p.segment === 'rising').length;
      const droppedCount = regionPubs.filter(
        (p) => p.segment === 'dropped'
      ).length;

      const isMultiCurrency = grp.currencies.size > 1;
      const currency = isMultiCurrency
        ? '$'
        : Array.from(grp.currencies)[0] || '$';

      const monthlyUsd = new Map<string, { monthLabel: string; usd: number }>();
      for (const m of periodMonths) {
        monthlyUsd.set(m.monthKey, { monthLabel: m.monthLabel, usd: m.usd });
      }

      sumAllUsd += totalUsd;

      rawList.push({
        key: grp.key,
        label: grp.label,
        network: grp.network,
        region: grp.region,
        currency,
        isMultiCurrency,
        sheetCount: grp.sheetIds.size,
        monthsTracked: periodMonths.length,
        totalUsd,
        totalNative,
        payoutUsd,
        payoutNative,
        latestMonthKey: latest?.monthKey || '',
        latestMonthLabel: latest?.monthLabel || '—',
        latestUsd,
        latestNative,
        prevMonthLabel: prev?.monthLabel || '—',
        prevUsd,
        momPct,
        totalClicks,
        totalOrders,
        cr,
        aovUsd,
        listedPubs,
        activePubs,
        vipCount,
        risingCount,
        droppedCount,
        newJoinedCount: joinedByKey.get(grp.key) || 0,
        sharePct: 0,
        topPublisher: regionPubs[0] || null,
        publishers: regionPubs,
        monthlyUsd,
      });
    }

    for (const item of rawList) {
      item.sharePct =
        sumAllUsd > 0
          ? Number(((item.totalUsd / sumAllUsd) * 100).toFixed(1))
          : 0;
    }

    const sortedList = [...rawList].sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'label':
          return compareNullableString(a.label, b.label, sortDir);
        case 'latestUsd':
          cmp = compareNullableNumber(a.latestUsd, b.latestUsd, sortDir);
          break;
        case 'momPct':
          cmp = compareNullableNumber(a.momPct, b.momPct, sortDir);
          break;
        case 'payoutUsd':
          cmp = compareNullableNumber(a.payoutUsd, b.payoutUsd, sortDir);
          break;
        case 'cr':
          cmp = compareNullableNumber(a.cr, b.cr, sortDir);
          break;
        case 'totalClicks':
          cmp = compareNullableNumber(a.totalClicks, b.totalClicks, sortDir);
          break;
        case 'activePubs':
          cmp = compareNullableNumber(a.activePubs, b.activePubs, sortDir);
          break;
        default:
          cmp = compareNullableNumber(a.totalUsd, b.totalUsd, sortDir);
          break;
      }
      if (cmp !== 0) return cmp;
      return compareNullableString(a.label, b.label, 'asc');
    });

    const sortedMonthsAll = Array.from(allMonthMap.entries())
      .filter(([monthKey]) => inPeriod(monthKey))
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));

    const bySales = [...rawList].sort((a, b) => b.totalUsd - a.totalUsd);
    const byGrowth = [...rawList]
      .filter((r) => r.momPct !== null)
      .sort((a, b) => (b.momPct ?? -999) - (a.momPct ?? -999));
    const byCr = [...rawList]
      .filter((r) => r.totalClicks > 0)
      .sort((a, b) => b.cr - a.cr);
    const byActive = [...rawList].sort((a, b) => b.activePubs - a.activePubs);

    return {
      regionList: sortedList,
      allMonths: sortedMonthsAll,
      grandTotalUsd: sumAllUsd,
      topWinners: {
        sales: bySales[0] || null,
        growth: byGrowth[0] || null,
        cr: byCr[0] || null,
        active: byActive[0] || null,
      },
    };
  }, [sheets, periodInsights, fxRates, groupMode, sortBy, sortDir, joinedPublishersData, periodMode, periodYear, periodMonth, defaultLastMonthKey, last3MonthKeys]);

  const toggleRegionHeaderSort = (field: RankSortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'label' ? 'asc' : 'desc');
    }
  };

  const renderRegionSortIcon = (field: RankSortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const focusedRegion = useMemo(() => {
    if (regionList.length === 0) return null;
    return (
      regionList.find((r) => r.key === selectedRegionKey) || regionList[0]
    );
  }, [regionList, selectedRegionKey]);

  const focusedChannelMix = useMemo(() => {
    if (!focusedRegion) return [];
    const map = new Map<
      string,
      { type: string; revenue: number; clicks: number; orders: number; count: number }
    >();
    let sum = 0;
    for (const p of focusedRegion.publishers) {
      const label = p.mediaType?.trim() || 'Other / Unspecified';
      sum += p.totalRevenue;
      const cur = map.get(label) || {
        type: label,
        revenue: 0,
        clicks: 0,
        orders: 0,
        count: 0,
      };
      cur.revenue += p.totalRevenue;
      cur.clicks += p.totalClicks;
      cur.orders += p.totalTransactions;
      cur.count += 1;
      map.set(label, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .map((item) => ({
        ...item,
        sharePct: sum > 0 ? (item.revenue / sum) * 100 : 0,
      }));
  }, [focusedRegion]);

  const handleExportRegionsCsv = () => {
    const headers = [
      'Period',
      'Rank',
      'Region / Network',
      'Currency',
      'Share of Revenue %',
      'Total Sales (USD)',
      'Total Sales (Native)',
      'Latest Month',
      'Latest Sales (USD)',
      'Prev Month Sales (USD)',
      'MoM %',
      'Pub Payout (USD)',
      'Clicks',
      'Orders',
      'CR %',
      'AOV (USD)',
      'Active Publishers',
      'Listed Publishers',
      'New Joined',
      'VIPs',
      'Rising',
      'Dropped',
      'Top Publisher',
      'Top Publisher Email',
    ];
    const rows = regionList.map((r, idx) => {
      const topEmail = r.topPublisher
        ? customEmails[r.topPublisher.uid] || r.topPublisher.email || ''
        : '';
      return [
        periodLabel,
        String(idx + 1),
        r.label,
        r.isMultiCurrency ? 'USD (Mixed)' : r.currency,
        `${r.sharePct.toFixed(1)}%`,
        r.totalUsd.toFixed(2),
        r.isMultiCurrency ? r.totalUsd.toFixed(2) : r.totalNative.toFixed(2),
        r.latestMonthLabel,
        r.latestUsd.toFixed(2),
        r.prevUsd.toFixed(2),
        r.momPct !== null ? `${r.momPct}%` : '',
        r.payoutUsd.toFixed(2),
        String(Math.round(r.totalClicks)),
        String(Math.round(r.totalOrders)),
        `${r.cr.toFixed(2)}%`,
        r.aovUsd.toFixed(2),
        String(r.activePubs),
        String(r.listedPubs),
        String(r.newJoinedCount),
        String(r.vipCount),
        String(r.risingCount),
        String(r.droppedCount),
        r.topPublisher?.publisherName || '',
        topEmail,
      ];
    });
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `top-performing-regions-${periodLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFocusedPublishersCsv = () => {
    if (!focusedRegion) return;
    const headers = [
      'Rank',
      'Publisher Name',
      'Publisher ID',
      'Network',
      'Region',
      'Media Type',
      'Joining Month',
      'Latest Month',
      'Latest Sales',
      'Total Sales',
      'Total Clicks',
      'Total Orders',
      'CR %',
      'Email',
    ];
    const rows = focusedRegion.publishers.map((p, idx) => [
      String(idx + 1),
      p.publisherName,
      p.publisherId || '',
      p.network,
      p.region,
      p.mediaType || '',
      p.joiningMonth || p.joinDate || '',
      p.latestMonthLabel,
      p.latestRevenue.toFixed(2),
      p.totalRevenue.toFixed(2),
      String(Math.round(p.totalClicks)),
      String(Math.round(p.totalTransactions)),
      `${p.conversionRate.toFixed(2)}%`,
      customEmails[p.uid] || p.email || '',
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${focusedRegion.label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-top-publishers-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {selectedRegionFilter !== 'all' && onResetRegionFilter && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-blue-900">
            Dashboard filter is currently narrowed to region{' '}
            <strong>{selectedRegionFilter}</strong>. Reset to compare all
            regions side-by-side.
          </span>
          <button
            type="button"
            onClick={onResetRegionFilter}
            className="px-3 py-1.5 font-medium text-blue-800 bg-white border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
          >
            Show All Regions
          </button>
        </div>
      )}

      {/* Period filter — defaults to Last Month for a fair same-period comparison */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">
            Top Regions — {periodLabel}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {periodMode === 'all_time'
              ? 'All time totals: jis sheet mein zyada months hain wo bari lag sakti hai. Fair comparison ke liye Last Month ya specific year chunein.'
              : 'Har region sirf isi period par compare ho raha hai — kam ya zyada months wali sheets ka farq khatam.'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => {
                setPeriodMode('last_month');
                setPeriodYear('');
                setPeriodMonth('');
                setSelectedRegionKey('');
              }}
              className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                periodMode === 'last_month'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Last Month
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriodMode('last_3m');
                setPeriodYear('');
                setPeriodMonth('');
                setSelectedRegionKey('');
              }}
              className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                periodMode === 'last_3m'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Last 3 Mo
            </button>
            {availableYears.map((y) => {
              const isYrActive =
                periodMode === 'custom' && periodYear === y && !periodMonth;
              return (
                <button
                  key={y}
                  type="button"
                  onClick={() => {
                    setPeriodMode('custom');
                    setPeriodYear(y);
                    setPeriodMonth('');
                    setSelectedRegionKey('');
                  }}
                  className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    isYrActive
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {y}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setPeriodMode('all_time');
                setPeriodYear('');
                setPeriodMonth('');
                setSelectedRegionKey('');
              }}
              className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                periodMode === 'all_time'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Time
            </button>
          </div>

          <select
            value={dropdownYearValue}
            onChange={(e) => {
              const yr = e.target.value;
              setPeriodYear(yr);
              if (!yr && !dropdownMonthValue) {
                setPeriodMode('all_time');
              } else {
                setPeriodMode('custom');
                if (periodMode === 'last_month') {
                  setPeriodMonth(defaultLastMonthKey.slice(5, 7));
                }
              }
              setSelectedRegionKey('');
            }}
            aria-label="Filter by year"
            className="h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 cursor-pointer"
          >
            <option value="">All years</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={dropdownMonthValue}
            onChange={(e) => {
              const mo = e.target.value;
              setPeriodMonth(mo);
              if (periodMode === 'last_month') {
                setPeriodYear(defaultLastMonthKey.slice(0, 4));
              }
              if (!mo && !dropdownYearValue) {
                setPeriodMode('all_time');
              } else {
                setPeriodMode('custom');
              }
              setSelectedRegionKey('');
            }}
            aria-label="Filter by month"
            className="h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 cursor-pointer"
          >
            <option value="">All months</option>
            {MONTH_NAMES.map((name, i) => (
              <option
                key={name}
                value={String(i + 1).padStart(2, '0')}
              >
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Top 4 Regional Winner KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-blue-700">
            <span className="inline-flex items-center gap-1.5">
              <Award className="w-4 h-4" />
              #1 Top Performing Region
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900 truncate">
            {topWinners.sales ? topWinners.sales.label : '—'}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {topWinners.sales
                ? formatCurrency(topWinners.sales.totalUsd, '$')
                : '$0.00'}
            </span>
            <span className="text-xs font-mono tabular-nums text-blue-700 font-medium">
              {topWinners.sales ? `${topWinners.sales.sharePct}% share` : ''}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {topWinners.sales &&
            !topWinners.sales.isMultiCurrency &&
            topWinners.sales.currency !== '$'
              ? `Native: ${formatCurrency(
                  topWinners.sales.totalNative,
                  topWinners.sales.currency
                )}`
              : 'Normalized in USD across all sheets'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4" />
              Fastest Growing (MoM %)
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900 truncate">
            {topWinners.growth ? topWinners.growth.label : '—'}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-xl font-semibold font-mono tabular-nums ${
                (topWinners.growth?.momPct ?? 0) >= 0
                  ? 'text-emerald-700'
                  : 'text-red-600'
              }`}
            >
              {topWinners.growth?.momPct !== null &&
              topWinners.growth?.momPct !== undefined
                ? `${topWinners.growth.momPct >= 0 ? '+' : ''}${topWinners.growth.momPct.toFixed(1)}%`
                : '—'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {topWinners.growth ? topWinners.growth.latestMonthLabel : ''}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {topWinners.growth
              ? `Latest: ${formatCurrency(topWinners.growth.latestUsd, '$')}`
              : 'Needs 2+ months to compare'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-blue-700" />
              Highest Conversion Rate
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900 truncate">
            {topWinners.cr ? topWinners.cr.label : '—'}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {topWinners.cr ? `${topWinners.cr.cr.toFixed(2)}%` : '0.00%'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {topWinners.cr ? `AOV ${formatCurrency(topWinners.cr.aovUsd, '$')}` : ''}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {topWinners.cr
              ? `${formatInt(topWinners.cr.totalOrders)} orders / ${formatInt(topWinners.cr.totalClicks)} clicks`
              : 'No click data'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-blue-700" />
              Most Active Partners
            </span>
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900 truncate">
            {topWinners.active ? topWinners.active.label : '—'}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {topWinners.active ? formatInt(topWinners.active.activePubs) : '0'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {topWinners.active
                ? `of ${formatInt(topWinners.active.listedPubs)} listed`
                : ''}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {topWinners.active
              ? `${topWinners.active.vipCount} VIPs · ${topWinners.active.risingCount} rising · ${topWinners.active.newJoinedCount} new`
              : ''}
          </div>
        </div>
      </div>

      {/* Controls + Regional Share Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-blue-700" />
              Top Countries &amp; Regions (All in USD)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare every country fairly in US dollars. Click any row to see
              its top partners below. Showing: <strong>{periodLabel}</strong>
              {periodActive
                ? ' (same period applied to every region).'
                : ` (${allAvailableMonths.length} available months combined — switch to Last Month or a Year for a fair comparison).`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setGroupMode('network_region');
                  setSelectedRegionKey('');
                }}
                className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  groupMode === 'network_region'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Network &amp; Region
              </button>
              <button
                type="button"
                onClick={() => {
                  setGroupMode('region');
                  setSelectedRegionKey('');
                }}
                className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  groupMode === 'region'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Combined by Region
              </button>
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as RankSortField)}
              aria-label="Rank regions by"
              className="h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 cursor-pointer"
            >
              <option value="totalUsd">Rank by Total Sales (USD)</option>
              <option value="latestUsd">Rank by Latest Month (USD)</option>
              <option value="momPct">Rank by MoM Growth %</option>
              <option value="cr">Rank by Conversion Rate %</option>
              <option value="totalClicks">Rank by Traffic (Clicks)</option>
              <option value="activePubs">Rank by Active Publishers</option>
            </select>

            <button
              type="button"
              onClick={handleExportRegionsCsv}
              disabled={regionList.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Regions CSV
            </button>
          </div>
        </div>

        {/* Visual USD Revenue Share Bars */}
        {regionList.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            {regionList.map((r, idx) => {
              const isSelected = focusedRegion?.key === r.key;
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setSelectedRegionKey(r.key)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70 border-blue-300'
                      : 'bg-slate-50/50 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <span className="font-mono tabular-nums text-slate-400">
                        #{idx + 1}
                      </span>
                      <span>{r.label}</span>
                      <span className="text-[11px] font-normal text-slate-500 font-mono">
                        {r.monthsTracked === 0
                          ? `no data in ${periodLabel}`
                          : `${r.activePubs} active · ${r.cr.toFixed(2)}% CR${
                              allMonths.length > 1 && r.monthsTracked < allMonths.length
                                ? ` · ${r.monthsTracked}/${allMonths.length} mo`
                                : !periodActive
                                  ? ` · ${r.monthsTracked} mo`
                                  : ''
                            }`}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      {r.momPct !== null && (
                        <span
                          className={
                            r.momPct >= 0
                              ? 'text-emerald-700 font-medium'
                              : 'text-red-600 font-medium'
                          }
                        >
                          {r.momPct >= 0 ? '+' : ''}
                          {r.momPct.toFixed(1)}% MoM
                        </span>
                      )}
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(r.totalUsd, '$')}
                      </span>
                      <span className="text-slate-500 w-12 text-right">
                        {r.sharePct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-slate-200/70 rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        idx === 0 ? 'bg-blue-700' : 'bg-blue-500'
                      }`}
                      style={{
                        width: `${Math.max(2, Math.min(100, r.sharePct))}%`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Regional Comparison Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Complete Regional Performance Matrix
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sales (USD &amp; native currency), Payout, Traffic, Conversion,
              Partner health, and #1 publisher per region
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600 font-medium">
            Combined Total: {formatCurrency(grandTotalUsd, '$')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-3">#</th>
                <th
                  className="py-2.5 px-3 whitespace-nowrap"
                  aria-sort={
                    sortBy === 'label'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('label')}
                    className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                      sortBy === 'label' ? 'text-blue-700' : ''
                    }`}
                  >
                    Region / Network
                    {renderRegionSortIcon('label')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">Share</th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'totalUsd'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('totalUsd')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'totalUsd' ? 'text-blue-700' : ''
                    }`}
                  >
                    Total Sales (USD)
                    {renderRegionSortIcon('totalUsd')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'latestUsd'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('latestUsd')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'latestUsd' ? 'text-blue-700' : ''
                    }`}
                  >
                    Latest Mo (USD)
                    {renderRegionSortIcon('latestUsd')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'momPct'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('momPct')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'momPct' ? 'text-blue-700' : ''
                    }`}
                  >
                    MoM Δ
                    {renderRegionSortIcon('momPct')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'payoutUsd'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('payoutUsd')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'payoutUsd' ? 'text-blue-700' : ''
                    }`}
                  >
                    Payout (USD)
                    {renderRegionSortIcon('payoutUsd')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'totalClicks'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('totalClicks')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'totalClicks' ? 'text-blue-700' : ''
                    }`}
                  >
                    Clicks / Orders
                    {renderRegionSortIcon('totalClicks')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'cr'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('cr')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'cr' ? 'text-blue-700' : ''
                    }`}
                  >
                    CR % / AOV
                    {renderRegionSortIcon('cr')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'activePubs'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleRegionHeaderSort('activePubs')}
                    className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                      sortBy === 'activePubs' ? 'text-blue-700' : ''
                    }`}
                  >
                    Active / New Joined
                    {renderRegionSortIcon('activePubs')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">VIP / Ris / Drop</th>
                <th className="py-2.5 px-4">#1 Top Publisher</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {regionList.length === 0 ? (
                <tr>
                  <td
                    colSpan={12}
                    className="py-10 text-center text-sm text-slate-500"
                  >
                    No regional data available for the active filters.
                  </td>
                </tr>
              ) : (
                regionList.map((r, idx) => {
                  const isSelected = focusedRegion?.key === r.key;
                  return (
                    <tr
                      key={r.key}
                      onClick={() => setSelectedRegionKey(r.key)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70 hover:bg-blue-50'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {r.label}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.sheetCount} sheet(s) · {r.monthsTracked}
                          {periodActive ? `/${allMonths.length}` : ''} mo
                          data ·{' '}
                          {r.isMultiCurrency ? 'Mixed' : r.currency}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-blue-700 whitespace-nowrap">
                        {r.sharePct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {formatCurrency(r.totalUsd, '$')}
                        </div>
                        {!r.isMultiCurrency && r.currency !== '$' && (
                          <div className="text-[10px] text-slate-400">
                            {formatCurrency(r.totalNative, r.currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-900">
                          {formatCurrency(r.latestUsd, '$')}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.latestMonthLabel}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {r.momPct === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={
                              r.momPct >= 0
                                ? 'text-emerald-700 font-medium'
                                : 'text-red-600 font-medium'
                            }
                          >
                            {r.momPct >= 0 ? '+' : ''}
                            {r.momPct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{formatCurrency(r.payoutUsd, '$')}</div>
                        {r.totalUsd > 0 && (
                          <div className="text-[10px] text-slate-400">
                            {((r.payoutUsd / r.totalUsd) * 100).toFixed(1)}%
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900">
                          {formatInt(r.totalClicks)} clk
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {formatInt(r.totalOrders)} ord
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 font-medium">
                          {r.cr.toFixed(2)}%
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {formatCurrency(r.aovUsd, '$')}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900">
                          {formatInt(r.activePubs)} / {formatInt(r.listedPubs)}
                        </div>
                        <div className="text-[10px] text-blue-700">
                          +{formatInt(r.newJoinedCount)} joined
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-[11px]">
                        <span className="text-blue-700 font-medium">
                          {r.vipCount}
                        </span>
                        {' / '}
                        <span className="text-emerald-700 font-medium">
                          {r.risingCount}
                        </span>
                        {' / '}
                        <span className="text-red-600 font-medium">
                          {r.droppedCount}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 max-w-[200px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {r.topPublisher ? (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                onInspectPublisher(r.topPublisher!)
                              }
                              className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                            >
                              {r.topPublisher.publisherName}
                            </button>
                            <div className="text-[10px] font-mono text-slate-500">
                              {formatCurrency(
                                r.topPublisher.totalRevenue,
                                r.topPublisher.currency
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Month-by-Month Regional Sales Matrix (USD) */}
      {allMonths.length > 0 && regionList.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Month-by-Month Regional Sales Comparison (USD)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Track which region led brand sales each month
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {allMonths.length} month(s)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Month</th>
                  {regionList.map((r) => (
                    <th key={r.key} className="py-2.5 px-3 text-right">
                      {r.label}
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right">Combined USD</th>
                  <th className="py-2.5 px-4">Monthly Leader</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {allMonths.map((m) => {
                  let rowTotal = 0;
                  let leaderLabel = '—';
                  let leaderUsd = -1;
                  for (const r of regionList) {
                    const val = r.monthlyUsd.get(m.monthKey)?.usd || 0;
                    rowTotal += val;
                    if (val > leaderUsd) {
                      leaderUsd = val;
                      leaderLabel = r.label;
                    }
                  }
                  return (
                    <tr key={m.monthKey} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {m.monthLabel}
                      </td>
                      {regionList.map((r) => {
                        const val = r.monthlyUsd.get(m.monthKey)?.usd || 0;
                        const isLeader = val > 0 && r.label === leaderLabel;
                        return (
                          <td
                            key={r.key}
                            className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                              isLeader
                                ? 'font-semibold text-blue-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {val > 0 ? formatCurrency(val, '$') : '—'}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(rowTotal, '$')}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-blue-700 whitespace-nowrap">
                        {leaderUsd > 0 ? leaderLabel : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Selected Region Deep-Dive: Channel Mix + Top Performing Publishers */}
      {focusedRegion && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Channel / Media Type Mix for Selected Region */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
            <div className="pb-4 border-b border-slate-100">
              <div className="text-xs font-medium text-blue-700">
                Selected Region Breakdown
              </div>
              <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                {focusedRegion.label} — Partner Mix
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {focusedRegion.publishers.length} tracked publishers ·{' '}
                {focusedRegion.vipCount} VIPs · {focusedRegion.risingCount} rising
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 py-4 border-b border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Total Sales (USD)</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatCurrency(focusedRegion.totalUsd, '$')}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Conversion Rate</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {focusedRegion.cr.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Clicks</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 flex items-center gap-1">
                  <MousePointerClick className="w-3.5 h-3.5 text-slate-400" />
                  {formatInt(focusedRegion.totalClicks)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">New Joined</div>
                <div className="font-mono tabular-nums font-semibold text-blue-700 mt-0.5">
                  {formatInt(focusedRegion.newJoinedCount)}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3 flex-1">
              <div className="text-xs font-semibold text-slate-800">
                Sales by Media / Channel Type
              </div>
              {focusedChannelMix.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No publisher media type metadata available for this region.
                </div>
              ) : (
                focusedChannelMix.slice(0, 7).map((ch) => (
                  <div key={ch.type} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 truncate pr-2">
                        {ch.type} ({ch.count})
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 shrink-0">
                        {formatCurrency(ch.revenue, focusedRegion.currency, true)}{' '}
                        · {ch.sharePct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-blue-700"
                        style={{ width: `${Math.max(3, ch.sharePct)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Top Publishers in Selected Region */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Top Publishers in {focusedRegion.label}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Highest-performing partners in this region (with emails where
                  available)
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportFocusedPublishersCsv}
                disabled={focusedRegion.publishers.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Region CSV
              </button>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">#</th>
                    <th className="py-2.5 px-3">Publisher Name</th>
                    <th className="py-2.5 px-3">Publisher ID</th>
                    <th className="py-2.5 px-3 text-right">Latest Sales</th>
                    <th className="py-2.5 px-3 text-right">Total Sales</th>
                    <th className="py-2.5 px-3 text-right">Clicks / CR</th>
                    <th className="py-2.5 px-3">Email</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {focusedRegion.publishers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No individual publisher rows found for{' '}
                        {focusedRegion.label}.
                      </td>
                    </tr>
                  ) : (
                    focusedRegion.publishers.slice(0, 25).map((pub, idx) => {
                      const resolvedEmail =
                        customEmails[pub.uid] || pub.email || '';
                      const contacted = outreachMap[pub.uid];
                      return (
                        <tr key={pub.uid} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3 max-w-[200px]">
                            <button
                              type="button"
                              onClick={() => onInspectPublisher(pub)}
                              className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                            >
                              {pub.publisherName}
                            </button>
                            {pub.mediaType && (
                              <div className="text-[11px] text-slate-500 truncate">
                                {pub.mediaType}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {pub.publisherId || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(pub.latestRevenue, pub.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrency(pub.totalRevenue, pub.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {formatInt(pub.totalClicks)} ·{' '}
                            {pub.conversionRate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 max-w-[180px] truncate">
                            {resolvedEmail || (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {contacted && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenOutreach(pub)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                              >
                                <Mail className="w-3 h-3" />
                                Email
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
