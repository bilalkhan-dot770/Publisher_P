import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Download,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  BonusCohortScope,
  BonusEmailContext,
  BonusPayoutStatus,
  BonusProgramConfig,
  BonusTierConfig,
  BonusWindowType,
  LinkedSheet,
  OutreachRecord,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import { exportBonusProgramExcel } from '../utils/bonusExcelExport';
import {
  addMonthsKey,
  BonusCandidateRow,
  BonusEvaluationSummary,
  DEFAULT_BONUS_PROGRAM,
  formatShortMonthKey,
} from '../utils/bonusProgram';
import {
  compareNullableNumber,
  compareNullableString,
  parseDateToTimestamp,
} from '../utils/dateFormat';

interface BonusProgramViewProps {
  sheets: LinkedSheet[];
  summary: BonusEvaluationSummary;
  config: BonusProgramConfig;
  onChangeConfig: (next: BonusProgramConfig) => void;
  onUpdatePayoutStatus: (payoutKey: string, status: BonusPayoutStatus) => void;
  outreachMap: Record<string, OutreachRecord>;
  customEmails: Record<string, string>;
  onOpenOutreach: (pub: PublisherInsight, bonusCtx: BonusEmailContext) => void;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onSyncAll: () => void;
  isSyncingAll: boolean;
  onOpenAddSheet: () => void;
}

type StatusTab = 'eligible' | 'pending' | 'in_progress' | 'all';
type BonusSortKey = 'default' | 'joined' | 'sales30d' | 'sales60d' | 'progress';
type BonusSortDir = 'asc' | 'desc';

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const BonusProgramView: React.FC<BonusProgramViewProps> = ({
  sheets,
  summary,
  config,
  onChangeConfig,
  onUpdatePayoutStatus,
  outreachMap,
  customEmails,
  onOpenOutreach,
  onInspectPublisher,
  onSyncAll,
  isSyncingAll,
  onOpenAddSheet,
}) => {
  const [showRulesEditor, setShowRulesEditor] = useState(true);
  const [statusTab, setStatusTab] = useState<StatusTab>('eligible');
  const [tierFilter, setTierFilter] = useState<
    'all' | 'tier_1' | 'tier_2' | 'tier_3'
  >('all');
  const [networkFilter, setNetworkFilter] = useState<string>('all');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [sheetFilter, setSheetFilter] = useState<string>('all');
  const [cohortFilter, setCohortFilter] = useState<string>('all');
  const [onlyWithSales, setOnlyWithSales] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<BonusSortKey>('default');
  const [sortDir, setSortDir] = useState<BonusSortDir>('desc');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [rowLimit, setRowLimit] = useState<number>(50);

  const cohortScope = config.cohortScope || 'latest_2_months';

  const googleSheetsCount = useMemo(
    () => sheets.filter((s) => s.sourceType === 'google_sheet').length,
    [sheets]
  );

  const latest2RangeLabel = useMemo(() => {
    if (!summary.latestDataMonthKey) return 'Latest 2 Mo';
    const prevKey = addMonthsKey(summary.latestDataMonthKey, -1);
    return `${formatShortMonthKey(prevKey)} – ${formatShortMonthKey(summary.latestDataMonthKey)}`;
  }, [summary.latestDataMonthKey]);

  const latest1Label = useMemo(() => {
    if (!summary.latestDataMonthKey) return 'Latest Month';
    return formatShortMonthKey(summary.latestDataMonthKey);
  }, [summary.latestDataMonthKey]);

  const activeCohortLabel = useMemo(() => {
    if (cohortScope === 'latest_2_months') {
      return `Latest 2 Months (${latest2RangeLabel})`;
    }
    if (cohortScope === 'latest_1_month') {
      return `Latest Month (${latest1Label})`;
    }
    return config.earliestJoinMonthKey
      ? `Joined ${formatShortMonthKey(config.earliestJoinMonthKey)} onwards`
      : 'All Joined Months';
  }, [cohortScope, latest2RangeLabel, latest1Label, config.earliestJoinMonthKey]);

  // Dynamic cascading dropdown options derived from current cohort & parent selections
  const filterOptions = useMemo(() => {
    const netCounts = new Map<string, number>();
    for (const c of summary.candidates) {
      netCounts.set(c.network, (netCounts.get(c.network) || 0) + 1);
    }

    const networkCandidates =
      networkFilter === 'all' || netCounts.has(networkFilter)
        ? networkFilter === 'all'
          ? summary.candidates
          : summary.candidates.filter((c) => c.network === networkFilter)
        : summary.candidates;

    const regCounts = new Map<string, number>();
    for (const c of networkCandidates) {
      regCounts.set(c.region, (regCounts.get(c.region) || 0) + 1);
    }

    const regionCandidates =
      regionFilter === 'all' || regCounts.has(regionFilter)
        ? regionFilter === 'all'
          ? networkCandidates
          : networkCandidates.filter((c) => c.region === regionFilter)
        : networkCandidates;

    const sheetCounts = new Map<
      string,
      { id: string; name: string; network: string; region: string; count: number }
    >();
    for (const c of regionCandidates) {
      const sh = sheetCounts.get(c.sheetId) || {
        id: c.sheetId,
        name: c.sheetName,
        network: c.network,
        region: c.region,
        count: 0,
      };
      sh.count += 1;
      sheetCounts.set(c.sheetId, sh);
    }

    const sheetCandidates =
      sheetFilter === 'all' || sheetCounts.has(sheetFilter)
        ? sheetFilter === 'all'
          ? regionCandidates
          : regionCandidates.filter((c) => c.sheetId === sheetFilter)
        : regionCandidates;

    const monthCounts = new Map<
      string,
      { monthKey: string; monthLabel: string; count: number }
    >();
    for (const c of sheetCandidates) {
      const mo = monthCounts.get(c.joiningMonthKey) || {
        monthKey: c.joiningMonthKey,
        monthLabel: c.joiningMonthLabel,
        count: 0,
      };
      mo.count += 1;
      monthCounts.set(c.joiningMonthKey, mo);
    }

    return {
      networks: Array.from(netCounts.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, count })),
      regions: Array.from(regCounts.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, count })),
      sheets: Array.from(sheetCounts.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
      months: Array.from(monthCounts.values()).sort((a, b) =>
        b.monthKey.localeCompare(a.monthKey)
      ),
    };
  }, [summary.candidates, networkFilter, regionFilter, sheetFilter]);

  // Auto-fallback invalid dropdown selections when cohort or parent filter changes
  const effectiveNetworkFilter = useMemo(
    () =>
      networkFilter === 'all' ||
      filterOptions.networks.some((n) => n.value === networkFilter)
        ? networkFilter
        : 'all',
    [networkFilter, filterOptions.networks]
  );

  const effectiveRegionFilter = useMemo(
    () =>
      regionFilter === 'all' ||
      filterOptions.regions.some((r) => r.value === regionFilter)
        ? regionFilter
        : 'all',
    [regionFilter, filterOptions.regions]
  );

  const effectiveSheetFilter = useMemo(
    () =>
      sheetFilter === 'all' ||
      filterOptions.sheets.some((s) => s.id === sheetFilter)
        ? sheetFilter
        : 'all',
    [sheetFilter, filterOptions.sheets]
  );

  const effectiveCohortFilter = useMemo(
    () =>
      cohortFilter === 'all' ||
      filterOptions.months.some((m) => m.monthKey === cohortFilter)
        ? cohortFilter
        : 'all',
    [cohortFilter, filterOptions.months]
  );

  // Dimension + search filter (excluding statusTab and tierFilter first so tier & tab counts stay accurate)
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.candidates.filter((c) => {
      if (
        effectiveNetworkFilter !== 'all' &&
        c.network !== effectiveNetworkFilter
      ) {
        return false;
      }
      if (
        effectiveRegionFilter !== 'all' &&
        c.region !== effectiveRegionFilter
      ) {
        return false;
      }
      if (effectiveSheetFilter !== 'all' && c.sheetId !== effectiveSheetFilter) {
        return false;
      }
      if (
        effectiveCohortFilter !== 'all' &&
        c.joiningMonthKey !== effectiveCohortFilter
      ) {
        return false;
      }
      if (onlyWithSales && c.sales30dUsd <= 0 && c.sales60dUsd <= 0) {
        return false;
      }
      if (!q) return true;
      const savedEmail = (customEmails[c.uid] || c.email || '').toLowerCase();
      return (
        c.publisherName.toLowerCase().includes(q) ||
        (c.publisherId && c.publisherId.toLowerCase().includes(q)) ||
        (savedEmail && savedEmail.includes(q)) ||
        c.network.toLowerCase().includes(q) ||
        c.region.toLowerCase().includes(q) ||
        c.sheetName.toLowerCase().includes(q) ||
        c.joiningMonthLabel.toLowerCase().includes(q) ||
        c.joinDateDisplay.toLowerCase().includes(q) ||
        (c.highestQualifiedTier &&
          c.highestQualifiedTier.name.toLowerCase().includes(q)) ||
        (c.earnedRewardLabel &&
          c.earnedRewardLabel.toLowerCase().includes(q))
      );
    });
  }, [
    summary.candidates,
    effectiveNetworkFilter,
    effectiveRegionFilter,
    effectiveSheetFilter,
    effectiveCohortFilter,
    onlyWithSales,
    searchQuery,
    customEmails,
  ]);

  // Tier counts matching the current dimension & search filters
  const tierOptionCounts = useMemo(() => {
    const counts: Record<'tier_1' | 'tier_2' | 'tier_3', number> = {
      tier_1: 0,
      tier_2: 0,
      tier_3: 0,
    };
    for (const c of baseFiltered) {
      if (c.status !== 'eligible') continue;
      if (config.awardMode === 'cumulative') {
        for (const t of c.qualifiedTiers) counts[t.id]++;
      } else if (c.highestQualifiedTier) {
        counts[c.highestQualifiedTier.id]++;
      }
    }
    return counts;
  }, [baseFiltered, config.awardMode]);

  const dimensionFiltered = useMemo(() => {
    if (tierFilter === 'all') return baseFiltered;
    return baseFiltered.filter((c) => {
      if (c.status !== 'eligible') return false;
      return config.awardMode === 'cumulative'
        ? c.qualifiedTiers.some((t) => t.id === tierFilter)
        : c.highestQualifiedTier?.id === tierFilter;
    });
  }, [baseFiltered, tierFilter, config.awardMode]);

  const tabCounts = useMemo(() => {
    let eligible = 0;
    let pending = 0;
    let inProgress = 0;
    for (const c of dimensionFiltered) {
      if (c.status === 'eligible') {
        eligible++;
        if (c.payoutStatus === 'pending') pending++;
      } else if (c.status === 'close_to_target' || c.status === 'in_progress') {
        inProgress++;
      }
    }
    return {
      eligible,
      pending,
      inProgress,
      all: dimensionFiltered.length,
    };
  }, [dimensionFiltered]);

  const shownRows = useMemo(() => {
    const filtered = dimensionFiltered.filter((c) => {
      if (statusTab === 'eligible') return c.status === 'eligible';
      if (statusTab === 'pending') {
        return c.status === 'eligible' && c.payoutStatus === 'pending';
      }
      if (statusTab === 'in_progress') {
        return c.status === 'close_to_target' || c.status === 'in_progress';
      }
      return true;
    });

    if (sortBy === 'default') return filtered;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'sales30d') {
        const c1 = compareNullableNumber(a.sales30dUsd, b.sales30dUsd, sortDir);
        if (c1 !== 0) return c1;
        const c2 = compareNullableNumber(a.sales60dUsd, b.sales60dUsd, sortDir);
        if (c2 !== 0) return c2;
        return compareNullableString(a.publisherName, b.publisherName, 'asc');
      }
      if (sortBy === 'sales60d') {
        const c1 = compareNullableNumber(a.sales60dUsd, b.sales60dUsd, sortDir);
        if (c1 !== 0) return c1;
        const c2 = compareNullableNumber(a.sales30dUsd, b.sales30dUsd, sortDir);
        if (c2 !== 0) return c2;
        return compareNullableString(a.publisherName, b.publisherName, 'asc');
      }
      if (sortBy === 'progress') {
        const c1 = compareNullableNumber(
          a.progressToNextPct,
          b.progressToNextPct,
          sortDir
        );
        if (c1 !== 0) return c1;
        const c2 = compareNullableNumber(a.sales60dUsd, b.sales60dUsd, sortDir);
        if (c2 !== 0) return c2;
        return compareNullableString(a.publisherName, b.publisherName, 'asc');
      }
      if (sortBy === 'joined') {
        const dCmp = compareNullableNumber(
          parseDateToTimestamp(a.joinDateIso || a.joinDateDisplay, a.joiningMonthKey),
          parseDateToTimestamp(b.joinDateIso || b.joinDateDisplay, b.joiningMonthKey),
          sortDir
        );
        if (dCmp !== 0) return dCmp;
        const sCmp = compareNullableNumber(a.sales60dUsd, b.sales60dUsd, 'desc');
        if (sCmp !== 0) return sCmp;
        return compareNullableString(a.publisherName, b.publisherName, 'asc');
      }
      return 0;
    });
  }, [dimensionFiltered, statusTab, sortBy, sortDir]);

  const toggleColumnSort = (col: Exclude<BonusSortKey, 'default'>) => {
    setRowLimit(50);
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (col: Exclude<BonusSortKey, 'default'>) => {
    if (sortBy !== col) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const updateTier = (idx: 0 | 1 | 2, patch: Partial<BonusTierConfig>) => {
    const nextTiers = [...config.tiers] as [
      BonusTierConfig,
      BonusTierConfig,
      BonusTierConfig,
    ];
    nextTiers[idx] = { ...nextTiers[idx], ...patch };
    onChangeConfig({ ...config, tiers: nextTiers });
  };

  const hasActiveFilters =
    tierFilter !== 'all' ||
    effectiveNetworkFilter !== 'all' ||
    effectiveRegionFilter !== 'all' ||
    effectiveSheetFilter !== 'all' ||
    effectiveCohortFilter !== 'all' ||
    onlyWithSales ||
    sortBy !== 'default' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setTierFilter('all');
    setNetworkFilter('all');
    setRegionFilter('all');
    setSheetFilter('all');
    setCohortFilter('all');
    setOnlyWithSales(false);
    setSortBy('default');
    setSortDir('desc');
    setSearchQuery('');
    setRowLimit(50);
  };

  const handleExport = () => {
    const parts: string[] = [];
    parts.push(`Cohort: ${activeCohortLabel}`);
    parts.push(`View: ${statusTab}`);
    if (tierFilter !== 'all') parts.push(`Tier: ${tierFilter}`);
    if (effectiveNetworkFilter !== 'all') {
      parts.push(`Network: ${effectiveNetworkFilter}`);
    }
    if (effectiveRegionFilter !== 'all') {
      parts.push(`Region: ${effectiveRegionFilter}`);
    }
    if (effectiveSheetFilter !== 'all') {
      const sh = sheets.find((s) => s.id === effectiveSheetFilter);
      parts.push(`Sheet: ${sh?.name || effectiveSheetFilter}`);
    }
    if (effectiveCohortFilter !== 'all') {
      parts.push(`Join Month: ${effectiveCohortFilter}`);
    }
    if (onlyWithSales) parts.push('Sales > $0 only');
    if (sortBy !== 'default') parts.push(`Sort: ${sortBy} (${sortDir})`);
    if (searchQuery.trim()) parts.push(`Search: "${searchQuery.trim()}"`);

    exportBonusProgramExcel({
      rows: shownRows,
      summary,
      config,
      filterSummary: parts.join(' | '),
    });
  };

  const renderStatusText = (row: BonusCandidateRow) => {
    if (row.status === 'eligible' && row.highestQualifiedTier) {
      return (
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-emerald-700">
            Eligible · {row.highestQualifiedTier.name}
          </div>
          <div className="text-xs font-medium text-slate-900">
            Reward: {row.earnedRewardLabel || 'Configured reward'}
          </div>
          <div className="text-[11px] text-slate-500">
            {row.achievedWindowLabel}
          </div>
        </div>
      );
    }

    if (row.status === 'close_to_target' && row.nextTier) {
      return (
        <div className="space-y-1 min-w-[180px]">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-amber-700">
              Close · {row.progressToNextPct}% of {row.nextTier.name}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-500 rounded-full"
              style={{ width: `${row.progressToNextPct}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {formatUsd(row.remainingUsdToNext)} left for {row.nextTier.bonusReward}
          </div>
        </div>
      );
    }

    if (row.status === 'in_progress' && row.nextTier) {
      return (
        <div className="space-y-1 min-w-[180px]">
          <div className="text-xs font-medium text-blue-700">
            In Progress · {row.progressToNextPct}% of {row.nextTier.name}
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 rounded-full"
              style={{ width: `${row.progressToNextPct}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {formatUsd(row.remainingUsdToNext)} left (
            {row.nextTier.windowType === '30d' ? '30d' : '2-mo'} target)
          </div>
        </div>
      );
    }

    if (row.status === 'missed') {
      return (
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-slate-600">
            Window Ended
          </div>
          {row.nextTier && (
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              Reached {row.progressToNextPct}% of{' '}
              {formatUsd(row.nextTier.targetSalesUsd)}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="text-xs text-slate-400">
        No sales yet ({row.window60dOpen ? 'window open' : 'window ended'})
      </div>
    );
  };

  if (sheets.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          New Publisher Bonus Program
        </h2>
        <p className="text-sm text-slate-600 max-w-xl mx-auto">
          Connect your Google Sheets or upload CSVs to automatically track new
          publishers who joined in the latest 2 months and generated target
          sales across your 3 bonus tiers.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={onOpenAddSheet}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Link Google Sheet
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Top Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            New Partner Bonus Program
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Checking partners who joined in:{' '}
            <strong className="text-slate-800">{activeCohortLabel}</strong> ·
            Partners who reach your sales goal qualify automatically when your sheets update.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRulesEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
          >
            {showRulesEditor ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            {showRulesEditor ? 'Hide 3 Bonus Tiers' : 'Configure 3 Bonus Tiers'}
          </button>
          {googleSheetsCount > 0 && (
            <button
              type="button"
              onClick={onSyncAll}
              disabled={isSyncingAll}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`}
              />
              {isSyncingAll ? 'Syncing...' : 'Sync All Sheets'}
            </button>
          )}
          <button
            type="button"
            onClick={handleExport}
            disabled={shownRows.length === 0}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export (.xlsx)
          </button>
        </div>
      </div>

      {/* 3-Bonus Tier Configuration Panel */}
      {showRulesEditor && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                3 Bonus Tiers Configuration
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Set target sales (converted to USD across all currencies),
                qualification window (30 days or 2 months), and reward for each
                tier. Changes update eligibility instantly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeConfig(DEFAULT_BONUS_PROGRAM)}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {config.tiers.map((tier, idx) => {
              const tierIdx = idx as 0 | 1 | 2;
              const eligibleInTier = summary.tierCounts[tier.id] || 0;
              return (
                <div
                  key={tier.id}
                  className={`border rounded-xl p-4 space-y-3 transition-colors ${
                    tier.enabled
                      ? 'border-slate-200 bg-slate-50/60'
                      : 'border-slate-200 bg-slate-100/60 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tier.enabled}
                        onChange={(e) =>
                          updateTier(tierIdx, { enabled: e.target.checked })
                        }
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                      />
                      Bonus {idx + 1}
                    </label>
                    <span className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
                      {eligibleInTier} eligible
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium block">
                        Tier Name
                      </span>
                      <input
                        type="text"
                        value={tier.name}
                        onChange={(e) =>
                          updateTier(tierIdx, { name: e.target.value })
                        }
                        placeholder={`Tier ${idx + 1} Name`}
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-slate-600 font-medium block">
                          Target Sales (USD)
                        </span>
                        <input
                          type="number"
                          min={1}
                          step={50}
                          value={tier.targetSalesUsd}
                          onChange={(e) =>
                            updateTier(tierIdx, {
                              targetSalesUsd: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            })
                          }
                          className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-slate-600 font-medium block">
                          Time Window
                        </span>
                        <select
                          value={tier.windowType}
                          onChange={(e) =>
                            updateTier(tierIdx, {
                              windowType: e.target.value as BonusWindowType,
                            })
                          }
                          className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="30d">30 Days (Month 1)</option>
                          <option value="60d">2 Months (60 Days)</option>
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-slate-600 font-medium block">
                        Extra Bonus Reward
                      </span>
                      <input
                        type="text"
                        value={tier.bonusReward}
                        onChange={(e) =>
                          updateTier(tierIdx, { bonusReward: e.target.value })
                        }
                        placeholder="e.g. $100 Cash Bonus or +5% Comm"
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Program-Wide Options */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-slate-600">
                <span className="font-medium">Eligible Cohort</span>
                <select
                  aria-label="Eligible join cohort scope"
                  value={cohortScope}
                  onChange={(e) => {
                    setRowLimit(50);
                    onChangeConfig({
                      ...config,
                      cohortScope: e.target.value as BonusCohortScope,
                    });
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value="latest_2_months">
                    Latest 2 Months ({latest2RangeLabel})
                  </option>
                  <option value="latest_1_month">
                    Latest Month Only ({latest1Label})
                  </option>
                  <option value="from_month">Custom Start Month...</option>
                </select>
              </label>

              {cohortScope === 'from_month' && (
                <label className="flex items-center gap-2 text-slate-600">
                  <span className="font-medium">From</span>
                  <select
                    aria-label="Program start month"
                    value={config.earliestJoinMonthKey}
                    onChange={(e) => {
                      setRowLimit(50);
                      onChangeConfig({
                        ...config,
                        earliestJoinMonthKey: e.target.value,
                      });
                    }}
                    className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                  >
                    <option value="">All Joined Months</option>
                    {summary.allJoinMonths.map((m) => (
                      <option key={m.monthKey} value={m.monthKey}>
                        {m.monthLabel} onwards
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex items-center gap-2 text-slate-600">
                <span className="font-medium">Award Mode</span>
                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({ ...config, awardMode: 'highest' })
                    }
                    className={`h-7 px-2.5 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                      config.awardMode === 'highest'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Highest Tier
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({ ...config, awardMode: 'cumulative' })
                    }
                    className={`h-7 px-2.5 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                      config.awardMode === 'cumulative'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Stack All Reached
                  </button>
                </div>
              </div>
            </div>

            <span className="text-[11px] text-slate-500">
              Note: Monthly tabs evaluate Month 1 (30d) &amp; Month 1+2 (2-mo);
              daily tabs evaluate exact 30/60 days from join date.
            </span>
          </div>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Bonus-Eligible Publishers
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatInt(summary.eligibleCount)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {summary.pendingPayoutCount} pending · {summary.approvedCount}{' '}
            approved · {summary.paidCount} paid
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Close to Target (&ge;60%)
          </div>
          <div className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {formatInt(summary.closeToTargetCount)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {summary.inProgressCount} additional in cohort with activity
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Winners by Bonus Tier
          </div>
          <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums text-sm font-semibold text-slate-900">
            <span>B1: {summary.tierCounts.tier_1}</span>
            <span className="text-slate-300">·</span>
            <span>B2: {summary.tierCounts.tier_2}</span>
            <span className="text-slate-300">·</span>
            <span>B3: {summary.tierCounts.tier_3}</span>
          </div>
          <div className="mt-2.5 text-xs text-slate-500">
            {config.awardMode === 'cumulative'
              ? 'Counting every reached tier'
              : 'Counting highest tier earned per publisher'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Qualified Sales (USD)
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatUsd(summary.totalQualifiedSalesUsd)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {formatInt(summary.candidates.length)} joined in cohort ·{' '}
            {formatInt(summary.withSalesCount)} generated sales
          </div>
        </div>
      </div>

      {/* Main Publishers Eligibility Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          {/* Status Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex flex-wrap p-0.5 bg-slate-100 rounded-lg text-xs"
              role="tablist"
              aria-label="Bonus eligibility filter"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'eligible'}
                onClick={() => {
                  setStatusTab('eligible');
                  setRowLimit(50);
                }}
                className={`h-7 px-3 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  statusTab === 'eligible'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Eligible ({tabCounts.eligible})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'pending'}
                onClick={() => {
                  setStatusTab('pending');
                  setRowLimit(50);
                }}
                className={`h-7 px-3 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  statusTab === 'pending'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pending Payout ({tabCounts.pending})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'in_progress'}
                onClick={() => {
                  setStatusTab('in_progress');
                  setRowLimit(50);
                }}
                className={`h-7 px-3 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  statusTab === 'in_progress'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Close / In Progress ({tabCounts.inProgress})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'all'}
                onClick={() => {
                  setStatusTab('all');
                  setRowLimit(50);
                }}
                className={`h-7 px-3 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  statusTab === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All in Cohort ({tabCounts.all})
              </button>
            </div>

            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Showing {Math.min(rowLimit, shownRows.length)} of{' '}
              {shownRows.length}
            </div>
          </div>

          {/* Dimension Filters, Search & Sort */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative min-w-[210px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setRowLimit(50);
                }}
                placeholder="Search publisher, ID, email, region..."
                className="w-full h-8 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              aria-label="Filter by bonus tier"
              value={tierFilter}
              onChange={(e) => {
                const next = e.target.value as
                  | 'all'
                  | 'tier_1'
                  | 'tier_2'
                  | 'tier_3';
                setTierFilter(next);
                setRowLimit(50);
                if (next !== 'all' && statusTab === 'in_progress') {
                  setStatusTab('eligible');
                }
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">All Bonus Tiers</option>
              {config.tiers.map((t, i) => (
                <option key={t.id} value={t.id}>
                  B{i + 1}: {t.name} ({tierOptionCounts[t.id]})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by network"
              value={effectiveNetworkFilter}
              onChange={(e) => {
                setNetworkFilter(e.target.value);
                setRegionFilter('all');
                setSheetFilter('all');
                setCohortFilter('all');
                setRowLimit(50);
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">
                All Networks ({filterOptions.networks.length})
              </option>
              {filterOptions.networks.map((n) => (
                <option key={n.value} value={n.value}>
                  {n.value} ({n.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by region"
              value={effectiveRegionFilter}
              onChange={(e) => {
                setRegionFilter(e.target.value);
                setSheetFilter('all');
                setCohortFilter('all');
                setRowLimit(50);
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">
                All Regions ({filterOptions.regions.length})
              </option>
              {filterOptions.regions.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.value} ({r.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by sheet"
              value={effectiveSheetFilter}
              onChange={(e) => {
                setSheetFilter(e.target.value);
                setCohortFilter('all');
                setRowLimit(50);
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer max-w-[230px]"
            >
              <option value="all">
                All Sheets ({filterOptions.sheets.length})
              </option>
              {filterOptions.sheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by joining month"
              value={effectiveCohortFilter}
              onChange={(e) => {
                setCohortFilter(e.target.value);
                setRowLimit(50);
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="all">All Cohort Months</option>
              {filterOptions.months.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.monthLabel} ({m.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Sort publishers"
              value={sortBy === 'default' ? 'default' : `${sortBy}:${sortDir}`}
              onChange={(e) => {
                const val = e.target.value;
                setRowLimit(50);
                if (val === 'default') {
                  setSortBy('default');
                  setSortDir('desc');
                } else {
                  const [k, d] = val.split(':') as [
                    Exclude<BonusSortKey, 'default'>,
                    BonusSortDir,
                  ];
                  setSortBy(k);
                  setSortDir(d);
                }
              }}
              className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <option value="default">Sort: Status &amp; Tier</option>
              <option value="sales30d:desc">30d / Mo 1 Sales (High → Low)</option>
              <option value="sales30d:asc">30d / Mo 1 Sales (Low → High)</option>
              <option value="sales60d:desc">2-Mo / 60d Sales (High → Low)</option>
              <option value="sales60d:asc">2-Mo / 60d Sales (Low → High)</option>
              <option value="joined:desc">Joined (Newest First)</option>
              <option value="joined:asc">Joined (Oldest First)</option>
              <option value="progress:desc">Target Progress (High → Low)</option>
              <option value="progress:asc">Target Progress (Low → High)</option>
            </select>

            <label className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-medium cursor-pointer whitespace-nowrap select-none">
              <input
                type="checkbox"
                checked={onlyWithSales}
                onChange={(e) => {
                  setOnlyWithSales(e.target.checked);
                  setRowLimit(50);
                }}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
              />
              Sales &gt; $0 only
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-8 px-2.5 text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Publisher</th>
                <th
                  className="py-2.5 px-3 whitespace-nowrap"
                  aria-sort={
                    sortBy === 'joined'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort('joined')}
                    title="Sort by join date / month (Newest ↔ Oldest)"
                    className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${
                      sortBy === 'joined' ? 'text-blue-700' : ''
                    }`}
                  >
                    Joined
                    {renderSortIcon('joined')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'sales30d'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort('sales30d')}
                    title="Sort 30 Days / Month 1 sales (High ↔ Low)"
                    className={`inline-flex items-center justify-end gap-1 ml-auto cursor-pointer hover:text-slate-900 ${
                      sortBy === 'sales30d' ? 'text-blue-700' : ''
                    }`}
                  >
                    30 Days / Month 1
                    {renderSortIcon('sales30d')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 text-right whitespace-nowrap"
                  aria-sort={
                    sortBy === 'sales60d'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort('sales60d')}
                    title="Sort 2 Months / 60 Days sales (High ↔ Low)"
                    className={`inline-flex items-center justify-end gap-1 ml-auto cursor-pointer hover:text-slate-900 ${
                      sortBy === 'sales60d' ? 'text-blue-700' : ''
                    }`}
                  >
                    2 Months / 60 Days
                    {renderSortIcon('sales60d')}
                  </button>
                </th>
                <th
                  className="py-2.5 px-3 whitespace-nowrap"
                  aria-sort={
                    sortBy === 'progress'
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleColumnSort('progress')}
                    title="Sort by target progress % (High ↔ Low)"
                    className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${
                      sortBy === 'progress' ? 'text-blue-700' : ''
                    }`}
                  >
                    Bonus Eligibility &amp; Progress
                    {renderSortIcon('progress')}
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Payout Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {shownRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 px-6 text-center text-sm text-slate-500"
                  >
                    {summary.candidates.length === 0 ? (
                      <>
                        No newly joined publishers found in{' '}
                        <strong>{activeCohortLabel}</strong>. Check that your
                        sheets include <strong>Date of Joining</strong> /{' '}
                        <strong>Partner Details</strong> for these months, or
                        switch <strong>Eligible Cohort</strong> above to include
                        earlier months.
                      </>
                    ) : (
                      <>
                        No publishers in <strong>{activeCohortLabel}</strong>{' '}
                        match the current filter. Try{' '}
                        {hasActiveFilters ? (
                          <button
                            type="button"
                            onClick={resetFilters}
                            className="text-blue-700 font-semibold hover:underline cursor-pointer"
                          >
                            resetting filters
                          </button>
                        ) : (
                          <>
                            switching to{' '}
                            <button
                              type="button"
                              onClick={() => setStatusTab('all')}
                              className="text-blue-700 font-semibold hover:underline cursor-pointer"
                            >
                              All in Cohort ({tabCounts.all})
                            </button>
                          </>
                        )}{' '}
                        or adjusting the 3 bonus tier targets above.
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                shownRows.slice(0, rowLimit).map((row) => {
                  const hasEmail = Boolean(
                    customEmails[row.uid] || row.email || row.insight.email
                  );
                  const contacted = outreachMap[row.uid];
                  const canInspect = row.insight.history.length > 0;
                  return (
                    <tr
                      key={row.uid}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-3 px-4 max-w-[260px]">
                        {canInspect ? (
                          <button
                            type="button"
                            onClick={() => onInspectPublisher(row.insight)}
                            className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer text-[13px]"
                          >
                            {row.publisherName}
                          </button>
                        ) : (
                          <span className="font-semibold text-slate-900 truncate block max-w-full text-[13px]">
                            {row.publisherName}
                          </span>
                        )}
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {row.network} {row.region} · {row.sheetName}
                          {row.publisherId ? ` · ID ${row.publisherId}` : ''}
                        </div>
                        {contacted && (
                          <div className="text-[11px] text-blue-700 mt-0.5">
                            Emailed{' '}
                            {contacted.emailedDate ||
                              contacted.contactedAt.slice(0, 10)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono text-slate-900 font-medium">
                          {row.joinDateDisplay}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.joiningMonthLabel}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {formatCurrency(row.sales30dLocal, row.currency)}
                        </div>
                        {row.currency !== '$' && row.sales30dLocal > 0 && (
                          <div className="text-[11px] text-slate-500">
                            {formatUsd(row.sales30dUsd)}
                          </div>
                        )}
                        <div className="text-[11px] font-sans text-slate-400">
                          {row.period30dLabel}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {formatCurrency(row.sales60dLocal, row.currency)}
                        </div>
                        {row.currency !== '$' && row.sales60dLocal > 0 && (
                          <div className="text-[11px] text-slate-500">
                            {formatUsd(row.sales60dUsd)}
                          </div>
                        )}
                        <div className="text-[11px] font-sans text-slate-400">
                          {row.period60dLabel}
                        </div>
                      </td>

                      <td className="py-3 px-3">{renderStatusText(row)}</td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        {row.status === 'eligible' ? (
                          <select
                            aria-label={`Payout status for ${row.publisherName}`}
                            value={row.payoutStatus}
                            onChange={(e) =>
                              onUpdatePayoutStatus(
                                row.payoutKey,
                                e.target.value as BonusPayoutStatus
                              )
                            }
                            className={`h-7 px-2 rounded-md border text-xs font-medium cursor-pointer ${
                              row.payoutStatus === 'paid'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : row.payoutStatus === 'approved'
                                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            <option value="pending">Pending Payout</option>
                            <option value="approved">Approved</option>
                            <option value="paid">Paid</option>
                          </select>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenOutreach(row.insight, row.emailContext)
                          }
                          title={
                            hasEmail
                              ? 'Open pre-filled bonus email draft'
                              : 'No email saved yet — click to enter email and draft message'
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                            row.status === 'eligible'
                              ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100'
                              : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                          }`}
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {row.status === 'eligible'
                            ? 'Bonus Email'
                            : 'Send Nudge'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {shownRows.length > rowLimit && (
          <div className="border-t border-slate-100 px-5 py-3 text-center">
            <button
              type="button"
              onClick={() => setRowLimit((n) => n + 50)}
              className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              Show 50 more publishers
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
