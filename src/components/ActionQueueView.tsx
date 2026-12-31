import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Mail,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_FX_RATES,
  getRateToUsd,
} from './UsdSummaryView';
import { ExcelExportModal } from './ExcelExportModal';
import {
  ExcelSegmentOption,
  exportConsistentPublishersExcel,
} from '../utils/excelExport';
import {
  FxRatesConfig,
  OutreachRecord,
  PublisherInsight,
  PublisherSegment,
  ThresholdConfig,
} from '../types/affiliate';
import {
  DEFAULT_THRESHOLDS,
  formatCurrency,
  formatInt,
} from '../utils/analyzer';
import {
  MonthlyNewPublishersGroup,
  NewJoinedPublisher,
} from '../utils/newPublishers';
import {
  compareNullableNumber,
  compareNullableString,
  formatDisplayDate,
  parseDateToTimestamp,
  parseMonthToKey,
} from '../utils/dateFormat';

interface ActionQueueViewProps {
  insights: PublisherInsight[];
  consistentInsights?: PublisherInsight[];
  allNetworkInsights?: PublisherInsight[];
  fxRates?: FxRatesConfig;
  joinedPublishersData?: {
    allJoined: NewJoinedPublisher[];
    byMonth: MonthlyNewPublishersGroup[];
  };
  availableMonths?: Array<{ monthKey: string; monthLabel: string }>;
  activeMonthKeys?: string[];
  selectedNetwork?: string;
  selectedRegion?: string;
  selectedSheetId?: string;
  selectedMediaType?: string;
  selectedTier?: 'all' | 'zero' | 'micro' | 'mid' | 'top';
  searchQuery?: string;
  availableMediaTypes?: string[];
  activeSegment: PublisherSegment | 'all';
  onChangeSegment: (seg: PublisherSegment | 'all') => void;
  thresholds: ThresholdConfig;
  onChangeThresholds: (t: ThresholdConfig) => void;
  outreachMap: Record<string, OutreachRecord>;
  customEmails?: Record<string, string>;
  onOpenOutreach: (
    pub: PublisherInsight,
    contextSegment?: PublisherSegment
  ) => void;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenAddSheet: () => void;
}

type SortField =
  | 'publisherName'
  | 'latestRevenue'
  | 'prevRevenue'
  | 'momChangePct'
  | 'latestClicks'
  | 'totalRevenue'
  | 'avgPriorRevenue'
  | 'joiningMonthKey'
  | 'mediaType';

type JoinedSortField =
  | 'publisherName'
  | 'networkRegion'
  | 'joinDate'
  | 'joiningMonthKey'
  | 'joiningMonthRevenue'
  | 'totalRevenue'
  | 'totalClicks';

type ConsistentSortField =
  | 'publisherName'
  | 'networkRegion'
  | 'activeMonths'
  | 'consistencyPct'
  | 'currentStreak'
  | 'avgMonthlyUsd'
  | 'latestUsd'
  | 'totalUsd'
  | 'mediaType';

export const ActionQueueView: React.FC<ActionQueueViewProps> = ({
  insights,
  consistentInsights,
  allNetworkInsights,
  fxRates = DEFAULT_FX_RATES,
  joinedPublishersData,
  availableMonths = [],
  activeMonthKeys = [],
  selectedNetwork,
  selectedRegion,
  selectedSheetId,
  selectedMediaType,
  selectedTier,
  searchQuery,
  availableMediaTypes,
  activeSegment,
  onChangeSegment,
  thresholds,
  onChangeThresholds,
  outreachMap,
  customEmails = {},
  onOpenOutreach,
  onInspectPublisher,
  onOpenAddSheet,
}) => {
  const [showThresholds, setShowThresholds] = useState(false);
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [selectedJoinMonth, setSelectedJoinMonth] = useState<string>('all');
  const [selectedJoinRegion, setSelectedJoinRegion] = useState<string>('all');
  const [showAllJoinMonths, setShowAllJoinMonths] = useState(false);
  const [joinedVisibleCount, setJoinedVisibleCount] = useState(200);
  const [joinedSortField, setJoinedSortField] =
    useState<JoinedSortField | null>(null);
  const [joinedSortDir, setJoinedSortDir] = useState<'desc' | 'asc'>('desc');
  const [sortField, setSortField] = useState<SortField>('latestRevenue');
  const [sortDesc, setSortDesc] = useState(true);
  const [userSortedManually, setUserSortedManually] = useState(false);
  const [hideContacted, setHideContacted] = useState(false);
  const [onlyWithEmail, setOnlyWithEmail] = useState(false);

  // Consistent Long-Term Publishers state
  const [consistentMinMonths, setConsistentMinMonths] = useState<number>(6);
  const [consistentMinPct, setConsistentMinPct] = useState<number>(75);
  const [consistentRecency, setConsistentRecency] = useState<
    'recent2' | 'latest' | 'all'
  >('recent2');
  const [consistentMinAvgUsd, setConsistentMinAvgUsd] = useState<number>(0);
  const [consistentMediaType, setConsistentMediaType] =
    useState<string>('all');
  const [consistentSortField, setConsistentSortField] =
    useState<ConsistentSortField>('activeMonths');
  const [consistentSortDir, setConsistentSortDir] = useState<'desc' | 'asc'>(
    'desc'
  );
  const [consistentVisibleCount, setConsistentVisibleCount] =
    useState<number>(100);

  const consistentSource = consistentInsights || insights;

  const maxTrackedMonths = useMemo(() => {
    let maxM = 0;
    for (const p of consistentSource) {
      const m = p.consistency?.trackedMonths || p.history.length;
      if (m > maxM) maxM = m;
    }
    return maxM;
  }, [consistentSource]);

  const effectiveConsistentMinMonths = useMemo(() => {
    if (maxTrackedMonths > 0 && consistentMinMonths > maxTrackedMonths) {
      return Math.max(3, maxTrackedMonths);
    }
    return consistentMinMonths;
  }, [consistentMinMonths, maxTrackedMonths]);

  const consistentBaseFiltered = useMemo(() => {
    return consistentSource.filter((p) => {
      const c = p.consistency;
      if (!c) return false;
      if (c.activeSalesMonths < effectiveConsistentMinMonths) return false;
      if (c.consistencyPct < consistentMinPct) return false;
      if (consistentRecency === 'recent2' && !c.activeRecent2Mo) return false;
      if (consistentRecency === 'latest' && !c.activeLatestMo) return false;
      if (consistentMinAvgUsd > 0) {
        const avgUsd =
          c.avgActiveMonthlyRevenue * getRateToUsd(p.currency, fxRates);
        if (avgUsd < consistentMinAvgUsd) return false;
      }
      if (onlyWithEmail && !(customEmails[p.uid] || p.email)) return false;
      if (hideContacted && outreachMap[p.uid]) return false;
      return true;
    });
  }, [
    consistentSource,
    effectiveConsistentMinMonths,
    consistentMinPct,
    consistentRecency,
    consistentMinAvgUsd,
    onlyWithEmail,
    hideContacted,
    customEmails,
    outreachMap,
    fxRates,
  ]);

  const consistentTypeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { type: string; count: number; twelvePlus: number; totalUsd: number }
    >();
    for (const p of consistentBaseFiltered) {
      const label = (p.mediaType || '').trim() || 'Unspecified';
      const rate = getRateToUsd(p.currency, fxRates);
      const prev = map.get(label) || {
        type: label,
        count: 0,
        twelvePlus: 0,
        totalUsd: 0,
      };
      prev.count += 1;
      if ((p.consistency?.activeSalesMonths ?? 0) >= 12) {
        prev.twelvePlus += 1;
      }
      prev.totalUsd += p.totalRevenue * rate;
      map.set(label, prev);
    }
    const total = consistentBaseFiltered.length;
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        sharePct: total > 0 ? Math.round((item.count / total) * 100) : 0,
      }))
      .sort((a, b) =>
        b.count !== a.count ? b.count - a.count : b.totalUsd - a.totalUsd
      );
  }, [consistentBaseFiltered, fxRates]);

  const consistentFiltered = useMemo(() => {
    const list =
      consistentMediaType === 'all'
        ? consistentBaseFiltered
        : consistentBaseFiltered.filter(
            (p) =>
              ((p.mediaType || '').trim() || 'Unspecified') ===
              consistentMediaType
          );

    const mult = consistentSortDir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => {
      const ca = a.consistency!;
      const cb = b.consistency!;
      const rateA = getRateToUsd(a.currency, fxRates);
      const rateB = getRateToUsd(b.currency, fxRates);

      let diff = 0;
      if (consistentSortField === 'publisherName') {
        return compareNullableString(
          a.publisherName,
          b.publisherName,
          consistentSortDir
        );
      } else if (consistentSortField === 'networkRegion') {
        const cmp = compareNullableString(
          `${a.network} ${a.region}`,
          `${b.network} ${b.region}`,
          consistentSortDir
        );
        if (cmp !== 0) return cmp;
        diff = ca.activeSalesMonths - cb.activeSalesMonths;
      } else if (consistentSortField === 'activeMonths') {
        diff = ca.activeSalesMonths - cb.activeSalesMonths;
        if (diff === 0) diff = ca.consistencyPct - cb.consistencyPct;
        if (diff === 0) diff = a.totalRevenue * rateA - b.totalRevenue * rateB;
      } else if (consistentSortField === 'consistencyPct') {
        diff = ca.consistencyPct - cb.consistencyPct;
        if (diff === 0) diff = ca.activeSalesMonths - cb.activeSalesMonths;
        if (diff === 0) diff = a.totalRevenue * rateA - b.totalRevenue * rateB;
      } else if (consistentSortField === 'currentStreak') {
        diff = ca.currentSalesStreak - cb.currentSalesStreak;
        if (diff === 0) diff = ca.longestSalesStreak - cb.longestSalesStreak;
        if (diff === 0) diff = a.totalRevenue * rateA - b.totalRevenue * rateB;
      } else if (consistentSortField === 'avgMonthlyUsd') {
        diff =
          ca.avgActiveMonthlyRevenue * rateA -
          cb.avgActiveMonthlyRevenue * rateB;
      } else if (consistentSortField === 'latestUsd') {
        diff = a.latestRevenue * rateA - b.latestRevenue * rateB;
      } else if (consistentSortField === 'totalUsd') {
        diff = a.totalRevenue * rateA - b.totalRevenue * rateB;
      } else if (consistentSortField === 'mediaType') {
        const cmp = compareNullableString(
          a.mediaType,
          b.mediaType,
          consistentSortDir
        );
        if (cmp !== 0) return cmp;
        diff = ca.activeSalesMonths - cb.activeSalesMonths;
      }
      if (diff !== 0) return diff * mult;
      return compareNullableString(a.publisherName, b.publisherName, 'asc');
    });
  }, [
    consistentBaseFiltered,
    consistentMediaType,
    fxRates,
    consistentSortField,
    consistentSortDir,
  ]);

  const consistentSummaryStats = useMemo(() => {
    let totalUsd = 0;
    let avgMonthlyUsdSum = 0;
    let twelvePlusCount = 0;
    for (const p of consistentFiltered) {
      const rate = getRateToUsd(p.currency, fxRates);
      totalUsd += p.totalRevenue * rate;
      avgMonthlyUsdSum +=
        (p.consistency?.avgActiveMonthlyRevenue ?? 0) * rate;
      if ((p.consistency?.activeSalesMonths ?? 0) >= 12) {
        twelvePlusCount++;
      }
    }
    return {
      totalUsd,
      avgMonthlyUsdSum,
      twelvePlusCount,
    };
  }, [consistentFiltered, fxRates]);

  const toggleConsistentSort = (field: ConsistentSortField) => {
    setConsistentVisibleCount(100);
    if (consistentSortField === field) {
      setConsistentSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setConsistentSortField(field);
      setConsistentSortDir(
        field === 'publisherName' || field === 'networkRegion' ? 'asc' : 'desc'
      );
    }
  };

  const renderConsistentSortIcon = (field: ConsistentSortField) => {
    if (consistentSortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return consistentSortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const counts = useMemo(() => {
    const dropped = insights.filter((p) => p.segment === 'dropped').length;
    const rising = insights.filter((p) => p.segment === 'rising').length;
    const highClicks = insights.filter(
      (p) =>
        p.segment === 'high_clicks' ||
        p.secondaryFlags.includes('high_clicks')
    ).length;
    const top = insights.filter((p) => p.segment === 'top').length;
    const newPubs = joinedPublishersData
      ? joinedPublishersData.allJoined.length
      : insights.filter(
          (p) => p.segment === 'new' || p.secondaryFlags.includes('new')
        ).length;

    return {
      all: insights.length,
      dropped,
      rising,
      high_clicks: highClicks,
      top,
      consistent: consistentFiltered.length,
      new: newPubs,
    };
  }, [insights, joinedPublishersData, consistentFiltered.length]);

  const effectiveJoinMonth = useMemo(() => {
    if (
      selectedJoinMonth !== 'all' &&
      joinedPublishersData?.byMonth.some((g) => g.monthKey === selectedJoinMonth)
    ) {
      return selectedJoinMonth;
    }
    return 'all';
  }, [selectedJoinMonth, joinedPublishersData]);

  // Target month for "New Stores by Region" box: selected month, or automatically the latest month in data
  const regionBreakdownMonth = useMemo(() => {
    if (!joinedPublishersData || joinedPublishersData.byMonth.length === 0) {
      return null;
    }
    if (effectiveJoinMonth !== 'all') {
      return (
        joinedPublishersData.byMonth.find(
          (g) => g.monthKey === effectiveJoinMonth
        ) || joinedPublishersData.byMonth[0]
      );
    }
    return joinedPublishersData.byMonth[0];
  }, [joinedPublishersData, effectiveJoinMonth]);

  const isRegionShowingLatest = Boolean(
    regionBreakdownMonth &&
      joinedPublishersData?.byMonth[0] &&
      regionBreakdownMonth.monthKey === joinedPublishersData.byMonth[0].monthKey
  );

  const regionBreakdownStats = useMemo(() => {
    if (!regionBreakdownMonth) return [];
    const byRegion = new Map<
      string,
      {
        region: string;
        count: number;
        withEmail: number;
        networks: Map<string, number>;
      }
    >();

    for (const p of regionBreakdownMonth.publishers) {
      if (onlyWithEmail && !(customEmails[p.uid] || p.email)) continue;
      if (hideContacted && outreachMap[p.uid]) continue;
      const reg = (p.region || 'Other').trim();
      const entry = byRegion.get(reg) || {
        region: reg,
        count: 0,
        withEmail: 0,
        networks: new Map<string, number>(),
      };
      entry.count += 1;
      if (customEmails[p.uid] || p.email) {
        entry.withEmail += 1;
      }
      const net = (p.network || 'Other').trim();
      entry.networks.set(net, (entry.networks.get(net) || 0) + 1);
      byRegion.set(reg, entry);
    }

    const total = Array.from(byRegion.values()).reduce(
      (s, r) => s + r.count,
      0
    );

    return Array.from(byRegion.values())
      .map((r) => ({
        region: r.region,
        count: r.count,
        withEmail: r.withEmail,
        sharePct: total > 0 ? (r.count / total) * 100 : 0,
        networkSummary: Array.from(r.networks.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([net, c]) => `${net} (${c})`)
          .join(' · '),
      }))
      .sort((a, b) => b.count - a.count || a.region.localeCompare(b.region));
  }, [
    regionBreakdownMonth,
    onlyWithEmail,
    hideContacted,
    customEmails,
    outreachMap,
  ]);

  const effectiveJoinRegion = useMemo(() => {
    if (
      selectedJoinRegion !== 'all' &&
      regionBreakdownStats.some((r) => r.region === selectedJoinRegion)
    ) {
      return selectedJoinRegion;
    }
    return 'all';
  }, [selectedJoinRegion, regionBreakdownStats]);

  const toggleJoinedSort = (field: JoinedSortField) => {
    setJoinedVisibleCount(200);
    if (joinedSortField !== field) {
      setJoinedSortField(field);
      setJoinedSortDir(
        field === 'publisherName' || field === 'networkRegion' ? 'asc' : 'desc'
      );
    } else if (
      (field === 'publisherName' || field === 'networkRegion') &&
      joinedSortDir === 'asc'
    ) {
      setJoinedSortDir('desc');
    } else if (
      field !== 'publisherName' &&
      field !== 'networkRegion' &&
      joinedSortDir === 'desc'
    ) {
      setJoinedSortDir('asc');
    } else {
      setJoinedSortField(null);
    }
  };

  const renderJoinedSortIcon = (field: JoinedSortField) => {
    if (joinedSortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return joinedSortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const filteredJoined = useMemo(() => {
    if (!joinedPublishersData) return [];
    let list = joinedPublishersData.allJoined;
    if (effectiveJoinMonth !== 'all') {
      list = list.filter((p) => p.joiningMonthKey === effectiveJoinMonth);
    }
    if (effectiveJoinRegion !== 'all') {
      list = list.filter(
        (p) => (p.region || 'Other').trim() === effectiveJoinRegion
      );
    }
    if (onlyWithEmail) {
      list = list.filter((p) => Boolean(customEmails[p.uid] || p.email));
    }
    if (hideContacted) {
      list = list.filter((p) => !outreachMap[p.uid]);
    }
    if (!joinedSortField) {
      return list;
    }

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (joinedSortField === 'publisherName') {
        cmp = compareNullableString(a.publisherName, b.publisherName, joinedSortDir);
      } else if (joinedSortField === 'networkRegion') {
        cmp = compareNullableString(
          `${a.network} ${a.region}`,
          `${b.network} ${b.region}`,
          joinedSortDir
        );
      } else if (joinedSortField === 'joinDate') {
        cmp = compareNullableNumber(
          parseDateToTimestamp(a.joinDate, a.joiningMonthKey),
          parseDateToTimestamp(b.joinDate, b.joiningMonthKey),
          joinedSortDir
        );
      } else if (joinedSortField === 'joiningMonthKey') {
        cmp = compareNullableString(
          a.joiningMonthKey || parseMonthToKey(a.joinDate || a.joiningMonthLabel),
          b.joiningMonthKey || parseMonthToKey(b.joinDate || b.joiningMonthLabel),
          joinedSortDir
        );
        if (cmp === 0) {
          cmp = compareNullableNumber(
            parseDateToTimestamp(a.joinDate, a.joiningMonthKey),
            parseDateToTimestamp(b.joinDate, b.joiningMonthKey),
            joinedSortDir
          );
        }
      } else if (joinedSortField === 'joiningMonthRevenue') {
        cmp = compareNullableNumber(
          a.joiningMonthRevenue,
          b.joiningMonthRevenue,
          joinedSortDir
        );
      } else if (joinedSortField === 'totalRevenue') {
        cmp = compareNullableNumber(a.totalRevenue, b.totalRevenue, joinedSortDir);
      } else if (joinedSortField === 'totalClicks') {
        cmp = compareNullableNumber(a.totalClicks, b.totalClicks, joinedSortDir);
      }
      if (cmp !== 0) return cmp;
      return compareNullableString(a.publisherName, b.publisherName, 'asc');
    });
  }, [
    joinedPublishersData,
    effectiveJoinMonth,
    effectiveJoinRegion,
    onlyWithEmail,
    hideContacted,
    customEmails,
    outreachMap,
    joinedSortField,
    joinedSortDir,
  ]);

  const filtered = useMemo(() => {
    let list = insights;
    if (activeSegment === 'high_clicks') {
      list = list.filter(
        (p) =>
          p.segment === 'high_clicks' ||
          p.secondaryFlags.includes('high_clicks')
      );
    } else if (activeSegment === 'new') {
      list = list.filter(
        (p) => p.segment === 'new' || p.secondaryFlags.includes('new')
      );
    } else if (activeSegment !== 'all') {
      list = list.filter((p) => p.segment === activeSegment);
    }

    if (hideContacted) {
      list = list.filter((p) => !outreachMap[p.uid]);
    }
    if (onlyWithEmail) {
      list = list.filter((p) => Boolean(p.email));
    }

    const effectiveField: SortField =
      !userSortedManually && activeSegment === 'dropped'
        ? 'avgPriorRevenue'
        : !userSortedManually && activeSegment === 'high_clicks'
          ? 'latestClicks'
          : sortField;
    const dir: 'asc' | 'desc' = sortDesc ? 'desc' : 'asc';

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (effectiveField === 'publisherName') {
        cmp = compareNullableString(a.publisherName, b.publisherName, dir);
      } else if (effectiveField === 'mediaType') {
        cmp = compareNullableString(a.mediaType, b.mediaType, dir);
      } else if (effectiveField === 'joiningMonthKey') {
        cmp = compareNullableString(
          a.joiningMonthKey || parseMonthToKey(a.joinDate || a.joiningMonth),
          b.joiningMonthKey || parseMonthToKey(b.joinDate || b.joiningMonth),
          dir
        );
      } else {
        cmp = compareNullableNumber(a[effectiveField], b[effectiveField], dir);
      }
      if (cmp !== 0) return cmp;
      return compareNullableString(a.publisherName, b.publisherName, 'asc');
    });
  }, [
    insights,
    activeSegment,
    hideContacted,
    onlyWithEmail,
    outreachMap,
    sortField,
    sortDesc,
    userSortedManually,
  ]);

  const headerMonths = useMemo(() => {
    const latestSet = new Set<string>();
    const prevSet = new Set<string>();
    for (const p of filtered) {
      if (p.history.length > 0) {
        latestSet.add(p.history[p.history.length - 1].monthLabel);
      }
      if (p.history.length > 1) {
        prevSet.add(p.history[p.history.length - 2].monthLabel);
      }
    }
    const short = (lbl: string) => lbl.replace(/^(\w{3})\w+\s+(\d{4})$/, '$1 $2');
    return {
      latest: latestSet.size === 1 ? short(Array.from(latestSet)[0]) : null,
      prev: prevSet.size === 1 ? short(Array.from(prevSet)[0]) : null,
    };
  }, [filtered]);

  const effectiveMainSortField: SortField =
    !userSortedManually && activeSegment === 'dropped'
      ? 'avgPriorRevenue'
      : !userSortedManually && activeSegment === 'high_clicks'
        ? 'latestClicks'
        : sortField;

  const toggleSort = (field: SortField) => {
    setUserSortedManually(true);
    if (effectiveMainSortField === field) {
      setSortDesc(!sortDesc);
    } else {
      setSortField(field);
      setSortDesc(field !== 'publisherName' && field !== 'mediaType');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (effectiveMainSortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return sortDesc ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const handleExportCsv = () => {
    if (activeSegment === 'consistent') {
      const headers = [
        'Publisher Name',
        'Publisher ID',
        'Network',
        'Region',
        'Sheet',
        'Active Sales Months',
        'Tenure Months',
        'Consistency %',
        'Current Streak',
        'Longest Streak',
        'First Sale Month',
        'Latest Sale Month',
        'Currency',
        'Avg Monthly Sales',
        'Latest Month Sales',
        'Total Sales',
        'Total Orders',
        'Total Clicks',
        'Email',
        'Publisher Type',
      ];
      const rows = consistentFiltered.map((p) => {
        const c = p.consistency!;
        return [
          p.publisherName,
          p.publisherId || '',
          p.network,
          p.region,
          p.sheetName,
          String(c.activeSalesMonths),
          String(c.tenureMonths),
          `${c.consistencyPct}%`,
          String(c.currentSalesStreak),
          String(c.longestSalesStreak),
          c.firstActiveMonthLabel,
          c.lastActiveMonthLabel,
          p.currency,
          c.avgActiveMonthlyRevenue.toFixed(2),
          p.latestRevenue.toFixed(2),
          p.totalRevenue.toFixed(2),
          String(p.totalTransactions),
          String(p.totalClicks),
          customEmails[p.uid] || p.email || '',
          p.mediaType || 'Unspecified',
        ];
      });
      const csvContent = [headers, ...rows]
        .map((r) =>
          r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
        )
        .join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `consistent-long-term-publishers-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    if (activeSegment === 'new' && joinedPublishersData) {
      const headers = [
        'Publisher Name',
        'Publisher ID',
        'Date of Joining',
        'Joining Month',
        'Network',
        'Region',
        'Joining Month Sales',
        'Joining Month Clicks',
        'Total Sales',
        'Total Clicks',
        'Email',
        'Publisher Type',
      ];
      const rows = filteredJoined.map((p) => [
        p.publisherName,
        p.publisherId || '',
        p.joinDate || p.joiningMonthLabel,
        p.joiningMonthLabel,
        p.network,
        p.region,
        p.joiningMonthRevenue.toFixed(2),
        String(Math.round(p.joiningMonthClicks)),
        p.totalRevenue.toFixed(2),
        String(Math.round(p.totalClicks)),
        customEmails[p.uid] || p.email || '',
        p.mediaType || '',
      ]);
      const csvContent = [headers, ...rows]
        .map((r) =>
          r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
        )
        .join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `new-joined-publishers-${effectiveJoinMonth}-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      'Publisher Name',
      'Publisher ID',
      'Joining Month',
      'Network',
      'Region',
      'Country',
      'Segment',
      'Latest Month',
      'Prev Month Sales',
      'Latest Month Sales',
      'All-Time Sales',
      'MoM Change %',
      'Latest Clicks',
      'Latest Orders',
      'CR %',
      'Reason Flagged',
      'Contacted',
      'Email',
      'Publisher Type',
    ];
    const rows = filtered.map((p) => [
      p.publisherName,
      p.publisherId || '',
      p.joiningMonth || p.joinDate || '',
      p.network,
      p.region,
      p.country || '',
      p.segment,
      p.latestMonthLabel,
      p.prevRevenue.toFixed(2),
      p.latestRevenue.toFixed(2),
      p.totalRevenue.toFixed(2),
      p.momChangePct !== null ? `${p.momChangePct}%` : '',
      String(p.latestClicks),
      String(p.latestTransactions),
      `${p.conversionRate}%`,
      p.reasonSummary,
      outreachMap[p.uid] ? `Yes (${outreachMap[p.uid].contactedAt})` : 'No',
      customEmails[p.uid] || p.email || '',
      p.mediaType || '',
    ]);

    const csvContent = [headers, ...rows]
      .map((r) =>
        r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `publishers-${activeSegment}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{
    id: PublisherSegment | 'all';
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'All Partners', count: counts.all },
    { id: 'dropped', label: 'Dropped / Stopped', count: counts.dropped },
    { id: 'rising', label: 'Rising Fast', count: counts.rising },
    {
      id: 'high_clicks',
      label: 'High Clicks · 0 Sales',
      count: counts.high_clicks,
    },
    { id: 'top', label: 'Top Earners', count: counts.top },
    {
      id: 'consistent',
      label: 'Consistent (Steady)',
      count: counts.consistent,
    },
    { id: 'new', label: 'New', count: counts.new },
  ];

  const segmentLabel = (seg: PublisherSegment) => {
    switch (seg) {
      case 'dropped':
        return <span className="text-red-700 font-medium">Dropped / Zero</span>;
      case 'rising':
        return (
          <span className="text-emerald-700 font-medium">Rising · Boost</span>
        );
      case 'high_clicks':
        return (
          <span className="text-amber-700 font-medium">
            High Clicks · Low Sales
          </span>
        );
      case 'top':
        return <span className="text-blue-700 font-medium">Top VIP</span>;
      case 'new':
        return <span className="text-slate-700 font-medium">New</span>;
      default:
        return <span className="text-slate-500">Stable</span>;
    }
  };

  if (insights.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900">
          No publisher-level tabs loaded for the current filters
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
          Ensure your Google Sheet is synced with monthly publisher tabs (e.g.
          March 2026 – October 2026), or adjust your active filters above.
        </p>
        <button
          type="button"
          onClick={onOpenAddSheet}
          className="mt-5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
        >
          Link Google Sheet or Upload Monthly CSVs
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Segmented Tabs + Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {tabs.map((t) => {
            const isActive = activeSegment === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setUserSortedManually(false);
                  onChangeSegment(t.id);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}{' '}
                <span className="font-mono tabular-nums text-slate-400 ml-1">
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none px-1.5">
            <input
              type="checkbox"
              checked={onlyWithEmail}
              onChange={(e) => setOnlyWithEmail(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Has email
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none px-1.5">
            <input
              type="checkbox"
              checked={hideContacted}
              onChange={(e) => setHideContacted(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Hide contacted
          </label>
          <button
            type="button"
            onClick={() => setShowThresholds(!showThresholds)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showThresholds
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Rules
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={
              activeSegment === 'consistent'
                ? consistentFiltered.length === 0
                : activeSegment === 'new' && joinedPublishersData
                  ? filteredJoined.length === 0
                  : filtered.length === 0
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setIsExcelModalOpen(true)}
            disabled={(allNetworkInsights || insights).length === 0}
            title="Choose custom Network/Region tabs, custom months (e.g. 2 months), and publisher segment to download as Excel (.xlsx)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Manager Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Collapsible Threshold Tuner */}
      {showThresholds && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Detection Thresholds
              </h4>
              <p className="text-xs text-slate-500">
                Adjust when publishers get flagged as Dropped, Rising, or High
                Clicks / Low Sales
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeThresholds(DEFAULT_THRESHOLDS)}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Reset defaults
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-600 block">Drop min prior rev</span>
              <input
                type="number"
                value={thresholds.dropMinPriorRevenue}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    dropMinPriorRevenue: Math.max(0, Number(e.target.value)),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 block">Drop % threshold</span>
              <input
                type="number"
                value={thresholds.dropMinPct}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    dropMinPct: Math.max(5, Math.min(99, Number(e.target.value))),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 block">Rising min rev</span>
              <input
                type="number"
                value={thresholds.risingMinRevenue}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    risingMinRevenue: Math.max(0, Number(e.target.value)),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 block">Rising max rev</span>
              <input
                type="number"
                value={thresholds.risingMaxRevenue}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    risingMaxRevenue: Math.max(100, Number(e.target.value)),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 block">High-click min clicks</span>
              <input
                type="number"
                value={thresholds.highClicksMinClicks}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    highClicksMinClicks: Math.max(10, Number(e.target.value)),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-600 block">VIP min monthly rev</span>
              <input
                type="number"
                value={thresholds.vipMinMonthlyRevenue}
                onChange={(e) =>
                  onChangeThresholds({
                    ...thresholds,
                    vipMinMonthlyRevenue: Math.max(100, Number(e.target.value)),
                  })
                }
                className="w-full h-8 px-2.5 border border-slate-200 rounded-md font-mono tabular-nums"
              />
            </label>
          </div>
        </div>
      )}

      {/* High-Density Publishers Table or New Publishers Joined Roster */}
      {activeSegment === 'new' && joinedPublishersData ? (
        <div className="space-y-4">
          {/* Compact Month Filter Box */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  New Publishers Joined by Month (Date of Joining)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Includes every publisher whose Date of Joining falls in each
                  month — even partners with $0 sales yet
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {joinedPublishersData.byMonth.length > 6 && (
                  <select
                    aria-label="Jump to any joining month"
                    value={effectiveJoinMonth}
                    onChange={(e) => {
                      setSelectedJoinMonth(e.target.value);
                      setSelectedJoinRegion('all');
                      setJoinedVisibleCount(200);
                    }}
                    className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer font-medium"
                  >
                    <option value="all">
                      All Months ({formatInt(joinedPublishersData.allJoined.length)})
                    </option>
                    {joinedPublishersData.byMonth.map((grp) => (
                      <option key={grp.monthKey} value={grp.monthKey}>
                        {grp.monthLabel} ({formatInt(grp.count)})
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                  {formatInt(filteredJoined.length)} publisher(s) shown
                </span>
                {(effectiveJoinMonth !== 'all' ||
                  effectiveJoinRegion !== 'all' ||
                  joinedSortField !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedJoinMonth('all');
                      setSelectedJoinRegion('all');
                      setJoinedSortField(null);
                      setJoinedVisibleCount(200);
                    }}
                    className="h-8 px-2.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {joinedPublishersData.byMonth.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedJoinMonth('all');
                    setSelectedJoinRegion('all');
                    setJoinedVisibleCount(200);
                  }}
                  className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                    effectiveJoinMonth === 'all'
                      ? 'bg-blue-700 text-white border-blue-700 font-medium'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All Months ({formatInt(joinedPublishersData.allJoined.length)})
                </button>
                {(showAllJoinMonths
                  ? joinedPublishersData.byMonth
                  : joinedPublishersData.byMonth.slice(0, 6)
                ).map((grp) => (
                  <button
                    key={grp.monthKey}
                    type="button"
                    onClick={() => {
                      setSelectedJoinMonth(grp.monthKey);
                      setSelectedJoinRegion('all');
                      setJoinedVisibleCount(200);
                    }}
                    className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer font-mono tabular-nums ${
                      effectiveJoinMonth === grp.monthKey
                        ? 'bg-blue-700 text-white border-blue-700 font-medium'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {grp.monthLabel} ({formatInt(grp.count)})
                  </button>
                ))}
                {joinedPublishersData.byMonth.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllJoinMonths(!showAllJoinMonths)}
                    className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                  >
                    {showAllJoinMonths
                      ? 'Show Less'
                      : `+${joinedPublishersData.byMonth.length - 6} Older Months`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* NEW BOX: Latest / Active Month New Stores by Region (auto-updates monthly) */}
          {regionBreakdownMonth && regionBreakdownStats.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {regionBreakdownMonth.monthLabel} · New Stores by Region
                    </h3>
                    <span className="text-[11px] font-medium text-blue-700">
                      {isRegionShowingLatest
                        ? 'Latest Month · Auto-updates every month'
                        : 'Selected Month'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click any region card below to view only that region&apos;s
                    new stores for {regionBreakdownMonth.monthLabel}.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono tabular-nums text-slate-700 font-medium">
                    {formatInt(
                      regionBreakdownStats.reduce((s, r) => s + r.count, 0)
                    )}{' '}
                    new stores · {regionBreakdownStats.length} region
                    {regionBreakdownStats.length === 1 ? '' : 's'}
                  </span>
                  {effectiveJoinRegion !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedJoinRegion('all');
                        setJoinedVisibleCount(200);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                    >
                      All Regions
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {regionBreakdownStats.map((reg) => {
                  const active =
                    effectiveJoinRegion === reg.region &&
                    effectiveJoinMonth === regionBreakdownMonth.monthKey;
                  return (
                    <button
                      key={reg.region}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setSelectedJoinRegion('all');
                        } else {
                          setSelectedJoinMonth(regionBreakdownMonth.monthKey);
                          setSelectedJoinRegion(reg.region);
                        }
                        setJoinedVisibleCount(200);
                      }}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                          : 'bg-slate-50 border-slate-200 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          {reg.region}
                        </span>
                        <span className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                          {formatInt(reg.count)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            active ? 'bg-blue-700' : 'bg-blue-600'
                          }`}
                          style={{
                            width: `${Math.max(6, Math.round(reg.sharePct))}%`,
                          }}
                        />
                      </div>
                      <div
                        className="mt-1.5 text-[11px] text-slate-500 truncate"
                        title={reg.networkSummary}
                      >
                        {reg.networkSummary}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {reg.sharePct.toFixed(0)}% · {reg.withEmail} email
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th
                      className="py-2.5 px-4 whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'publisherName'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('publisherName')}
                        title="Sort by publisher name (A → Z / Z → A)"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'publisherName'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Publisher Name
                        {renderJoinedSortIcon('publisherName')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Publisher ID</th>
                    <th
                      className="py-2.5 px-3 whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'networkRegion'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('networkRegion')}
                        title="Sort by network and region"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'networkRegion'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Network &amp; Region
                        {renderJoinedSortIcon('networkRegion')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'joinDate'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('joinDate')}
                        title="Click to cycle: Newest → Oldest → Default"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'joinDate' ? 'text-blue-700' : ''
                        }`}
                      >
                        Date of Joining
                        {renderJoinedSortIcon('joinDate')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'joiningMonthKey'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('joiningMonthKey')}
                        title="Click to cycle: Latest Month → Earliest Month → Default"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'joiningMonthKey'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Joining Month
                        {renderJoinedSortIcon('joiningMonthKey')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'joiningMonthRevenue'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('joiningMonthRevenue')}
                        title="Click to cycle: Highest → Lowest → Default"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'joiningMonthRevenue'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Joining Mo Sales
                        {renderJoinedSortIcon('joiningMonthRevenue')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'totalRevenue'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('totalRevenue')}
                        title="Click to cycle: Highest → Lowest → Default"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'totalRevenue'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Total Sales
                        {renderJoinedSortIcon('totalRevenue')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        joinedSortField === 'totalClicks'
                          ? joinedSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleJoinedSort('totalClicks')}
                        title="Click to cycle: Highest → Lowest → Default"
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                          joinedSortField === 'totalClicks'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Clicks
                        {renderJoinedSortIcon('totalClicks')}
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredJoined.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No newly joined publishers found for the active filters.
                        If you just added sheets, click &ldquo;Re-Sync Sheets
                        Now&rdquo; at the top to import every sheet&apos;s Date
                        of Joining directory.
                      </td>
                    </tr>
                  ) : (
                    filteredJoined.slice(0, joinedVisibleCount).map((pub) => {
                      const contacted = outreachMap[pub.uid];
                      const resolvedEmail = customEmails[pub.uid] || pub.email;
                      return (
                        <tr
                          key={pub.uid}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="py-2.5 px-4 max-w-[230px]">
                            {pub.insight ? (
                              <button
                                type="button"
                                onClick={() => onInspectPublisher(pub.insight!)}
                                title="Open full monthly report for this publisher"
                                className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate text-[13px] block max-w-full text-left cursor-pointer"
                              >
                                {pub.publisherName}
                              </button>
                            ) : (
                              <span className="font-medium text-slate-900 truncate text-[13px] block max-w-full">
                                {pub.publisherName}
                              </span>
                            )}
                            {(pub.mediaType || pub.country || resolvedEmail) && (
                              <div className="text-[11px] text-slate-500 truncate">
                                {[pub.mediaType, pub.country, resolvedEmail]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {pub.publisherId || '—'}
                          </td>

                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                            {pub.network} {pub.region}
                          </td>

                          <td
                            className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap"
                            title={pub.joinDate || pub.joiningMonthLabel}
                          >
                            {formatDisplayDate(pub.joinDate, pub.joiningMonthLabel)}
                          </td>

                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                            {pub.joiningMonthLabel}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                            {formatCurrency(
                              pub.joiningMonthRevenue,
                              pub.currency
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(pub.totalRevenue, pub.currency)}
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatInt(pub.totalClicks)}
                          </td>

                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {(() => {
                              const outreachTarget: PublisherInsight =
                                pub.insight || {
                                  uid: pub.uid,
                                  sheetId: pub.sheetId,
                                  sheetName: pub.sheetName,
                                  network: pub.network,
                                  region: pub.region,
                                  currency: pub.currency,
                                  publisherKey: pub.publisherName
                                    .toLowerCase()
                                    .replace(/\s+/g, ' ')
                                    .trim(),
                                  publisherName: pub.publisherName,
                                  publisherId: pub.publisherId,
                                  email: resolvedEmail,
                                  country: pub.country,
                                  mediaType: pub.mediaType,
                                  joinDate: pub.joinDate,
                                  joiningMonth: pub.joiningMonthLabel,
                                  joiningMonthKey: pub.joiningMonthKey,
                                  segment: 'new',
                                  secondaryFlags: [],
                                  reasonSummary: `Newly joined in ${pub.joiningMonthLabel}`,
                                  recommendedAction:
                                    'Send welcome activation email with starter offer & tracking links',
                                  history: [],
                                  latestMonthKey: pub.joiningMonthKey,
                                  latestMonthLabel: pub.joiningMonthLabel,
                                  latestRevenue: pub.joiningMonthRevenue,
                                  prevRevenue: 0,
                                  peakRevenue: pub.totalRevenue,
                                  peakMonthLabel: pub.joiningMonthLabel,
                                  avgPriorRevenue: 0,
                                  totalRevenue: pub.totalRevenue,
                                  totalCommission: 0,
                                  latestClicks: pub.joiningMonthClicks,
                                  totalClicks: pub.totalClicks,
                                  latestTransactions: 0,
                                  totalTransactions: 0,
                                  conversionRate: 0,
                                  momChangePct: null,
                                  dropFromPeakPct: null,
                                  consecutiveZeroMonths:
                                    pub.totalRevenue > 0 ? 0 : 1,
                                  consecutiveGrowthMonths: 0,
                                };
                              return (
                                <div className="inline-flex items-center gap-2">
                                  {contacted && (
                                    <span
                                      title={`Contacted on ${new Date(
                                        contacted.contactedAt
                                      ).toLocaleDateString()}`}
                                      className="text-emerald-700 inline-flex items-center gap-1 text-[11px]"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Sent
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenOutreach(outreachTarget)
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                    Email
                                  </button>
                                </div>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredJoined.length > joinedVisibleCount && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  Showing {Math.min(joinedVisibleCount, filteredJoined.length)} of{' '}
                  {formatInt(filteredJoined.length)} newly joined publishers
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setJoinedVisibleCount((c) => c + 200)}
                    className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Show next 200
                  </button>
                  <button
                    type="button"
                    onClick={() => setJoinedVisibleCount(filteredJoined.length)}
                    className="px-3 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    Show all ({formatInt(filteredJoined.length)})
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : activeSegment === 'consistent' ? (
        <div className="space-y-4">
          {/* Consistent Long-Term Publishers Filter & Summary Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Consistent Long-Term Publishers (Multi-Year History)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {formatInt(consistentFiltered.length)} partner(s) ·{' '}
                  {formatInt(consistentSummaryStats.twelvePlusCount)} active 12+
                  months · $
                  {consistentSummaryStats.avgMonthlyUsdSum.toLocaleString(
                    'en-US',
                    { maximumFractionDigits: 0 }
                  )}
                  /mo avg · $
                  {consistentSummaryStats.totalUsd.toLocaleString('en-US', {
                    maximumFractionDigits: 0,
                  })}{' '}
                  total USD
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportConsistentPublishersExcel({
                      rows: consistentFiltered,
                      fxRates,
                      customEmails,
                      filterSummary: `Min ${effectiveConsistentMinMonths}+ mo | ${consistentMinPct}%+ active | ${consistentRecency === 'recent2' ? 'Active in Last 2 Mo' : consistentRecency === 'latest' ? 'Active Latest Mo' : 'All History'}${consistentMediaType !== 'all' ? ` | Type: ${consistentMediaType}` : ''}`,
                    })
                  }
                  disabled={consistentFiltered.length === 0}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Consistent (.xlsx)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Min Sales Months</span>
                <select
                  aria-label="Minimum active sales months"
                  value={effectiveConsistentMinMonths}
                  onChange={(e) => {
                    setConsistentMinMonths(Number(e.target.value));
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  {[4, 6, 9, 12, 15, 18, 20]
                    .filter((m) => maxTrackedMonths === 0 || m <= maxTrackedMonths)
                    .map((m) => (
                      <option key={m} value={m}>
                        {m}+ Months{m === 12 ? ' (1+ Yr)' : m === 18 ? ' (1.5+ Yr)' : ''}
                      </option>
                    ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Consistency</span>
                <select
                  aria-label="Minimum consistency percentage"
                  value={consistentMinPct}
                  onChange={(e) => {
                    setConsistentMinPct(Number(e.target.value));
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value={50}>50%+ of tenure</option>
                  <option value={65}>65%+ of tenure</option>
                  <option value={75}>75%+ of tenure</option>
                  <option value={85}>85%+ (Very Steady)</option>
                  <option value={95}>95%+ (Almost Every Mo)</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Recency</span>
                <select
                  aria-label="Recent activity requirement"
                  value={consistentRecency}
                  onChange={(e) => {
                    setConsistentRecency(
                      e.target.value as 'recent2' | 'latest' | 'all'
                    );
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value="recent2">Active in Last 2 Mo</option>
                  <option value="latest">Active Latest Month</option>
                  <option value="all">Include Stopped</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Avg / Mo</span>
                <select
                  aria-label="Minimum average monthly sales USD"
                  value={consistentMinAvgUsd}
                  onChange={(e) => {
                    setConsistentMinAvgUsd(Number(e.target.value));
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value={0}>Any ($0+)</option>
                  <option value={100}>$100+ / mo</option>
                  <option value={500}>$500+ / mo</option>
                  <option value={1000}>$1,000+ / mo</option>
                  <option value={2500}>$2,500+ / mo</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-medium">Publisher Type</span>
                <select
                  aria-label="Filter consistent publishers by publisher type"
                  value={consistentMediaType}
                  onChange={(e) => {
                    setConsistentMediaType(e.target.value);
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value="all">
                    All Types ({formatInt(consistentBaseFiltered.length)})
                  </option>
                  {consistentTypeBreakdown.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.type} ({formatInt(t.count)})
                    </option>
                  ))}
                </select>
              </label>

              {(consistentMinMonths !== 6 ||
                consistentMinPct !== 75 ||
                consistentRecency !== 'recent2' ||
                consistentMinAvgUsd !== 0 ||
                consistentMediaType !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setConsistentMinMonths(6);
                    setConsistentMinPct(75);
                    setConsistentRecency('recent2');
                    setConsistentMinAvgUsd(0);
                    setConsistentMediaType('all');
                    setConsistentVisibleCount(100);
                  }}
                  className="h-8 px-2 text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>

            {consistentTypeBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                <span className="font-medium text-slate-500 mr-1 whitespace-nowrap">
                  Consistent by Type:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConsistentMediaType('all');
                    setConsistentVisibleCount(100);
                  }}
                  className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    consistentMediaType === 'all'
                      ? 'bg-slate-900 text-white border-slate-900 font-medium'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All ({formatInt(consistentBaseFiltered.length)})
                </button>
                {consistentTypeBreakdown.slice(0, 8).map((item) => {
                  const isActive = consistentMediaType === item.type;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => {
                        setConsistentMediaType(isActive ? 'all' : item.type);
                        setConsistentVisibleCount(100);
                      }}
                      title={`${item.type}: ${item.count} partners (${item.sharePct}%), ${item.twelvePlus} active 12+ months, $${Math.round(item.totalUsd).toLocaleString('en-US')} total USD`}
                      className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer font-mono tabular-nums ${
                        isActive
                          ? 'bg-blue-700 text-white border-blue-700 font-medium'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-sans">{item.type}</span>{' '}
                      <span className={isActive ? 'text-blue-100' : 'text-slate-500'}>
                        {item.count} ({item.sharePct}%)
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th
                      className="py-2.5 px-4 whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'publisherName'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('publisherName')}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'publisherName'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Publisher
                        {renderConsistentSortIcon('publisherName')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'networkRegion'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('networkRegion')}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'networkRegion'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Network &amp; Region
                        {renderConsistentSortIcon('networkRegion')}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      History (Up to 24 Mo)
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'activeMonths'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('activeMonths')}
                        className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'activeMonths'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Active Months
                        {renderConsistentSortIcon('activeMonths')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'currentStreak'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('currentStreak')}
                        className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'currentStreak'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Streak
                        {renderConsistentSortIcon('currentStreak')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'avgMonthlyUsd'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('avgMonthlyUsd')}
                        className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'avgMonthlyUsd'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Avg / Month
                        {renderConsistentSortIcon('avgMonthlyUsd')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'latestUsd'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('latestUsd')}
                        className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'latestUsd'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Latest Month
                        {renderConsistentSortIcon('latestUsd')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 text-right whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'totalUsd'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('totalUsd')}
                        className={`inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'totalUsd'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Total Sales
                        {renderConsistentSortIcon('totalUsd')}
                      </button>
                    </th>
                    <th
                      className="py-2.5 px-3 whitespace-nowrap"
                      aria-sort={
                        consistentSortField === 'mediaType'
                          ? consistentSortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => toggleConsistentSort('mediaType')}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                          consistentSortField === 'mediaType'
                            ? 'text-blue-700'
                            : ''
                        }`}
                      >
                        Publisher Type
                        {renderConsistentSortIcon('mediaType')}
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {consistentFiltered.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        className="py-10 px-6 text-center text-sm text-slate-500"
                      >
                        No publishers match the current consistency rules. Try
                        lowering <strong>Min Sales Months</strong> or{' '}
                        <strong>Consistency %</strong> above.
                      </td>
                    </tr>
                  ) : (
                    consistentFiltered
                      .slice(0, consistentVisibleCount)
                      .map((pub) => {
                        const c = pub.consistency!;
                        const recentBars = pub.history.slice(-24);
                        const maxRev = Math.max(
                          1,
                          ...recentBars.map((h) => h.revenue)
                        );
                        const rate = getRateToUsd(pub.currency, fxRates);
                        const avgUsd = c.avgActiveMonthlyRevenue * rate;
                        const totalUsd = pub.totalRevenue * rate;
                        const latestUsd = pub.latestRevenue * rate;
                        const contacted = outreachMap[pub.uid];
                        const resolvedEmail =
                          customEmails[pub.uid] || pub.email;

                        return (
                          <tr
                            key={pub.uid}
                            className="hover:bg-slate-50 transition-colors"
                          >
                            <td className="py-2.5 px-4 max-w-[230px]">
                              <button
                                type="button"
                                onClick={() => onInspectPublisher(pub)}
                                title="Open full multi-year monthly report"
                                className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate text-[13px] block max-w-full text-left cursor-pointer"
                              >
                                {pub.publisherName}
                              </button>
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                {[
                                  pub.publisherId
                                    ? `ID ${pub.publisherId}`
                                    : '',
                                  pub.mediaType || '',
                                  resolvedEmail || '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || pub.sheetName}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="text-slate-800 font-medium">
                                {pub.network} {pub.region}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                                {pub.sheetName}
                              </div>
                            </td>

                            <td className="py-2.5 px-3">
                              <div
                                className="flex items-end gap-[2px] h-6 w-32"
                                title={recentBars
                                  .map(
                                    (h) =>
                                      `${h.monthLabel}: ${formatCurrency(
                                        h.revenue,
                                        pub.currency
                                      )}`
                                  )
                                  .join(' | ')}
                              >
                                {recentBars.map((h) => {
                                  const pct =
                                    maxRev > 0
                                      ? Math.round((h.revenue / maxRev) * 100)
                                      : 0;
                                  return (
                                    <div
                                      key={h.monthKey}
                                      className={`flex-1 rounded-t-xs ${
                                        h.revenue > 0
                                          ? 'bg-emerald-600'
                                          : 'bg-slate-200'
                                      }`}
                                      style={{
                                        height: `${h.revenue > 0 ? Math.max(18, pct) : 12}%`,
                                      }}
                                    />
                                  );
                                })}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5 whitespace-nowrap">
                                Since {c.firstActiveMonthLabel}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {c.activeSalesMonths} / {c.tenureMonths} mo
                              </div>
                              <div
                                className={`text-[11px] font-medium ${
                                  c.consistencyPct >= 85
                                    ? 'text-emerald-700'
                                    : 'text-blue-700'
                                }`}
                              >
                                {c.consistencyPct}% consistent
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {c.currentSalesStreak} mo now
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {c.longestSalesStreak} mo max
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {formatCurrency(
                                  c.avgActiveMonthlyRevenue,
                                  pub.currency
                                )}
                              </div>
                              {pub.currency !== '$' && (
                                <div className="text-[11px] text-slate-500">
                                  $
                                  {avgUsd.toLocaleString('en-US', {
                                    minimumFractionDigits: 0,
                                    maximumFractionDigits: 0,
                                  })}{' '}
                                  USD
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div
                                className={`font-semibold ${
                                  pub.latestRevenue > 0
                                    ? 'text-slate-900'
                                    : 'text-slate-400'
                                }`}
                              >
                                {formatCurrency(
                                  pub.latestRevenue,
                                  pub.currency
                                )}
                              </div>
                              <div className="text-[11px] font-sans text-slate-400">
                                {pub.currency !== '$' && pub.latestRevenue > 0
                                  ? `$${latestUsd.toLocaleString('en-US', {
                                      maximumFractionDigits: 0,
                                    })} · `
                                  : ''}
                                {pub.latestMonthLabel.replace(
                                  /^(\w{3})\w+\s+(\d{4})$/,
                                  '$1 $2'
                                )}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {formatCurrency(pub.totalRevenue, pub.currency)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {pub.currency !== '$'
                                  ? `$${totalUsd.toLocaleString('en-US', {
                                      maximumFractionDigits: 0,
                                    })} · `
                                  : ''}
                                {formatInt(pub.totalTransactions)} ord
                              </div>
                            </td>

                            <td
                              className="py-2.5 px-3 max-w-[170px] truncate"
                              title={pub.mediaType || 'Unspecified'}
                            >
                              {pub.mediaType ? (
                                <span className="text-slate-700 font-medium">
                                  {pub.mediaType}
                                </span>
                              ) : (
                                <span className="text-slate-400">Unspecified</span>
                              )}
                            </td>

                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {contacted && (
                                  <span
                                    title={`Contacted on ${new Date(
                                      contacted.contactedAt
                                    ).toLocaleDateString()}`}
                                    className="text-emerald-700 inline-flex items-center gap-1 text-[11px]"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Sent
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenOutreach(pub, 'consistent')
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                  Analyze / Email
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
            {consistentFiltered.length > consistentVisibleCount && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  Showing{' '}
                  {Math.min(consistentVisibleCount, consistentFiltered.length)}{' '}
                  of {formatInt(consistentFiltered.length)} consistent
                  publishers
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConsistentVisibleCount((c) => c + 100)}
                    className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Show next 100
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConsistentVisibleCount(consistentFiltered.length)
                    }
                    className="px-3 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    Show all ({formatInt(consistentFiltered.length)})
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th
                    className="py-2.5 px-4 whitespace-nowrap"
                    aria-sort={
                      effectiveMainSortField === 'publisherName'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('publisherName')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        effectiveMainSortField === 'publisherName'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Publisher Name
                      {renderSortIcon('publisherName')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Publisher ID</th>
                  <th className="py-2.5 px-3">Network &amp; Region</th>
                  <th className="py-2.5 px-3">Trend</th>
                  <th
                    className="py-2.5 px-3"
                    aria-sort={
                      effectiveMainSortField === 'joiningMonthKey'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('joiningMonthKey')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        effectiveMainSortField === 'joiningMonthKey'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Joining Month
                      {renderSortIcon('joiningMonthKey')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      effectiveMainSortField === 'prevRevenue'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('prevRevenue')}
                      className={`inline-flex flex-col items-end hover:text-slate-900 cursor-pointer ${
                        effectiveMainSortField === 'prevRevenue'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        Prev Month
                        {renderSortIcon('prevRevenue')}
                      </span>
                      {headerMonths.prev && (
                        <span className="text-[10px] font-normal text-slate-400">
                          {headerMonths.prev}
                        </span>
                      )}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      effectiveMainSortField === 'latestRevenue'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('latestRevenue')}
                      className={`inline-flex flex-col items-end hover:text-slate-900 cursor-pointer ${
                        effectiveMainSortField === 'latestRevenue'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        Latest Sales
                        {renderSortIcon('latestRevenue')}
                      </span>
                      {headerMonths.latest && (
                        <span className="text-[10px] font-normal text-slate-400">
                          {headerMonths.latest}
                        </span>
                      )}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      effectiveMainSortField === 'totalRevenue'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('totalRevenue')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                        effectiveMainSortField === 'totalRevenue'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Total Sales
                      {renderSortIcon('totalRevenue')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      effectiveMainSortField === 'momChangePct'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('momChangePct')}
                      title="Percentage up (+) or down (-) compared to last month"
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                        effectiveMainSortField === 'momChangePct'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      vs Last Mo
                      {renderSortIcon('momChangePct')}
                    </button>
                  </th>
                  <th
                    className="py-2.5 px-3 text-right"
                    aria-sort={
                      effectiveMainSortField === 'latestClicks'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('latestClicks')}
                      title="Clicks sent, orders made, and buy rate (%)"
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                        effectiveMainSortField === 'latestClicks'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Clicks / Orders
                      {renderSortIcon('latestClicks')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Why Flagged</th>
                  <th
                    className="py-2.5 px-3 whitespace-nowrap"
                    aria-sort={
                      effectiveMainSortField === 'mediaType'
                        ? sortDesc
                          ? 'descending'
                          : 'ascending'
                        : 'none'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('mediaType')}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ${
                        effectiveMainSortField === 'mediaType'
                          ? 'text-blue-700'
                          : ''
                      }`}
                    >
                      Partner Type
                      {renderSortIcon('mediaType')}
                    </button>
                  </th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={13}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      No publishers match this filter right now. Try switching
                      tabs or adjusting detection rules.
                    </td>
                  </tr>
                ) : (
                  filtered.slice(0, 200).map((pub) => {
                    const maxH = Math.max(
                      1,
                      ...pub.history.map((h) => h.revenue)
                    );
                    const recentHistory = pub.history.slice(-6);
                    const contacted = outreachMap[pub.uid];

                    return (
                      <tr
                        key={pub.uid}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="py-2.5 px-4 max-w-[220px]">
                          <button
                            type="button"
                            onClick={() => onInspectPublisher(pub)}
                            title="Open full monthly report for this publisher"
                            className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate text-[13px] block max-w-full text-left cursor-pointer"
                          >
                            {pub.publisherName}
                          </button>
                          {(pub.mediaType || pub.country || pub.email) && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {[pub.mediaType, pub.country, pub.email]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {pub.publisherId || '—'}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-medium">
                          {pub.network} {pub.region}
                        </td>

                        <td className="py-2.5 px-3">
                          <div
                            className="flex items-end gap-0.5 h-6 w-20"
                            title={recentHistory
                              .map(
                                (h) =>
                                  `${h.monthLabel}: ${formatCurrency(
                                    h.revenue,
                                    pub.currency
                                  )}`
                              )
                              .join(' | ')}
                          >
                            {recentHistory.map((h) => {
                              const pct =
                                maxH > 0 ? Math.round((h.revenue / maxH) * 100) : 0;
                              return (
                                <div
                                  key={h.monthKey}
                                  className={`flex-1 rounded-t-xs ${
                                    h.revenue === 0
                                      ? 'bg-slate-200'
                                      : pub.segment === 'dropped'
                                        ? 'bg-red-500'
                                        : pub.segment === 'rising'
                                          ? 'bg-emerald-500'
                                          : 'bg-blue-600'
                                  }`}
                                  style={{ height: `${Math.max(10, pct)}%` }}
                                />
                              );
                            })}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-mono text-[11px]">
                          {pub.joiningMonth || pub.joinDate || '—'}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatCurrency(pub.prevRevenue, pub.currency)}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrency(pub.latestRevenue, pub.currency)}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatCurrency(pub.totalRevenue, pub.currency)}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {pub.momChangePct === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span
                              className={
                                pub.momChangePct >= 0
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-red-600 font-medium'
                              }
                            >
                              {pub.momChangePct >= 0 ? '+' : ''}
                              {pub.momChangePct.toFixed(1)}%
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-800">
                            {formatInt(pub.latestClicks)} clk
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatInt(pub.latestTransactions)} ord ·{' '}
                            {pub.conversionRate.toFixed(1)}%
                          </div>
                        </td>

                        <td className="py-2.5 px-3 max-w-[250px]">
                          <div>{segmentLabel(pub.segment)}</div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {pub.reasonSummary}
                          </div>
                        </td>

                        <td
                          className="py-2.5 px-3 max-w-[160px] truncate"
                          title={pub.mediaType || 'Unspecified'}
                        >
                          {pub.mediaType ? (
                            <span className="text-slate-700 font-medium">
                              {pub.mediaType}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {contacted && (
                              <span
                                title={`Contacted on ${new Date(
                                  contacted.contactedAt
                                ).toLocaleDateString()}`}
                                className="text-emerald-700 inline-flex items-center gap-1 text-[11px]"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Sent
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenOutreach(pub)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Analyze / Email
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
          {filtered.length > 200 && (
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
              Showing top 200 of {filtered.length} publishers. Narrow with
              search, network, or region filters, or Export CSV for the full
              list.
            </div>
          )}
        </div>
      )}

      <ExcelExportModal
        isOpen={isExcelModalOpen}
        onClose={() => setIsExcelModalOpen(false)}
        allPublishers={
          activeSegment === 'consistent'
            ? consistentSource
            : allNetworkInsights || insights
        }
        availableMonths={availableMonths}
        activeMonthKeys={activeMonthKeys}
        activeNetwork={selectedNetwork}
        activeRegion={selectedRegion}
        activeSheetId={selectedSheetId}
        activeMediaType={selectedMediaType}
        activeTier={selectedTier}
        activeSearchQuery={searchQuery}
        availableMediaTypes={availableMediaTypes}
        defaultOnlyWithEmail={onlyWithEmail}
        defaultHideContacted={hideContacted}
        outreachMap={outreachMap}
        customEmails={customEmails}
        defaultSegment={
          activeSegment === 'high_clicks' ||
          activeSegment === 'top' ||
          activeSegment === 'rising' ||
          activeSegment === 'consistent' ||
          activeSegment === 'all'
            ? (activeSegment as ExcelSegmentOption)
            : activeSegment === 'new'
              ? 'all'
              : 'dropped'
        }
      />
    </div>
  );
};
